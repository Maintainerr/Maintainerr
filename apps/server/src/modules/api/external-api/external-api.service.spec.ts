import { AxiosError } from 'axios';
import NodeCache from 'node-cache';
import { ExternalApiService } from './external-api.service';

describe('ExternalApiService', () => {
  const createLogger = () => ({
    debug: jest.fn(),
    warn: jest.fn(),
  });

  it('logs a single debug line for expected 404 GET failures', async () => {
    const logger = createLogger();
    const service = new ExternalApiService(
      'https://example.test',
      {},
      logger as any,
    );

    (service as any).axios = {
      get: jest.fn().mockRejectedValue(
        new AxiosError(
          'Request failed with status code 404',
          undefined,
          undefined,
          undefined,
          {
            status: 404,
            statusText: 'Not Found',
            data: undefined,
            headers: {},
            config: { headers: {} } as any,
          } as any,
        ),
      ),
    };

    await expect(service.get('/items/123')).resolves.toBeUndefined();

    expect(logger.debug).toHaveBeenCalledTimes(1);
    expect(logger.debug).toHaveBeenCalledWith(
      'GET https://example.test/items/123 failed with status 404 Not Found',
    );
  });

  describe('caching guard (isCacheable)', () => {
    const createServiceWithCache = () => {
      const logger = createLogger();
      const cache = new NodeCache({ stdTTL: 300 });
      const service = new ExternalApiService(
        'https://example.test',
        {},
        logger as any,
        { nodeCache: cache },
      );
      return { service, cache };
    };

    it('does not cache Buffer responses - second call hits the network again', async () => {
      const { service } = createServiceWithCache();
      const validObject = { data: 'ok' };

      const getFn = jest
        .fn()
        .mockResolvedValueOnce({ data: Buffer.from('binary') })
        .mockResolvedValueOnce({ data: validObject });

      (service as any).axios = { get: getFn };

      await service.get('/binary');
      await service.get('/binary');

      // Buffer was not cached, so two network calls were made
      expect(getFn).toHaveBeenCalledTimes(2);
    });

    it('caches valid object responses - second call does not hit the network', async () => {
      const { service } = createServiceWithCache();
      const validObject = { items: [1, 2, 3] };

      const getFn = jest.fn().mockResolvedValueOnce({ data: validObject });

      (service as any).axios = { get: getFn };

      const first = await service.get('/data');
      const second = await service.get('/data');

      expect(getFn).toHaveBeenCalledTimes(1);
      expect(first).toEqual(validObject);
      expect(second).toEqual(validObject);
    });

    // Unhandled, a failed background refresh reached main.ts, which logs it as
    // an ERROR asking users to report a bug.
    it('keeps answering from the cache when a rolling refresh fails', async () => {
      const { service, cache } = createServiceWithCache();
      (service as any).axios = {
        get: jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED')),
      };
      // An hour-long entry written 11 s ago, past the 10 s rolling buffer.
      cache.set(
        (service as any).serializeCacheKey('/diskspace'),
        [{ path: '/data' }],
        3600 - 11,
      );
      const unhandled = jest.fn();
      process.on('unhandledRejection', unhandled);
      try {
        await expect(
          service.getRolling('/diskspace', undefined, 3600),
        ).resolves.toEqual([{ path: '/data' }]);
        await new Promise((resolve) => setImmediate(resolve));

        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });
  });
});
