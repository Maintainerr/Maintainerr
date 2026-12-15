import {
  MaintainerrEvent,
  ServarrAction,
  type MediaItem,
  type MediaItemType,
  type OverlayScope,
  type OverlayTemplate,
  type OverlayTemplateMode,
} from '@maintainerr/contracts';
import * as fs from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import {
  createCollection,
  createCollectionMedia,
  createMockLogger,
} from '../../../test/utils/data';
import { dataDir } from '../../app/config/dataDir';
import {
  ExecutionLockService,
  OVERLAY_EXECUTION_LOCK_KEY,
} from '../tasks/execution-lock.service';
import { OverlayProcessorService } from './overlay-processor.service';

// Backups are real files here, in a folder of their own.
jest.mock('../../app/config/dataDir', () => {
  const { mkdtempSync } = jest.requireActual<typeof import('fs')>('fs');
  const { join } = jest.requireActual<typeof import('path')>('path');
  const { tmpdir } = jest.requireActual<typeof import('os')>('os');
  return {
    ...jest.requireActual('../../app/config/dataDir'),
    dataDir: mkdtempSync(join(tmpdir(), 'maintainerr-overlays-')),
  };
});

const originals = path.join(dataDir, 'overlays', 'originals');

afterEach(() => {
  if (dataDir.startsWith(path.join(tmpdir(), 'maintainerr-overlays-'))) {
    for (const entry of fs.readdirSync(dataDir)) {
      fs.rmSync(path.join(dataDir, entry), { recursive: true, force: true });
    }
  }
});

afterAll(() => {
  if (dataDir.startsWith(path.join(tmpdir(), 'maintainerr-overlays-'))) {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

const makeTemplate = (
  overrides: Partial<OverlayTemplate> = {},
): OverlayTemplate => ({
  id: 1,
  name: 'Default poster',
  description: '',
  mode: 'poster',
  canvasWidth: 1000,
  canvasHeight: 1500,
  elements: [],
  isDefault: true,
  isPreset: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const makeProvider = (overrides: Partial<Record<string, jest.Mock>> = {}) => ({
  isAvailable: jest.fn().mockResolvedValue(true),
  getSections: jest.fn(),
  getRandomItem: jest.fn(),
  getRandomEpisode: jest.fn(),
  downloadImage: jest.fn(),
  uploadImage: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const makeProviderFactory = (
  provider: ReturnType<typeof makeProvider> | null,
) => ({
  getProvider: jest.fn().mockResolvedValue(provider),
});

// The existence check now lives on IMediaServerService (single source of
// truth), resolved via MediaServerFactory.getService(). Defaults to "present".
const makeMediaServer = (
  overrides: Partial<Record<string, jest.Mock>> = {},
) => ({
  itemExists: jest.fn().mockResolvedValue(true),
  ...overrides,
});

const makeMediaServerFactory = (
  mediaServer: ReturnType<typeof makeMediaServer> = makeMediaServer(),
) => ({
  getService: jest.fn().mockResolvedValue(mediaServer),
});

// The processor loads its own collections now.
const makeCollectionRepos = (collections: any[] = []) => ({
  collectionRepo: {
    find: jest.fn().mockResolvedValue(collections),
    findOne: jest
      .fn()
      .mockImplementation(({ where }) =>
        collections.find((collection) => collection.id === where.id),
      ),
  },
  collectionMediaRepo: {
    find: jest
      .fn()
      .mockImplementation(
        ({ where }) =>
          collections.find((collection) => collection.id === where.collectionId)
            ?.collectionMedia ?? [],
      ),
  },
});

const makeItem = (
  id: string,
  type: MediaItemType,
  overrides: Partial<MediaItem> = {},
): MediaItem => ({ id, type, ...overrides }) as MediaItem;

describe('OverlayProcessorService', () => {
  it('draws nothing when the collection window cannot name a day', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = { getItemState: jest.fn().mockResolvedValue(null) };
    const templateService = {
      resolveForCollection: jest.fn().mockResolvedValue(makeTemplate()),
    };
    const provider = makeProvider();

    const service = new OverlayProcessorService(
      makeProviderFactory(provider) as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      settingsService as any,
      stateService as any,
      {} as any,
      templateService as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    // Out of Date's range: the sum used to be an Invalid Date, which is truthy,
    // so it reached the artwork as "Leaving Invalid Date" (#3549).
    const collection = createCollection({
      id: 1,
      title: 'Impossible window',
      type: 'movie',
      deleteAfterDays: 999999999,
      overlayTemplateId: null,
    });
    collection.collectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];

    jest.spyOn(service, 'applyTemplateOverlay').mockResolvedValue(true);

    const result = await service.processCollection(collection as any);

    expect(service.applyTemplateOverlay).not.toHaveBeenCalled();
    expect(result).toEqual({
      processed: 0,
      reverted: 0,
      skipped: 0,
      errors: 0,
    });
  });

  it('skips items whose overlay state already matches the current day count during normal runs', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = {
      getItemState: jest.fn().mockResolvedValue({ daysLeftShown: 0 }),
    };
    const template = makeTemplate();
    const templateService = {
      resolveForCollection: jest.fn().mockResolvedValue(template),
    };
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      settingsService as any,
      stateService as any,
      {} as any,
      templateService as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    const collection = createCollection({
      id: 1,
      title: 'Stable overlay',
      type: 'movie',
      deleteAfterDays: 0,
      overlayTemplateId: null,
    });
    collection.collectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];

    jest.spyOn(service, 'applyTemplateOverlay').mockResolvedValue(true);

    const result = await service.processCollection(collection as any);

    expect(service.applyTemplateOverlay).not.toHaveBeenCalled();
    expect(result).toEqual({
      processed: 0,
      reverted: 0,
      skipped: 1,
      errors: 0,
    });
  });

  it('counts unchanged artwork as skipped when the day count moves, without an applied notification', async () => {
    const eventEmitter = { emit: jest.fn() };
    const service = new OverlayProcessorService(
      makeProviderFactory(makeProvider()) as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      { getSettings: jest.fn().mockResolvedValue({ enabled: true }) } as any,
      {
        getItemState: jest.fn().mockResolvedValue({ daysLeftShown: 1 }),
      } as any,
      {} as any,
      {
        resolveForCollection: jest.fn().mockResolvedValue(makeTemplate()),
      } as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    const collection = createCollection({
      id: 1,
      type: 'movie',
      deleteAfterDays: 0,
      overlayTemplateId: null,
    });
    collection.collectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];

    jest.spyOn(service, 'applyTemplateOverlay').mockResolvedValue('unchanged');

    expect(await service.processCollection(collection as any)).toEqual({
      processed: 0,
      reverted: 0,
      skipped: 1,
      errors: 0,
    });
    expect(service.applyTemplateOverlay).toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('blocks concurrent standalone collection runs while one is already in progress', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = {
      getItemState: jest.fn().mockResolvedValue(null),
    };
    const template = makeTemplate();
    const templateService = {
      resolveForCollection: jest.fn().mockResolvedValue(template),
    };
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      settingsService as any,
      stateService as any,
      {} as any,
      templateService as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    const collection = createCollection({
      id: 1,
      title: 'Exclusive overlay',
      type: 'movie',
      deleteAfterDays: 0,
      overlayTemplateId: null,
    });
    collection.collectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];

    jest.spyOn(service, 'applyTemplateOverlay').mockImplementation(async () => {
      expect(service.status).toBe('running');

      await expect(
        service.processCollection(collection as any),
      ).resolves.toEqual({
        processed: 0,
        reverted: 0,
        skipped: 0,
        errors: 0,
      });

      return true;
    });

    await expect(service.processCollection(collection as any)).resolves.toEqual(
      {
        processed: 1,
        reverted: 0,
        skipped: 0,
        errors: 0,
      },
    );

    expect(service.status).toBe('idle');
  });

  it('rebuilds same-day overlay state during forced process-all runs', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = {
      getAllStates: jest.fn().mockResolvedValue([]),
      getItemState: jest.fn().mockResolvedValue({ daysLeftShown: 0 }),
    };
    const template = makeTemplate();
    const templateService = {
      resolveForCollection: jest.fn().mockResolvedValue(template),
    };
    const collection = createCollection({
      id: 1,
      title: 'Forced batch',
      type: 'movie',
      deleteAfterDays: 0,
      overlayTemplateId: null,
    });
    collection.collectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];
    const collectionRepos = makeCollectionRepos([collection]);
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);
    const eventEmitter = { emit: jest.fn() };

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      settingsService as any,
      stateService as any,
      {} as any,
      templateService as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest.spyOn(service, 'applyTemplateOverlay').mockResolvedValue(true);

    const result = await service.processAllCollections(true);

    expect(service.applyTemplateOverlay).toHaveBeenCalledWith(
      'media-1',
      collection.id,
      expect.any(Date),
      template,
      provider,
    );
    expect(result).toEqual({
      processed: 1,
      reverted: 0,
      skipped: 0,
      errors: 0,
    });
  });

  it('emits one aggregated overlay applied notification for process-all runs', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = {
      getAllStates: jest.fn().mockResolvedValue([]),
      getItemState: jest.fn().mockResolvedValue(null),
    };
    const template = makeTemplate();
    const templateService = {
      resolveForCollection: jest.fn().mockResolvedValue(template),
    };
    const collection = createCollection({
      id: 1,
      title: 'Batch run',
      type: 'movie',
      deleteAfterDays: 0,
      overlayTemplateId: null,
    });
    collection.collectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'media-2',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];
    const collectionRepos = makeCollectionRepos([collection]);
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);
    const eventEmitter = { emit: jest.fn() };

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      settingsService as any,
      stateService as any,
      {} as any,
      templateService as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest.spyOn(service, 'applyTemplateOverlay').mockResolvedValue(true);

    const result = await service.processAllCollections();

    expect(result.processed).toBe(2);
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.Overlay_Applied,
      expect.objectContaining({
        mediaItems: [
          { mediaServerId: 'media-1' },
          { mediaServerId: 'media-2' },
        ],
        collectionName: 'All Collections',
        identifier: undefined,
      }),
    );
    expect(
      eventEmitter.emit.mock.calls.filter(
        ([eventName]) => eventName === MaintainerrEvent.Overlay_Applied,
      ),
    ).toHaveLength(1);
  });

  it('deduplicates media items in aggregated overlay applied notifications', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = {
      getAllStates: jest.fn().mockResolvedValue([]),
      getItemState: jest.fn().mockResolvedValue(null),
    };
    const template = makeTemplate();
    const templateService = {
      resolveForCollection: jest.fn().mockResolvedValue(template),
    };
    const firstCollection = createCollection({
      id: 1,
      title: 'Batch run A',
      type: 'movie',
      deleteAfterDays: 0,
      overlayTemplateId: null,
    });
    const secondCollection = createCollection({
      id: 2,
      title: 'Batch run B',
      type: 'movie',
      deleteAfterDays: 0,
      overlayTemplateId: null,
    });
    firstCollection.collectionMedia = [
      createCollectionMedia(firstCollection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];
    secondCollection.collectionMedia = [
      createCollectionMedia(secondCollection, {
        mediaServerId: 'media-1',
        addDate: new Date('2026-04-01T00:00:00.000Z'),
      }),
    ];
    const collectionRepos = makeCollectionRepos([
      firstCollection,
      secondCollection,
    ]);
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);
    const eventEmitter = { emit: jest.fn() };

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      settingsService as any,
      stateService as any,
      {} as any,
      templateService as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest.spyOn(service, 'applyTemplateOverlay').mockResolvedValue(true);

    await service.processAllCollections();

    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.Overlay_Applied,
      expect.objectContaining({
        mediaItems: [{ mediaServerId: 'media-1' }],
        collectionName: 'All Collections',
      }),
    );
  });

  it('aborts processAllCollections cleanly when no overlay provider is available', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const providerFactory = makeProviderFactory(null);
    const eventEmitter = { emit: jest.fn() };

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      settingsService as any,
      {} as any,
      {} as any,
      {} as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    const result = await service.processAllCollections();

    expect(result).toEqual({
      processed: 0,
      reverted: 0,
      skipped: 0,
      errors: 0,
    });
    expect(service.status).toBe('idle');
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('counts stale-state restore failures as errors and keeps retry state during process-all runs', async () => {
    const epipeError = Object.assign(new Error('write EPIPE'), {
      code: 'EPIPE',
    });
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = {
      getAllStates: jest
        .fn()
        .mockResolvedValue([{ collectionId: 42, mediaServerId: 'media-1' }]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const collection = createCollection({
      id: 1,
      title: 'Overlay run',
      type: 'movie',
      deleteAfterDays: null,
    });
    collection.collectionMedia = [];
    const collectionRepos = makeCollectionRepos([collection]);
    const provider = makeProvider({
      uploadImage: jest.fn().mockRejectedValue(epipeError),
    });
    const providerFactory = makeProviderFactory(provider);
    const eventEmitter = { emit: jest.fn() };

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      settingsService as any,
      stateService as any,
      {} as any,
      {} as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest
      .spyOn(service as any, 'loadOriginalPoster')
      .mockReturnValue(Buffer.from('poster'));
    const deleteSpy = jest
      .spyOn(service as any, 'deleteOriginalPoster')
      .mockImplementation(() => {});

    const result = await service.processAllCollections();

    expect(result).toEqual({
      processed: 0,
      reverted: 0,
      skipped: 0,
      errors: 1,
    });
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(stateService.removeState).not.toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.OverlayHandler_Finished,
    );
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.OverlayHandler_Failed,
    );
  });

  it('refuses a backup name outside the backup folder and still applies the next item', async () => {
    const collection = createCollection({
      id: 1,
      type: 'movie',
      deleteAfterDays: 30,
      arrAction: ServarrAction.DELETE,
    });
    collection.collectionMedia = ['../outside', 'nested/item', '42'].map(
      (mediaServerId) => createCollectionMedia(collection, { mediaServerId }),
    );
    const provider = makeProvider({
      downloadImage: jest.fn().mockResolvedValue(Buffer.from('original')),
    });
    const stateService = {
      getItemState: jest.fn().mockResolvedValue(null),
      markProcessed: jest.fn().mockResolvedValue(undefined),
    };

    const service = new OverlayProcessorService(
      makeProviderFactory(provider) as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      { getSettings: jest.fn().mockResolvedValue({ enabled: true }) } as any,
      stateService as any,
      {
        renderFromTemplate: jest.fn().mockResolvedValue({
          buffer: Buffer.from('rendered'),
          contentType: 'image/jpeg',
        }),
      } as any,
      {
        resolveForCollection: jest.fn().mockResolvedValue(makeTemplate()),
      } as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    const result = await service.processCollection(collection);

    expect(result).toMatchObject({ processed: 1, errors: 2 });
    expect(provider.uploadImage.mock.calls).toEqual([
      ['42', Buffer.from('rendered'), 'image/jpeg'],
    ]);
    expect(fs.readdirSync(path.join(dataDir, 'overlays'))).toEqual([
      'originals',
    ]);
    expect(fs.readdirSync(originals)).toEqual(['42.jpg']);
    expect(fs.readFileSync(path.join(originals, '42.jpg'), 'utf8')).toBe(
      'original',
    );
  });

  it.each([
    ['overlays', path.join(dataDir, 'overlays'), 'originals'],
    ['originals', originals, '.'],
  ])(
    'neither backs up nor resets through a linked %s folder',
    async (_, link, backups) => {
      const provider = makeProvider({
        downloadImage: jest.fn().mockResolvedValue(Buffer.from('original')),
      });
      const service = new OverlayProcessorService(
        makeProviderFactory(provider) as any,
        makeMediaServerFactory() as any,
        {} as any,
        {} as any,
        {} as any,
        {
          getAllStates: jest.fn().mockResolvedValue([]),
          markProcessed: jest.fn(),
        } as any,
        {
          renderFromTemplate: jest.fn().mockResolvedValue({
            buffer: Buffer.from('rendered'),
            contentType: 'image/jpeg',
          }),
        } as any,
        {} as any,
        { emit: jest.fn() } as any,
        createMockLogger(),
        new ExecutionLockService(),
        {} as any,
        {} as any,
      );
      const elsewhere = path.join(dataDir, 'elsewhere');
      const resolved = path.join(elsewhere, backups);
      fs.mkdirSync(resolved, { recursive: true });
      fs.writeFileSync(path.join(resolved, 'other.jpg'), 'unrelated artwork');
      fs.mkdirSync(path.dirname(link), { recursive: true });
      fs.symlinkSync(elsewhere, link, 'dir');

      const applied = await service.applyTemplateOverlay(
        '42',
        1,
        new Date(),
        makeTemplate(),
        provider as any,
      );
      await service.resetAllOverlays();

      expect(applied).toBe(false);
      expect(provider.uploadImage).not.toHaveBeenCalled();
      expect(service.lastResult).toMatchObject({ reverted: 0, errors: 1 });
      expect(fs.readdirSync(resolved)).toEqual(['other.jpg']);
    },
  );

  // Another writer can change the folder while an item is downloaded or
  // rendered: nothing outside it is written or deleted, and only that item
  // fails. 'a.jpg' outside is what a followed link would reach.
  it.each([
    [
      'a file link appears during the download',
      'download',
      (elsewhere: string) => {
        fs.mkdirSync(originals, { recursive: true });
        fs.symlinkSync(
          path.join(elsewhere, 'a.jpg'),
          path.join(originals, 'a.jpg'),
        );
      },
      { processed: 1, errors: 1 },
      true,
    ],
    [
      'the overlays folder becomes a link during the download',
      'download',
      (elsewhere: string) => {
        fs.symlinkSync(elsewhere, path.dirname(originals), 'dir');
      },
      { processed: 0, errors: 2 },
      false,
    ],
    [
      'the folder becomes a link during a failed render',
      'render',
      (elsewhere: string) => {
        fs.rmSync(originals, { recursive: true });
        fs.symlinkSync(elsewhere, originals, 'dir');
      },
      { processed: 0, errors: 2 },
      false,
    ],
    [
      'the backup becomes a link during a failed render',
      'render',
      (elsewhere: string) => {
        fs.rmSync(path.join(originals, 'a.jpg'));
        fs.symlinkSync(
          path.join(elsewhere, 'a.jpg'),
          path.join(originals, 'a.jpg'),
        );
      },
      { processed: 1, errors: 1 },
      true,
    ],
  ] as const)(
    'keeps backups inside their folder when %s',
    async (_, during, change, expected, linkKept) => {
      const elsewhere = path.join(dataDir, 'elsewhere');
      fs.mkdirSync(elsewhere);
      fs.writeFileSync(path.join(elsewhere, 'a.jpg'), 'unrelated artwork');
      const rendered = {
        buffer: Buffer.from('rendered'),
        contentType: 'image/jpeg',
      };
      const collection = createCollection({
        id: 1,
        type: 'movie',
        deleteAfterDays: 30,
        arrAction: ServarrAction.DELETE,
      });
      collection.collectionMedia = ['a', 'b'].map((mediaServerId) =>
        createCollectionMedia(collection, { mediaServerId }),
      );
      const provider = makeProvider({
        downloadImage: jest
          .fn()
          .mockImplementationOnce(async () => {
            if (during === 'download') change(elsewhere);
            return Buffer.from('original');
          })
          .mockResolvedValue(Buffer.from('original')),
      });

      const service = new OverlayProcessorService(
        makeProviderFactory(provider) as any,
        makeMediaServerFactory() as any,
        {} as any,
        {} as any,
        { getSettings: jest.fn().mockResolvedValue({ enabled: true }) } as any,
        {
          getItemState: jest.fn().mockResolvedValue(null),
          markProcessed: jest.fn().mockResolvedValue(undefined),
        } as any,
        {
          renderFromTemplate: jest
            .fn()
            .mockImplementationOnce(async () => {
              if (during !== 'render') return rendered;
              change(elsewhere);
              throw new Error('render failed');
            })
            .mockResolvedValue(rendered),
        } as any,
        {
          resolveForCollection: jest.fn().mockResolvedValue(makeTemplate()),
        } as any,
        { emit: jest.fn() } as any,
        createMockLogger(),
        new ExecutionLockService(),
        {} as any,
        {} as any,
      );

      const result = await service.processCollection(collection);

      expect(result).toMatchObject(expected);
      expect(fs.readdirSync(elsewhere)).toEqual(['a.jpg']);
      expect(fs.readFileSync(path.join(elsewhere, 'a.jpg'), 'utf8')).toBe(
        'unrelated artwork',
      );
      expect(
        fs
          .lstatSync(path.join(originals, 'a.jpg'), { throwIfNoEntry: false })
          ?.isSymbolicLink() ?? false,
      ).toBe(linkKept);
    },
  );

  it('drops the backup it just took when the render fails, so reset cannot restore it', async () => {
    const provider = makeProvider({
      downloadImage: jest.fn().mockResolvedValue(Buffer.from('poster')),
    });
    const renderService = {
      renderFromTemplate: jest
        .fn()
        .mockRejectedValue(new Error('sharp missing')),
    };

    const service = new OverlayProcessorService(
      makeProviderFactory(provider) as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      renderService as any,
      {} as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest.spyOn(service as any, 'loadOriginalPoster').mockReturnValue(null);
    const saveOriginal = jest
      .spyOn(service as any, 'saveOriginalPoster')
      .mockResolvedValue('/backup.jpg');
    const deleteOriginal = jest
      .spyOn(service as any, 'deleteOriginalPoster')
      .mockImplementation(() => {});

    const applied = await service.applyTemplateOverlay(
      'media-1',
      1,
      new Date(),
      makeTemplate(),
      provider as any,
    );

    expect(applied).toBe(false);
    expect(saveOriginal).toHaveBeenCalled();
    expect(deleteOriginal).toHaveBeenCalledWith('media-1');
    expect(provider.uploadImage).not.toHaveBeenCalled();
  });

  it.each([
    ['identical', async () => Buffer.from('rendered'), 'unchanged', 0],
    ['different', async () => Buffer.from('replaced'), true, 1],
    ['missing', async () => null, true, 1],
    [
      'unreadable',
      async () => {
        throw new Error('offline');
      },
      true,
      1,
    ],
  ] as const)(
    'uploads only when the current artwork differs from the render (%s current artwork)',
    async (_, current, expected, uploads) => {
      const provider = makeProvider({ downloadImage: jest.fn(current) });
      const stateService = { markProcessed: jest.fn() };
      const renderService = {
        renderFromTemplate: jest.fn().mockResolvedValue({
          buffer: Buffer.from('rendered'),
          contentType: 'image/jpeg',
        }),
      };

      const service = new OverlayProcessorService(
        makeProviderFactory(provider) as any,
        makeMediaServerFactory() as any,
        {} as any,
        {} as any,
        {} as any,
        stateService as any,
        renderService as any,
        {} as any,
        { emit: jest.fn() } as any,
        createMockLogger(),
        new ExecutionLockService(),
        {} as any,
        {} as any,
      );

      jest
        .spyOn(service as any, 'loadOriginalPoster')
        .mockReturnValue(Buffer.from('original'));

      const applied = await service.applyTemplateOverlay(
        'media-1',
        1,
        new Date(),
        makeTemplate(),
        provider as any,
      );

      expect(applied).toBe(expected);
      expect(provider.uploadImage).toHaveBeenCalledTimes(uploads);
      expect(stateService.markProcessed).toHaveBeenCalled();
    },
  );

  it('renders the Seerr requesters of an episode from its show and its own season', async () => {
    const provider = makeProvider({ downloadImage: jest.fn() });
    const mediaServer = makeMediaServer({
      getMetadata: jest.fn(async (id: string) =>
        id === 'episode-1'
          ? makeItem('episode-1', 'episode', {
              grandparentId: 'show-1',
              parentIndex: 2,
            })
          : makeItem('show-1', 'show'),
      ),
    });
    const renderService = {
      renderFromTemplate: jest.fn().mockResolvedValue({
        buffer: Buffer.from('rendered'),
        contentType: 'image/jpeg',
      }),
    };
    const seerrApi = {
      isConfigured: jest.fn().mockReturnValue(true),
      getRequestedByUsernames: jest.fn().mockResolvedValue(['requester-a']),
    };
    const metadataService = {
      resolveIdsFromMediaItemForService: jest
        .fn()
        .mockResolvedValue({ tmdb: 42 }),
    };

    const service = new OverlayProcessorService(
      makeProviderFactory(provider) as any,
      makeMediaServerFactory(mediaServer) as any,
      {} as any,
      {} as any,
      {} as any,
      { markProcessed: jest.fn() } as any,
      renderService as any,
      {} as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      new ExecutionLockService(),
      seerrApi as any,
      metadataService as any,
    );

    jest
      .spyOn(service as any, 'loadOriginalPoster')
      .mockReturnValue(Buffer.from('original'));

    const template = makeTemplate({
      mode: 'titlecard',
      elements: [
        {
          id: 'requester',
          type: 'variable',
          x: 0,
          y: 0,
          width: 100,
          height: 20,
          rotation: 0,
          layerOrder: 0,
          opacity: 1,
          visible: true,
          segments: [{ type: 'variable', field: 'requestedBy' }],
          fontFamily: 'Inter',
          fontPath: 'Inter-Bold.ttf',
          fontSize: 12,
          fontColor: '#ffffff',
          fontWeight: 'bold',
          textAlign: 'left',
          verticalAlign: 'middle',
          backgroundColor: null,
          backgroundRadius: 0,
          backgroundPadding: 0,
          shadow: false,
          uppercase: false,
          dateFormat: 'MMM d',
          language: 'en-US',
          enableDaySuffix: false,
          textToday: 'today',
          textDay: 'in 1 day',
          textDays: 'in {0} days',
        },
      ],
    });

    await service.applyTemplateOverlay(
      'episode-1',
      1,
      new Date(),
      template,
      provider as any,
    );

    expect(
      metadataService.resolveIdsFromMediaItemForService,
    ).toHaveBeenCalledWith(expect.objectContaining({ id: 'show-1' }), 'seerr');
    expect(seerrApi.getRequestedByUsernames).toHaveBeenCalledWith(42, 'tv', 2);
    expect(renderService.renderFromTemplate.mock.calls[0][4]).toMatchObject({
      requestedBy: ['requester-a'],
    });
  });

  it('restores saved originals on reset, untracked ones too, and nothing outside or linked', async () => {
    const stateService = {
      getAllStates: jest.fn().mockResolvedValue([
        { collectionId: 1, mediaServerId: '../other' },
        { collectionId: 1, mediaServerId: 'media-1' },
      ]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const provider = makeProvider();
    const collectionRepos = makeCollectionRepos([]);

    const service = new OverlayProcessorService(
      makeProviderFactory(provider) as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    // media-2 was uploaded but its state write failed: without this, nothing
    // ever takes it off the media server again (#3549).
    fs.mkdirSync(originals, { recursive: true });
    const other = path.join(dataDir, 'overlays', 'other.jpg');
    fs.writeFileSync(other, 'unrelated artwork');
    fs.symlinkSync(other, path.join(originals, 'linked.jpg'));
    fs.writeFileSync(path.join(originals, 'media-1.jpg'), 'poster');
    fs.writeFileSync(path.join(originals, 'media-2.jpg'), 'untracked poster');

    await service.resetAllOverlays();

    expect(provider.uploadImage.mock.calls).toEqual([
      ['media-1', Buffer.from('poster'), 'image/jpeg'],
      ['media-2', Buffer.from('untracked poster'), 'image/jpeg'],
    ]);
    expect(service.lastResult).toMatchObject({ reverted: 2, errors: 2 });
    expect(fs.readFileSync(other, 'utf8')).toBe('unrelated artwork');
    expect(fs.readdirSync(originals)).toEqual(['linked.jpg']);
    expect(stateService.removeState.mock.calls).toEqual([[1, 'media-1']]);
  });

  it('leaves a run alone when reset is asked for while one is in progress', async () => {
    const stateService = { getAllStates: jest.fn() };
    const provider = makeProvider();
    const executionLock = new ExecutionLockService();

    const service = new OverlayProcessorService(
      makeProviderFactory(provider) as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      executionLock,
      {} as any,
      {} as any,
    );

    // The lock is what a run holds, so that is what reset has to find taken.
    const runHolds = executionLock.tryAcquire(OVERLAY_EXECUTION_LOCK_KEY)!;
    service.status = 'running';

    await service.resetAllOverlays();

    expect(stateService.getAllStates).not.toHaveBeenCalled();
    expect(service.status).toBe('running');
    runHolds();
  });

  it('keeps overlay state on reset when individual uploads fail so retries are possible', async () => {
    const stateService = {
      getAllStates: jest
        .fn()
        .mockResolvedValue([{ collectionId: 1, mediaServerId: 'media-1' }]),
      clearAllStates: jest.fn().mockResolvedValue(undefined),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const provider = makeProvider({
      uploadImage: jest.fn().mockRejectedValue(new Error('upload failed')),
    });
    const providerFactory = makeProviderFactory(provider);
    const eventEmitter = { emit: jest.fn() };

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      {} as any,
      {} as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest
      .spyOn(service as any, 'loadOriginalPoster')
      .mockReturnValue(Buffer.from('poster'));
    const deleteSpy = jest
      .spyOn(service as any, 'deleteOriginalPoster')
      .mockImplementation(() => {});

    jest.spyOn(service as any, 'listBackedUpItemIds').mockReturnValue([]);

    await service.resetAllOverlays();

    expect(stateService.clearAllStates).not.toHaveBeenCalled();
    expect(stateService.removeState).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.Overlay_Reverted,
      expect.anything(),
    );
  });

  // The caller deletes the collection next and the state rows cascade with it,
  // so a revert that is skipped leaves overlays nothing can take off (#3558).
  it('queues a revert behind the work in flight, and keeps the name', async () => {
    const stateService = {
      getCollectionStates: jest
        .fn()
        .mockResolvedValue([{ mediaServerId: 'media-1' }]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const collectionRepos = makeCollectionRepos([
      { id: 7, type: 'movie', title: 'Target collection' },
    ]);
    const executionLock = new ExecutionLockService();
    const service = new OverlayProcessorService(
      makeProviderFactory(makeProvider()) as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      executionLock,
      {} as any,
      {} as any,
    );
    const revert = jest
      .spyOn(service as any, 'revertMultipleItems')
      .mockResolvedValue(undefined);

    const runHolds = executionLock.tryAcquire(OVERLAY_EXECUTION_LOCK_KEY)!;
    const count = await service.revertCollection(7);

    expect(count).toBe(1);
    expect(revert).not.toHaveBeenCalled();

    runHolds();
    await new Promise((resolve) => setImmediate(resolve));

    expect(revert).toHaveBeenCalledWith(
      7,
      [{ mediaServerId: 'media-1' }],
      'Target collection',
    );
  });

  it('holds the lock while reverting, and gives it back', async () => {
    const stateService = {
      getCollectionStates: jest
        .fn()
        .mockResolvedValue([{ mediaServerId: 'media-1' }]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const collectionRepos = makeCollectionRepos([
      { id: 7, type: 'movie', title: 'Target collection' },
    ]);
    const executionLock = new ExecutionLockService();
    const service = new OverlayProcessorService(
      makeProviderFactory(makeProvider()) as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      { emit: jest.fn() } as any,
      createMockLogger(),
      executionLock,
      {} as any,
      {} as any,
    );
    let lockedDuringRevert: boolean | undefined;
    jest
      .spyOn(service as any, 'revertMultipleItems')
      .mockImplementation(async () => {
        lockedDuringRevert =
          executionLock.tryAcquire(OVERLAY_EXECUTION_LOCK_KEY) === null;
      });

    await service.revertCollection(7);

    expect(lockedDuringRevert).toBe(true);
    expect(executionLock.tryAcquire(OVERLAY_EXECUTION_LOCK_KEY)).not.toBeNull();
  });

  it('emits one aggregated overlay reverted notification for revertCollection', async () => {
    const stateService = {
      getCollectionStates: jest
        .fn()
        .mockResolvedValue([
          { mediaServerId: 'media-1' },
          { mediaServerId: 'media-2' },
        ]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);
    const eventEmitter = { emit: jest.fn() };
    const collectionRepos = makeCollectionRepos([
      { id: 7, type: 'movie', title: 'Target collection' },
    ]);

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest
      .spyOn(service as any, 'loadOriginalPoster')
      .mockReturnValue(Buffer.from('poster'));
    jest
      .spyOn(service as any, 'deleteOriginalPoster')
      .mockImplementation(() => {});

    const count = await service.revertCollection(7);

    expect(count).toBe(2);
    const revertEmits = eventEmitter.emit.mock.calls.filter(
      ([eventName]) => eventName === MaintainerrEvent.Overlay_Reverted,
    );
    expect(revertEmits).toHaveLength(1);
    expect(revertEmits[0][1]).toEqual(
      expect.objectContaining({
        mediaItems: [
          { mediaServerId: 'media-1' },
          { mediaServerId: 'media-2' },
        ],
        collectionName: 'Target collection',
        identifier: { type: 'collection', value: 7 },
      }),
    );
  });

  it('treats an existence-check error as inconclusive and falls through to the upload', async () => {
    const stateService = {
      getCollectionStates: jest
        .fn()
        .mockResolvedValue([{ mediaServerId: 'media-1' }]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);
    const mediaServer = makeMediaServer({
      itemExists: jest.fn().mockRejectedValue(new Error('network blip')),
    });
    const eventEmitter = { emit: jest.fn() };
    const collectionRepos = makeCollectionRepos([
      { id: 42, type: 'movie', title: 'Flaky collection' },
    ]);

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory(mediaServer) as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest
      .spyOn(service as any, 'loadOriginalPoster')
      .mockReturnValue(Buffer.from('poster'));
    jest
      .spyOn(service as any, 'deleteOriginalPoster')
      .mockImplementation(() => {});

    await service.revertCollection(42);

    // Inconclusive existence → still attempt the upload so a transient
    // network blip can't drop a backup we'll need on the next run.
    expect(provider.uploadImage).toHaveBeenCalledWith(
      'media-1',
      expect.any(Buffer),
      'image/jpeg',
    );
  });

  it('does not count item-gone reverts as errors during process-all runs', async () => {
    const settingsService = {
      getSettings: jest.fn().mockResolvedValue({ enabled: true }),
    };
    const stateService = {
      getAllStates: jest
        .fn()
        .mockResolvedValue([{ collectionId: 42, mediaServerId: 'media-1' }]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const collection = createCollection({
      id: 1,
      title: 'Overlay run',
      type: 'movie',
      deleteAfterDays: null,
    });
    collection.collectionMedia = [];
    const collectionRepos = makeCollectionRepos([collection]);
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);
    const mediaServer = makeMediaServer({
      itemExists: jest.fn().mockResolvedValue(false),
    });
    const eventEmitter = { emit: jest.fn() };

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory(mediaServer) as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      settingsService as any,
      stateService as any,
      {} as any,
      {} as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest
      .spyOn(service as any, 'loadOriginalPoster')
      .mockReturnValue(Buffer.from('poster'));
    const deleteSpy = jest
      .spyOn(service as any, 'deleteOriginalPoster')
      .mockImplementation(() => {});

    const result = await service.processAllCollections();

    expect(result).toEqual({
      processed: 0,
      reverted: 0,
      skipped: 0,
      errors: 0,
    });
    expect(provider.uploadImage).not.toHaveBeenCalled();
    expect(deleteSpy).toHaveBeenCalledWith('media-1');
    expect(stateService.removeState).toHaveBeenCalledWith(42, 'media-1');
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.Overlay_Reverted,
      expect.anything(),
    );
  });

  it('clears state (but does not delete a non-existent backup) when no backup is saved', async () => {
    const stateService = {
      getCollectionStates: jest
        .fn()
        .mockResolvedValue([{ mediaServerId: 'media-1' }]),
      removeState: jest.fn().mockResolvedValue(undefined),
    };
    const provider = makeProvider();
    const providerFactory = makeProviderFactory(provider);
    const eventEmitter = { emit: jest.fn() };
    const collectionRepos = makeCollectionRepos([{ id: 42, type: 'movie' }]);

    const service = new OverlayProcessorService(
      providerFactory as any,
      makeMediaServerFactory() as any,
      collectionRepos.collectionRepo as any,
      collectionRepos.collectionMediaRepo as any,
      {} as any,
      stateService as any,
      {} as any,
      {} as any,
      eventEmitter as any,
      createMockLogger(),
      new ExecutionLockService(),
      {} as any,
      {} as any,
    );

    jest.spyOn(service as any, 'loadOriginalPoster').mockReturnValue(null);
    const deleteSpy = jest
      .spyOn(service as any, 'deleteOriginalPoster')
      .mockImplementation(() => {});

    await service.revertCollection(42);

    // Nothing to restore → upload never called.
    expect(provider.uploadImage).not.toHaveBeenCalled();
    // No backup on disk → nothing to delete.
    expect(deleteSpy).not.toHaveBeenCalled();
    // Clear state so we stop tracking this item.
    expect(stateService.removeState).toHaveBeenCalledWith(42, 'media-1');
  });

  describe('overlay inheritance', () => {
    const seasonCollection = (arrAction = ServarrAction.DELETE) => {
      const collection = createCollection({
        id: 1,
        title: 'Leaving seasons',
        type: 'season',
        arrAction,
        deleteAfterDays: 10,
        overlayTemplateId: null,
      });
      collection.collectionMedia = [
        createCollectionMedia(collection, {
          mediaServerId: 'season-1',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
        createCollectionMedia(collection, {
          mediaServerId: 'season-2',
          addDate: new Date('2026-04-05T00:00:00.000Z'),
        }),
      ];
      return collection;
    };

    // Children keyed by parent id; anything unlisted has none.
    const childrenOf = (tree: Record<string, MediaItem[] | Error>) =>
      jest
        .fn()
        .mockImplementation((parentId: string) =>
          tree[parentId] instanceof Error
            ? Promise.reject(tree[parentId])
            : (tree[parentId] ?? []),
        );

    const buildService = (
      mediaServer: ReturnType<typeof makeMediaServer>,
      overrides: {
        stateService?: Record<string, jest.Mock>;
        collectionRepos?: ReturnType<typeof makeCollectionRepos>;
      } = {},
    ) => {
      const provider = makeProvider();
      const templateService = {
        resolveForCollection: jest
          .fn()
          .mockImplementation((_id: number | null, mode: OverlayTemplateMode) =>
            makeTemplate({ mode }),
          ),
      };
      const service = new OverlayProcessorService(
        makeProviderFactory(provider) as any,
        makeMediaServerFactory(mediaServer) as any,
        (overrides.collectionRepos?.collectionRepo ?? {}) as any,
        (overrides.collectionRepos?.collectionMediaRepo ?? {}) as any,
        { getSettings: jest.fn().mockResolvedValue({ enabled: true }) } as any,
        (overrides.stateService ?? {
          getItemState: jest.fn().mockResolvedValue(null),
        }) as any,
        {} as any,
        templateService as any,
        { emit: jest.fn() } as any,
        createMockLogger(),
        new ExecutionLockService(),
        {} as any,
        {} as any,
      );
      const applySpy = jest
        .spyOn(service, 'applyTemplateOverlay')
        .mockResolvedValue(true);
      return { service, applySpy, provider };
    };

    const drawn = (applySpy: jest.SpyInstance) =>
      applySpy.mock.calls.map((call) => [call[0], call[3]?.mode]);

    const dateFor = (applySpy: jest.SpyInstance, itemId: string) =>
      applySpy.mock.calls.find((call) => call[0] === itemId)?.[2];

    const showCollection = (overlayScope?: OverlayScope) => {
      const collection = createCollection({
        id: 1,
        title: 'Leaving shows',
        type: 'show',
        arrAction: ServarrAction.DELETE,
        deleteAfterDays: 30,
        overlayTemplateId: null,
        overlayScope,
      });
      collection.collectionMedia = [
        createCollectionMedia(collection, {
          mediaServerId: 'show-1',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
      ];
      return collection;
    };

    const showTree = (): Record<string, MediaItem[] | Error> => ({
      'show-1': [
        makeItem('season-1', 'season', { index: 1 }),
        makeItem('season-2', 'season', { index: 2 }),
      ],
      'season-1': [makeItem('episode-1', 'episode')],
      'season-2': [makeItem('episode-2', 'episode')],
    });

    const showServer = (tree = showTree()) =>
      makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockResolvedValue([makeItem('show-1', 'show')]),
        getChildrenMetadata: childrenOf(tree),
      });

    const everything = [
      ['show-1', 'poster'],
      ['season-1', 'poster'],
      ['episode-1', 'titlecard'],
      ['season-2', 'poster'],
      ['episode-2', 'titlecard'],
    ];
    // Seasons and episodes are drawn because they leave with the show. The
    // scope says how far down that reaches.
    it.each([
      ['show_only', [['show-1', 'poster']]],
      [
        'show_seasons',
        [
          ['show-1', 'poster'],
          ['season-1', 'poster'],
          ['season-2', 'poster'],
        ],
      ],
      ['all', everything],
      // Saved before the scope existed.
      [undefined, everything],
    ] as const)(
      'draws what a deleted show takes with it, as far down as scope %s reaches',
      async (scope, expected) => {
        const { service, applySpy } = buildService(showServer());

        await service.processCollection(showCollection(scope) as any);

        expect(drawn(applySpy)).toEqual(expected);
      },
    );

    // Only a show collection offers the scope; a season collection's own
    // members sit below the show, so a stray value must not trim them.
    it('keeps a season collection drawing everything that leaves with it, whatever scope it carries', async () => {
      const collection = seasonCollection();
      collection.overlayScope = 'show_only';
      const mediaServer = makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockResolvedValue([
            makeItem('season-1', 'season', { parentId: 'show-1', index: 1 }),
            makeItem('season-2', 'season', { parentId: 'show-1', index: 2 }),
          ]),
        getChildrenMetadata: childrenOf(showTree()),
      });
      const { service, applySpy } = buildService(mediaServer);

      await service.processCollection(collection as any);

      expect(drawn(applySpy)).toEqual([
        ['season-1', 'poster'],
        ['season-2', 'poster'],
        ['episode-1', 'titlecard'],
        ['episode-2', 'titlecard'],
        ['show-1', 'poster'],
      ]);
    });

    describe('after the scope is narrowed', () => {
      // Drawn on by an earlier run, while the scope still reached every level.
      const drawnByEveryLevel = () =>
        ['show-1', 'season-1', 'episode-1', 'episode-2'].map(
          (mediaServerId) => ({ collectionId: 1, mediaServerId }),
        );

      const runNarrowed = async (
        collections: ReturnType<typeof createCollection>[],
        options: {
          mediaServer?: ReturnType<typeof makeMediaServer>;
          states?: { collectionId: number; mediaServerId: string }[];
        } = {},
      ) => {
        const states = options.states ?? drawnByEveryLevel();
        const stateService = {
          getItemState: jest.fn().mockResolvedValue(null),
          getAllStates: jest.fn().mockResolvedValue(states),
          getCollectionStates: jest
            .fn()
            .mockImplementation((collectionId: number) =>
              states.filter((state) => state.collectionId === collectionId),
            ),
          removeState: jest.fn().mockResolvedValue(undefined),
        };
        const { service, applySpy, provider } = buildService(
          options.mediaServer ?? showServer(),
          { stateService, collectionRepos: makeCollectionRepos(collections) },
        );
        jest
          .spyOn(service as any, 'loadOriginalPoster')
          .mockImplementation((id) => Buffer.from(`original ${id}`));
        const deleteBackup = jest
          .spyOn(service as any, 'deleteOriginalPoster')
          .mockImplementation(() => {});

        const result = await service.processAllCollections();

        return { result, applySpy, provider, stateService, deleteBackup };
      };

      it.each([
        ['show_only', ['season-1', 'episode-1', 'episode-2']],
        ['show_seasons', ['episode-1', 'episode-2']],
      ] as const)(
        'restores what %s leaves out from the saved originals, and keeps the show drawn',
        async (scope, restored) => {
          const { result, applySpy, provider, stateService, deleteBackup } =
            await runNarrowed([showCollection(scope)]);

          expect(provider.uploadImage.mock.calls).toEqual(
            restored.map((id) => [
              id,
              Buffer.from(`original ${id}`),
              'image/jpeg',
            ]),
          );
          // Backup and state go only once the original is back.
          expect(deleteBackup.mock.calls).toEqual(restored.map((id) => [id]));
          expect(stateService.removeState.mock.calls).toEqual(
            restored.map((id) => [1, id]),
          );
          expect(applySpy.mock.calls.map((call) => call[0])).toContain(
            'show-1',
          );
          expect(result).toMatchObject({
            reverted: restored.length,
            errors: 0,
          });
        },
      );

      it('leaves artwork another overlay collection still draws on', async () => {
        const seasons = createCollection({
          id: 2,
          title: 'Leaving seasons',
          type: 'season',
          arrAction: ServarrAction.DELETE,
          deleteAfterDays: 10,
          overlayTemplateId: null,
        });
        seasons.collectionMedia = [
          createCollectionMedia(seasons, {
            mediaServerId: 'season-1',
            addDate: new Date('2026-04-05T00:00:00.000Z'),
          }),
        ];
        const items: Record<string, MediaItem> = {
          'show-1': makeItem('show-1', 'show'),
          'season-1': makeItem('season-1', 'season', {
            parentId: 'show-1',
            index: 1,
          }),
        };
        const mediaServer = makeMediaServer({
          getMetadataBatch: jest
            .fn()
            .mockImplementation((ids: string[]) =>
              ids.map((id) => items[id]).filter(Boolean),
            ),
          getChildrenMetadata: childrenOf(showTree()),
        });

        const { applySpy, provider, stateService } = await runNarrowed(
          [showCollection('show_only'), seasons],
          { mediaServer },
        );

        // season-1 and its episode still leave with the season collection.
        expect(provider.uploadImage.mock.calls.map((call) => call[0])).toEqual([
          'episode-2',
        ]);
        expect(stateService.removeState.mock.calls).toEqual([[1, 'episode-2']]);
        expect(applySpy.mock.calls.map((call) => [call[0], call[1]])).toEqual([
          ['show-1', 1],
          ['season-1', 2],
          ['episode-1', 2],
        ]);
      });

      // A state row does not say what kind of item it is, so while the seasons
      // cannot be read even the episodes the scope no longer reaches are held.
      // Only that collection's: another collection's stale overlay still goes.
      it('holds what it drew while the seasons cannot be read, and only that', async () => {
        const movies = createCollection({
          id: 2,
          title: 'Leaving movies',
          type: 'movie',
          arrAction: ServarrAction.DELETE,
          deleteAfterDays: 30,
          overlayTemplateId: null,
        });
        // movie-1 left this collection since the last run.
        movies.collectionMedia = [];
        const { result, provider, stateService } = await runNarrowed(
          [showCollection('show_seasons'), movies],
          {
            mediaServer: showServer({
              'show-1': new Error('media server unreachable'),
            }),
            states: [
              ...drawnByEveryLevel(),
              { collectionId: 2, mediaServerId: 'movie-1' },
            ],
          },
        );

        expect(provider.uploadImage.mock.calls.map((call) => call[0])).toEqual([
          'movie-1',
        ]);
        expect(stateService.removeState.mock.calls).toEqual([[2, 'movie-1']]);
        expect(result.reverted).toBe(1);
      });
    });

    it('draws a show once no season of it is left outside, using the last to leave', async () => {
      const collection = seasonCollection();
      collection.collectionMedia.push(
        createCollectionMedia(collection, {
          mediaServerId: 'season-3',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
      );
      const mediaServer = makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockResolvedValue([
            makeItem('season-1', 'season', { parentId: 'show-1', index: 1 }),
            makeItem('season-2', 'season', { parentId: 'show-1', index: 2 }),
            makeItem('season-3', 'season', { parentId: 'show-2', index: 1 }),
          ]),
        getChildrenMetadata: childrenOf({
          'show-1': [
            makeItem('season-1', 'season', { index: 1 }),
            makeItem('season-2', 'season', { index: 2 }),
          ],
          // show-2 keeps season-4, so it is not emptying.
          'show-2': [
            makeItem('season-3', 'season', { index: 1 }),
            makeItem('season-4', 'season', { index: 2 }),
          ],
          'season-1': [makeItem('episode-1', 'episode')],
          'season-2': [makeItem('episode-2', 'episode')],
        }),
      });
      const { service, applySpy } = buildService(mediaServer);

      await service.processCollection(collection as any);

      expect(drawn(applySpy)).toEqual([
        ['season-1', 'poster'],
        ['season-2', 'poster'],
        ['season-3', 'poster'],
        ['episode-1', 'titlecard'],
        ['episode-2', 'titlecard'],
        ['show-1', 'poster'],
      ]);
      expect(dateFor(applySpy, 'show-1')).toEqual(
        dateFor(applySpy, 'season-2'),
      );
    });

    it('leaves the show alone when a Specials season stays behind', async () => {
      const collection = seasonCollection();
      const mediaServer = makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockResolvedValue([
            makeItem('season-1', 'season', { parentId: 'show-1', index: 1 }),
            makeItem('season-2', 'season', { parentId: 'show-1', index: 2 }),
          ]),
        getChildrenMetadata: childrenOf({
          'show-1': [
            makeItem('season-0', 'season', { index: 0 }),
            makeItem('season-1', 'season', { index: 1 }),
            makeItem('season-2', 'season', { index: 2 }),
          ],
        }),
      });
      const { service, applySpy } = buildService(mediaServer);

      await service.processCollection(collection as any);

      expect(drawn(applySpy)).toEqual([
        ['season-1', 'poster'],
        ['season-2', 'poster'],
      ]);
    });

    it('walks emptied episodes up to their season and its show', async () => {
      const collection = createCollection({
        id: 1,
        title: 'Leaving episodes',
        type: 'episode',
        arrAction: ServarrAction.DELETE,
        deleteAfterDays: 5,
        overlayTemplateId: null,
      });
      collection.collectionMedia = [
        createCollectionMedia(collection, {
          mediaServerId: 'episode-1',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
        createCollectionMedia(collection, {
          mediaServerId: 'episode-2',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
      ];
      const parents = { parentId: 'season-1', grandparentId: 'show-1' };
      const mediaServer = makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockResolvedValue([
            makeItem('episode-1', 'episode', parents),
            makeItem('episode-2', 'episode', parents),
          ]),
        getChildrenMetadata: childrenOf({
          'season-1': [
            makeItem('episode-1', 'episode'),
            makeItem('episode-2', 'episode'),
          ],
          'show-1': [makeItem('season-1', 'season', { index: 1 })],
        }),
      });
      const { service, applySpy } = buildService(mediaServer);

      await service.processCollection(collection as any);

      expect(drawn(applySpy)).toEqual([
        ['episode-1', 'titlecard'],
        ['episode-2', 'titlecard'],
        ['season-1', 'poster'],
        ['show-1', 'poster'],
      ]);
    });

    it('recovers the season through the show when episodes carry no season link (issue #3534)', async () => {
      const collection = createCollection({
        id: 1,
        title: 'Leaving episodes',
        type: 'episode',
        arrAction: ServarrAction.DELETE,
        deleteAfterDays: 5,
        overlayTemplateId: null,
      });
      collection.collectionMedia = [
        createCollectionMedia(collection, {
          mediaServerId: 'episode-1',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
        createCollectionMedia(collection, {
          mediaServerId: 'episode-2',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
      ];
      // Plex "Seasons: Hide" strips parentId from episodes; the show id and
      // the season number remain.
      const parents = { grandparentId: 'show-1', parentIndex: 1 };
      const mediaServer = makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockResolvedValue([
            makeItem('episode-1', 'episode', parents),
            makeItem('episode-2', 'episode', parents),
          ]),
        getChildrenMetadata: childrenOf({
          'season-1': [
            makeItem('episode-1', 'episode'),
            makeItem('episode-2', 'episode'),
          ],
          'show-1': [makeItem('season-1', 'season', { index: 1 })],
        }),
      });
      const { service, applySpy } = buildService(mediaServer);

      await service.processCollection(collection as any);

      expect(drawn(applySpy)).toEqual([
        ['episode-1', 'titlecard'],
        ['episode-2', 'titlecard'],
        ['season-1', 'poster'],
        ['show-1', 'poster'],
      ]);
    });

    it('draws nothing for an action that keeps the files, and reverts what it drew before', async () => {
      const collection = seasonCollection(ServarrAction.UNMONITOR);
      const stateService = {
        getItemState: jest.fn().mockResolvedValue(null),
        // A member and an inherited parent, both drawn while the collection
        // still deleted.
        getAllStates: jest.fn().mockResolvedValue([
          { collectionId: 1, mediaServerId: 'season-1' },
          { collectionId: 1, mediaServerId: 'show-1' },
        ]),
        removeState: jest.fn().mockResolvedValue(undefined),
      };
      const getMetadataBatch = jest.fn();
      const mediaServer = makeMediaServer({ getMetadataBatch });
      const { service, applySpy } = buildService(mediaServer, {
        stateService,
        collectionRepos: makeCollectionRepos([collection]),
      });
      jest
        .spyOn(service as any, 'loadOriginalPoster')
        .mockReturnValue(Buffer.from('poster'));
      jest
        .spyOn(service as any, 'deleteOriginalPoster')
        .mockImplementation(() => {});

      const result = await service.processAllCollections();

      expect(getMetadataBatch).not.toHaveBeenCalled();
      expect(applySpy).not.toHaveBeenCalled();
      expect(stateService.removeState).toHaveBeenCalledWith(1, 'season-1');
      expect(stateService.removeState).toHaveBeenCalledWith(1, 'show-1');
      expect(result.reverted).toBe(2);
    });

    it('draws nothing when a single collection is processed on its own', async () => {
      const collection = seasonCollection(ServarrAction.DO_NOTHING);
      const mediaServer = makeMediaServer({ getMetadataBatch: jest.fn() });
      const { service, applySpy } = buildService(mediaServer);

      await service.processCollection(collection as any);

      expect(applySpy).not.toHaveBeenCalled();
    });

    it('leaves a show that is itself in an overlay collection to its own countdown', async () => {
      const seasons = seasonCollection();
      const shows = createCollection({
        id: 2,
        title: 'Leaving shows',
        type: 'show',
        arrAction: ServarrAction.DELETE,
        deleteAfterDays: 30,
        overlayTemplateId: null,
      });
      shows.collectionMedia = [
        createCollectionMedia(shows, {
          mediaServerId: 'show-1',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
      ];
      // Both collections read presence now, so answer per id.
      const items: Record<string, MediaItem> = {
        'season-1': makeItem('season-1', 'season', {
          parentId: 'show-1',
          index: 1,
        }),
        'season-2': makeItem('season-2', 'season', {
          parentId: 'show-1',
          index: 2,
        }),
        'show-1': makeItem('show-1', 'show'),
      };
      const mediaServer = makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockImplementation((ids: string[]) =>
            ids.map((id) => items[id]).filter(Boolean),
          ),
        getChildrenMetadata: childrenOf({
          'show-1': [
            makeItem('season-1', 'season', { index: 1 }),
            makeItem('season-2', 'season', { index: 2 }),
          ],
        }),
      });
      const { service, applySpy } = buildService(mediaServer, {
        stateService: {
          getItemState: jest.fn().mockResolvedValue(null),
          getAllStates: jest.fn().mockResolvedValue([]),
        },
        collectionRepos: makeCollectionRepos([seasons, shows]),
      });

      await service.processAllCollections();

      // itemId + collectionId: the show is drawn once, by its own collection.
      expect(applySpy.mock.calls.map((call) => [call[0], call[1]])).toEqual([
        ['season-1', 1],
        ['season-2', 1],
        ['show-1', 2],
      ]);
    });

    it('keeps drawing what it can read when one branch of the walk fails', async () => {
      const collection = seasonCollection();
      collection.collectionMedia.push(
        createCollectionMedia(collection, {
          mediaServerId: 'season-3',
          addDate: new Date('2026-04-01T00:00:00.000Z'),
        }),
      );
      const stateService = {
        getItemState: jest.fn().mockResolvedValue(null),
        // show-2 was drawn on a previous run; its hierarchy is unreadable now.
        getAllStates: jest
          .fn()
          .mockResolvedValue([{ collectionId: 1, mediaServerId: 'show-2' }]),
        getCollectionStates: jest
          .fn()
          .mockResolvedValue([{ collectionId: 1, mediaServerId: 'show-2' }]),
        removeState: jest.fn().mockResolvedValue(undefined),
      };
      const mediaServer = makeMediaServer({
        getMetadataBatch: jest
          .fn()
          .mockResolvedValue([
            makeItem('season-1', 'season', { parentId: 'show-1', index: 1 }),
            makeItem('season-2', 'season', { parentId: 'show-1', index: 2 }),
            makeItem('season-3', 'season', { parentId: 'show-2', index: 1 }),
          ]),
        getChildrenMetadata: childrenOf({
          'show-1': [
            makeItem('season-1', 'season', { index: 1 }),
            makeItem('season-2', 'season', { index: 2 }),
          ],
          'show-2': new Error('media server unreachable'),
        }),
      });
      const { service, applySpy } = buildService(mediaServer, {
        stateService,
        collectionRepos: makeCollectionRepos([collection]),
      });

      const result = await service.processAllCollections();

      expect(applySpy.mock.calls.map((call) => call[0])).toEqual([
        'season-1',
        'season-2',
        'season-3',
        'show-1',
      ]);
      expect(stateService.removeState).not.toHaveBeenCalled();
      expect(result.reverted).toBe(0);
    });
  });
});
