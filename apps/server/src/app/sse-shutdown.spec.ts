import { Global, Module } from '@nestjs/common';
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

@Global()
@Module({
  controllers: [LogsController],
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
  afterEach(async () => {
    await jest.runOnlyPendingTimersAsync();
    jest.useRealTimers();
  });

  it.each(['/api/logs/stream', '/api/events/stream'])(
    'end %s and its keep-alive connection before the HTTP drain waits',
    async (path) => {
      const moduleRef = await Test.createTestingModule({
        imports: [
          GracefulShutdownModule.forRoot(),
          TestLogsModule,
          EventsModule,
        ],
      }).compile();
      const app = moduleRef.createNestApplication({ logger: false });
      setupGracefulShutdown({ app });
      await app.init();
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });

      const [serverSide, clientSide] = duplexPair();
      const socket = Object.assign(serverSide, {
        setKeepAlive: jest.fn(),
        setNoDelay: jest.fn(),
        setTimeout: jest.fn(),
      });
      (app.getHttpServer() as Server).emit('connection', socket);
      let wire = '';
      const streamOpened = once(clientSide, 'data');
      const connectionEnded = once(clientSide, 'end');
      // Like Chromium, keep our side of the connection open after the response.
      clientSide.on('data', (chunk: Buffer) => {
        wire += chunk.toString();
      });
      clientSide.write(
        `GET ${path} HTTP/1.1\r\nHost: local\r\nConnection: keep-alive\r\n\r\n`,
      );
      await streamOpened;
      expect(wire.startsWith('HTTP/1.1 200 ')).toBe(true);
      expect(wire).toContain('text/event-stream');

      let closed = false;
      const shutdown = app.close().then(() => {
        closed = true;
      });
      await jest.advanceTimersByTimeAsync(1000);

      expect(closed).toBe(true);
      await connectionEnded;
      // The response was completed (last chunk sent) before the close.
      expect(wire.endsWith('0\r\n\r\n')).toBe(true);
      await shutdown;
    },
  );
});
