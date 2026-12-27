import {
  Controller,
  Get,
  Global,
  INestApplication,
  Module,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import {
  GracefulShutdownModule,
  setupGracefulShutdown,
} from '@tygra/nestjs-graceful-shutdown';
import { once } from 'events';
import { Server } from 'http';
import { duplexPair } from 'stream';
import { createMockLogger } from '../../test/utils/data';
import { EventsModule } from '../modules/events/events.module';
import { LogsController } from '../modules/logging/logs.controller';
import {
  LogSettingsService,
  MaintainerrLogger,
} from '../modules/logging/logs.service';

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  readdir: (_dir: string, callback: (error: null, files: string[]) => void) =>
    callback(null, []),
}));

@Controller('/api/test')
class PingController {
  @Get('ping')
  ping(): string {
    return 'pong';
  }
}

@Global()
@Module({
  controllers: [LogsController, PingController],
  providers: [
    EventEmitter2,
    { provide: MaintainerrLogger, useValue: createMockLogger() },
    { provide: LogSettingsService, useValue: {} },
  ],
  exports: [MaintainerrLogger],
})
class TestLogsModule {}

// F54: an open stream on a kept-alive browser connection held shutdown to the
// graceful-shutdown module's 5 s drain timeout.
describe('SSE streams at shutdown', () => {
  const paths = ['/api/logs/stream', '/api/events/stream'];
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [GracefulShutdownModule.forRoot(), TestLogsModule, EventsModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    setupGracefulShutdown({ app });
    await app.init();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  });

  afterEach(async () => {
    await jest.runOnlyPendingTimersAsync();
    jest.useRealTimers();
  });

  const request = (path: string) =>
    `GET ${path} HTTP/1.1\r\nHost: local\r\nConnection: keep-alive\r\n\r\n`;

  function open(path: string, extra = '', pause = false) {
    const [server, client] = duplexPair(
      pause ? { readableHighWaterMark: 1 } : {},
    );
    const socket = Object.assign(server, {
      setKeepAlive: jest.fn(),
      setNoDelay: jest.fn(),
      setTimeout: jest.fn(),
    });
    (app.getHttpServer() as Server).emit('connection', socket);
    let wire = '';
    const opened = once(client, 'data');
    if (pause) client.once('data', () => client.pause());
    client.on('data', (chunk: Buffer) => {
      wire += chunk.toString();
    });
    client.write(request(path) + extra);
    return { client, opened, wire: () => wire };
  }

  it.each(paths)(
    'end %s and serve the queued request before the drain waits',
    async (path) => {
      const first = open(
        path,
        'GET /api/test/ping HTTP/1.1\r\nHost: local\r\nConnection: keep-alive\r\n\r\n',
      );
      await first.opened;
      expect(first.wire().startsWith('HTTP/1.1 200 ')).toBe(true);
      expect(first.wire()).toContain('text/event-stream');
      let closed = false;
      const shutdown = app.close().then(() => {
        closed = true;
      });
      await jest.advanceTimersByTimeAsync(1000);
      expect(closed).toBe(true);
      expect(first.client.readableEnded).toBe(true);
      expect(first.wire()).toContain('\r\n0\r\n\r\nHTTP/1.1 200 ');
      expect(first.wire().endsWith('pong')).toBe(true);
      await shutdown;
    },
  );

  it.each(paths)('refuse %s during a pending flush', async (path) => {
    const first = open(path, '', true);
    await first.opened;
    expect(first.wire()).toContain('text/event-stream');
    let closed = false;
    const shutdown = app.close().then(() => {
      closed = true;
    });
    await jest.advanceTimersByTimeAsync(150);
    expect(closed).toBe(false);
    first.client.write(request(path));
    await jest.advanceTimersByTimeAsync(10);
    first.client.resume();
    await jest.advanceTimersByTimeAsync(300);
    const [, late = ''] = first.wire().split('\r\n0\r\n\r\n');
    expect(late.startsWith('HTTP/1.1 503 ')).toBe(true);
    expect(late.toLowerCase()).toContain('connection: close');
    expect(first.client.readableEnded).toBe(true);
    expect(closed).toBe(true);
    await shutdown;
  });
});
