import {
  LogEvent,
  LogFile,
  LogSetting,
  logSettingSchema,
} from '@maintainerr/contracts';
import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  MessageEvent as NestMessageEvent,
  OnModuleDestroy,
  Param,
  Post,
  RawBodyRequest,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Response } from 'express';
import { createReadStream, readdir } from 'fs';
import { lstat, readdir as readdirp, realpath, stat } from 'fs/promises';
import { IncomingMessage } from 'http';
import mime from 'mime-types';
import { ZodValidationPipe } from 'nestjs-zod';
import path from 'path';
import readLastLines from 'read-last-lines';
import {
  catchError,
  concat,
  filter,
  from,
  fromEvent,
  interval,
  map,
  mergeMap,
  of,
  Subscription,
  switchMap,
} from 'rxjs';
import { Readable } from 'stream';
import { dataDir } from '../../app/config/dataDir';
import { createSseStreamClient, SseStreamClient } from '../../utils/sse-stream';
import { formatLogMessage } from './logFormatting';
import { LogSettingsService, MaintainerrLogger } from './logs.service';

const logsDirectory = path.join(dataDir, 'logs');

const safeLogFileRegex = /^maintainerr-\d{4}-\d{2}-\d{2}\.log(\.gz)?$/;

const isPathInsideDirectory = (directoryPath: string, candidatePath: string) =>
  candidatePath.startsWith(`${directoryPath}${path.sep}`);

@Controller('/api/logs')
export class LogsController implements OnModuleDestroy {
  constructor(
    private readonly logSettingsService: LogSettingsService,
    private readonly eventEmitter: EventEmitter2,
    private readonly logger: MaintainerrLogger,
  ) {
    this.logger.setContext(LogsController.name);
  }

  connectedClients = new Map<string, SseStreamClient>();

  private shuttingDown = false;

  // Not beforeApplicationShutdown: the graceful-shutdown module's HTTP drain
  // may run first and wait out its 5 s timeout on these open streams. Awaiting
  // the responses lets the drain find their connections idle.
  async onModuleDestroy() {
    // Set first: a stream registers synchronously, so none can join after
    // this snapshot without seeing the flag.
    this.shuttingDown = true;
    await Promise.all(
      [...this.connectedClients.values()].map((client) => client.close()),
    );
  }

  // Source: https://github.com/nestjs/nest/issues/12670
  @Get('stream')
  async stream(
    @Res() response: Response,
    @Req() request: RawBodyRequest<IncomingMessage>,
  ) {
    if (this.shuttingDown) {
      // No new stream once shutdown began; the connection closes after this.
      response.status(503).set('Connection', 'close').end();
      return;
    }

    if (request?.socket) {
      request.socket.setKeepAlive(true);
      request.socket.setNoDelay(true);
      request.socket.setTimeout(0);
    }

    response.set({
      'Cache-Control':
        'private, no-cache, no-store, must-revalidate, max-age=0, no-transform',
      Connection: 'keep-alive',
      'Content-Type': 'text/event-stream',
    });

    response.flushHeaders();

    const clientKey = String(Math.random());
    const subscriptions: {
      ping?: Subscription;
      logEvents?: Subscription;
    } = {};
    const client = createSseStreamClient({
      response,
      onClose: () => {
        subscriptions.ping?.unsubscribe();
        subscriptions.logEvents?.unsubscribe();
        this.connectedClients.delete(clientKey);
      },
      onError: (error) => {
        this.logger.debug(error);
      },
    });

    this.connectedClients.set(clientKey, client);
    if (!client.writeRaw('\n')) {
      return;
    }

    const currentLogFile = new Promise<string | undefined>(
      (resolve, reject) => {
        readdir(logsDirectory, (err, files) => {
          if (err) {
            reject(err);
            return;
          } else {
            const currentLogFile = files
              .filter((x) => x.endsWith('.log'))
              .sort()
              .reverse()?.[0];

            if (!currentLogFile) {
              resolve(undefined);
              return;
            }

            const filePath = path.join(logsDirectory, currentLogFile);
            resolve(filePath);
          }
        });
      },
    );

    const currentLogFileRecentLines = from(currentLogFile).pipe(
      switchMap((file) =>
        file ? from(readLastLines.read(file, 200)) : of(''),
      ),
      catchError(() => of('')),
    );

    const strToDate = (dtStr: string) => {
      if (!dtStr) return null;

      const dateParts = dtStr.split('/');
      const timeParts = dateParts[2].split(' ')[1].split(':');
      dateParts[2] = dateParts[2].split(' ')[0];

      return new Date(
        +dateParts[2],
        +dateParts[1] - 1,
        +dateParts[0],
        +timeParts[0],
        +timeParts[1],
        +timeParts[2],
      );
    };

    const parseLogLine = (line: string): LogEvent | null => {
      const regex =
        /\[(?<context>[^\]]+)\]  \|  (?<timestamp>[^\[]+)  \[(?<level>[^\]]+)\] \[(?<label>[^\]]+)\] (?<message>.*)/s;

      const match = line.match(regex);

      if (!match) {
        return null;
      }

      const date = strToDate(match.groups.timestamp);
      const level = match.groups.level;
      const message = match.groups.message;
      return {
        date,
        level,
        message,
      };
    };

    const logEvents = fromEvent(this.eventEmitter, 'log').pipe(
      map((info: any) => {
        return {
          date: strToDate(info.timestamp),
          level: info.level.toUpperCase(),
          message: info.message,
          ...(info.stack && { stack: info.stack }),
        };
      }),
    );

    const logEventStream = concat(
      from(currentLogFileRecentLines).pipe(
        filter((x) => x !== ''),
        mergeMap((data: string) => {
          // No `m` flag, so `$` is end-of-input. JS has no `\Z` anchor - it
          // matches a literal "Z", which dropped or truncated the last entry.
          const logFileRegex = /\[maintainerr\].*?(?=\[maintainerr\]|$)/gs;
          const matches = data.match(logFileRegex) ?? [];
          const events: MessageEvent[] = [];

          for (const match of matches) {
            const logEvent = parseLogLine(match);

            if (!logEvent) {
              continue;
            }

            const event = new MessageEvent<LogEvent>('log', { data: logEvent });
            events.push(event);
          }

          return events;
        }),
      ),
      from(logEvents).pipe(
        map((data) => {
          const event = new MessageEvent<LogEvent>('log', {
            data: {
              date: data.date,
              level: data.level,
              message: formatLogMessage(data.message, data.stack),
            },
          });

          return event;
        }),
      ),
    );

    subscriptions.logEvents = logEventStream
      .pipe(map((x) => this.sendDataToClient(clientKey, x)))
      .subscribe();

    // Send data to the client every 30s to keep the connection alive.
    subscriptions.ping = interval(30 * 1000).subscribe(() => {
      client.writeRaw(': ping\n\n');
    });
  }

  sendDataToClient(clientId: string, message: NestMessageEvent) {
    this.connectedClients.get(clientId)?.send(message);
  }

  @Get('files')
  async getFiles(): Promise<LogFile[]> {
    const files = (await readdirp(logsDirectory))
      .filter((x) => safeLogFileRegex.test(x))
      .sort();
    const response: LogFile[] = [];

    for (const file of files) {
      const stat2 = await stat(path.join(logsDirectory, file));
      response.push({
        name: file,
        size: stat2.size,
      });
    }

    return response;
  }

  @Get('files/:file')
  async getFile(@Param('file') file: string) {
    if (!safeLogFileRegex.test(file)) {
      throw new HttpException('Invalid file', HttpStatus.BAD_REQUEST);
    }

    const filePath = path.join(logsDirectory, file);
    const fileStats = await lstat(filePath).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') {
          throw new HttpException('File not found', HttpStatus.NOT_FOUND);
        }

        throw error;
      },
    );
    if (fileStats.isSymbolicLink() || !fileStats.isFile()) {
      throw new HttpException('Invalid file', HttpStatus.BAD_REQUEST);
    }

    const [resolvedDir, resolvedFilePath] = await Promise.all([
      realpath(logsDirectory),
      realpath(filePath),
    ]);
    if (!isPathInsideDirectory(resolvedDir, resolvedFilePath)) {
      throw new HttpException('Invalid file', HttpStatus.BAD_REQUEST);
    }

    const fileMimeType = mime.lookup(resolvedFilePath);
    const fileStream: Readable = createReadStream(resolvedFilePath);

    return new StreamableFile(fileStream, {
      type: fileMimeType !== false ? fileMimeType : 'application/octet-stream',
      disposition: `attachment; filename="${file}"`,
    });
  }

  @Get('settings')
  async getLogSettings(): Promise<LogSetting> {
    return await this.logSettingsService.get();
  }

  @Post('settings')
  async setLogSettings(
    @Body(new ZodValidationPipe(logSettingSchema)) payload: LogSetting,
  ) {
    return await this.logSettingsService.update(payload);
  }

  @Post('client-error')
  logClientError(
    @Body()
    payload: {
      message?: string;
      stack?: string;
      context?: string;
      details?: string;
    },
  ) {
    const message = payload?.message || 'Client error';
    const context = payload?.context || 'UI';
    const logClientEvent =
      context === 'EventsProvider.stream' || context === 'Settings.Logs.stream'
        ? this.logger.debug.bind(this.logger)
        : this.logger.error.bind(this.logger);

    logClientEvent(
      {
        message,
        details: payload?.details,
        source: 'ui',
      },
      context,
    );

    return {
      status: 'OK',
      code: 1,
      message: 'Logged',
    };
  }
}
