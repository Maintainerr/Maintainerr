import { DataSource, Repository } from 'typeorm';
import {
  createMediaItem,
  createMediaLibrary,
  createMockLogger,
} from '../../../../test/utils/data';
import { MediaServerFactory } from '../../api/media-server/media-server.factory';
import { Collection } from '../../collections/entities/collection.entities';
import { SettingsOperationsService } from '../../settings/settings-operations.service';
import { Exclusion } from '../entities/exclusion.entities';
import { RuleGroup } from '../entities/rule-group.entities';
import { RulesService } from '../rules.service';
import { ExclusionTypeCorrectorService } from './exclusion-corrector.service';

describe('ExclusionTypeCorrectorService', () => {
  const logger = createMockLogger();

  const createQueryBuilder = (results: any[]) => ({
    where: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(results),
  });

  const createService = (options?: {
    exclusions?: any[];
    collections?: any[];
    ruleGroups?: any[];
    isSetup?: boolean;
    mediaServer?: { getMetadataBatch?: jest.Mock; itemExists?: jest.Mock };
  }) => {
    const {
      exclusions = [],
      collections = [],
      ruleGroups = [],
      isSetup = false,
    } = options ?? {};

    const exclusionRepo = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValue(createQueryBuilder(exclusions)),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockResolvedValue(undefined),
    };

    const collectionRepo = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValue(createQueryBuilder(collections)),
      save: jest.fn().mockResolvedValue(undefined),
    };

    const ruleGroupRepo = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValue(createQueryBuilder(ruleGroups)),
      find: jest.fn(async ({ where }: { where: Pick<RuleGroup, 'dataType'> }) =>
        ruleGroups.filter(({ dataType }) => dataType === where.dataType),
      ),
      save: jest.fn().mockResolvedValue(undefined),
    };

    const mediaServer = {
      getMetadataBatch: jest.fn().mockResolvedValue([]),
      itemExists: jest.fn().mockResolvedValue(true),
      ...options?.mediaServer,
    };

    const mediaServerFactory = {
      getService: jest.fn().mockResolvedValue(mediaServer),
    };

    const settings = {
      testSetup: jest.fn().mockResolvedValue(isSetup),
    };

    const rulesService = {
      removeExclusion: jest.fn(),
    };

    const service = new ExclusionTypeCorrectorService(
      mediaServerFactory as any,
      settings as any,
      rulesService as any,
      exclusionRepo as any,
      collectionRepo as any,
      ruleGroupRepo as any,
      logger as any,
    );

    return {
      service,
      exclusionRepo,
      collectionRepo,
      ruleGroupRepo,
      settings,
      mediaServerFactory,
      mediaServer,
      rulesService,
    };
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('onModuleInit - legacy integer type conversion', () => {
    it('converts legacy integer-as-string exclusion types to MediaItemType strings', async () => {
      const exclusions = [
        { id: 1, type: '1' },
        { id: 2, type: '2' },
        { id: 3, type: '3' },
        { id: 4, type: '4' },
      ];

      const { service, exclusionRepo } = createService({ exclusions });

      await service.onModuleInit();

      expect(exclusions[0].type).toBe('movie');
      expect(exclusions[1].type).toBe('show');
      expect(exclusions[2].type).toBe('season');
      expect(exclusions[3].type).toBe('episode');
      expect(exclusionRepo.save).toHaveBeenCalledWith(exclusions);
    });

    it('converts legacy integer-as-string collection types to MediaItemType strings', async () => {
      const collections = [
        { id: 10, type: '1' },
        { id: 11, type: '2' },
      ];

      const { service, collectionRepo } = createService({ collections });

      await service.onModuleInit();

      expect(collections[0].type).toBe('movie');
      expect(collections[1].type).toBe('show');
      expect(collectionRepo.save).toHaveBeenCalledWith(collections);
    });

    it('converts legacy integer-as-string rule_group dataType to MediaItemType strings', async () => {
      const ruleGroups = [
        { id: 20, dataType: '2' },
        { id: 21, dataType: '3' },
      ];

      const { service, ruleGroupRepo } = createService({ ruleGroups });

      await service.onModuleInit();

      expect(ruleGroups[0].dataType).toBe('show');
      expect(ruleGroups[1].dataType).toBe('season');
      expect(ruleGroupRepo.save).toHaveBeenCalledWith(ruleGroups);
    });
  });

  describe('onApplicationBootstrap - correctExclusionTypes', () => {
    it('logs warning when correctExclusionTypes fails', async () => {
      const { service, settings } = createService({ isSetup: true });
      settings.testSetup.mockRejectedValue(new Error('connection refused'));

      await service.onApplicationBootstrap();

      expect(logger.warn).toHaveBeenCalledWith(
        'Exclusion type corrections failed',
      );
      expect(logger.debug).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'connection refused' }),
      );
    });
  });

  describe('correctExclusionTypes - stale vs unreachable media (#3307 follow-up)', () => {
    it('backfills the type and saves only corrected rows', async () => {
      const exclusions = [{ id: 1, type: null, mediaServerId: '11' }];
      const { service, exclusionRepo, rulesService, mediaServer } =
        createService({
          exclusions,
          isSetup: true,
          mediaServer: {
            getMetadataBatch: jest
              .fn()
              .mockResolvedValue([{ id: '11', type: 'movie' }]),
          },
        });

      await service.onApplicationBootstrap();

      expect(exclusions[0].type).toBe('movie');
      expect(rulesService.removeExclusion).not.toHaveBeenCalled();
      expect(exclusionRepo.save).toHaveBeenLastCalledWith([exclusions[0]]);
      // An item the batch answered for needs no confirmation of its own.
      expect(mediaServer.itemExists).not.toHaveBeenCalled();
    });

    it('removes an exclusion only on a confirmed 404 and does not re-save the removed row', async () => {
      const exclusions = [{ id: 1, type: null, mediaServerId: '11' }];
      const { service, exclusionRepo, rulesService } = createService({
        exclusions,
        isSetup: true,
        mediaServer: {
          itemExists: jest.fn().mockResolvedValue(false),
        },
      });

      await service.onApplicationBootstrap();

      expect(rulesService.removeExclusion).toHaveBeenCalledWith(1);
      // Saving the full list would re-insert the row removed above.
      expect(exclusionRepo.save).toHaveBeenLastCalledWith([]);
    });

    // #4255: a gone movie's row stays, listed as missing, typed or not.
    it("keeps a gone untyped row as a movie when its rule group is a movie group's", async () => {
      const exclusions = [
        { id: 1, type: null, mediaServerId: '11', ruleGroupId: 5 },
        { id: 2, type: null, mediaServerId: '12', ruleGroupId: 6 },
      ];
      const { service, exclusionRepo, rulesService } = createService({
        exclusions,
        ruleGroups: [
          { id: 5, dataType: 'movie' },
          { id: 6, dataType: 'show' },
        ],
        isSetup: true,
        mediaServer: {
          itemExists: jest.fn().mockResolvedValue(false),
        },
      });

      await service.onApplicationBootstrap();

      expect(exclusions[0].type).toBe('movie');
      expect(exclusionRepo.save).toHaveBeenLastCalledWith([exclusions[0]]);
      expect(rulesService.removeExclusion.mock.calls).toEqual([[2]]);
    });

    it('keeps the exclusion when the existence check is inconclusive', async () => {
      const exclusions = [{ id: 1, type: null, mediaServerId: '11' }];
      const { service, rulesService } = createService({
        exclusions,
        isSetup: true,
        mediaServer: {
          itemExists: jest.fn().mockRejectedValue(new Error('unreachable')),
        },
      });

      await service.onApplicationBootstrap();

      expect(rulesService.removeExclusion).not.toHaveBeenCalled();
    });
  });
  // #4255: a movie exclusion learns what it lacks while its movie is still
  // there, whether written before ids were kept or while its movie had none
  // yet, and its library when the server names one (a folder is none). A gone
  // one is left for the rule run. Real SQLite: the rows the startup reads are
  // the behaviour.
  // The library is optional: an unread list still records the ids.
  it.each([
    {
      libraries: 'read',
      getLibraries: () => Promise.resolve([createMediaLibrary({ id: '1' })]),
      library: '1',
    },
    {
      libraries: 'unreadable',
      getLibraries: () => Promise.reject(new Error('timeout')),
      library: null,
    },
  ])(
    'completes what movie exclusions lack while their movie is there, its libraries $libraries',
    async ({ getLibraries, library }) => {
      const ds = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: [Exclusion],
        synchronize: true,
      }).initialize();
      try {
        const repo = ds.getRepository(Exclusion);
        const path = '/media/movies/Sample Movie (2019)/a.mp4';
        await repo.save([
          { mediaServerId: '11', type: 'movie' },
          { mediaServerId: '12', type: 'movie', path },
          { mediaServerId: '13', type: 'movie' },
        ]);
        const removeExclusion = jest.fn();
        const service = new ExclusionTypeCorrectorService(
          {
            getService: jest.fn().mockResolvedValue({
              getMetadataBatch: jest.fn().mockResolvedValue(
                [
                  ['11', '1'],
                  ['12', 'folder'],
                ].map(([id, library]) =>
                  createMediaItem({
                    id,
                    type: 'movie',
                    path,
                    providerIds: { tmdb: ['100'], tvdb: [] },
                    library: { id: library, title: '' },
                  }),
                ),
              ),
              getLibraries: jest.fn().mockImplementation(getLibraries),
              itemExists: jest.fn().mockResolvedValue(false),
            }),
          } as unknown as MediaServerFactory,
          {
            testSetup: jest.fn().mockResolvedValue(true),
          } as unknown as SettingsOperationsService,
          { removeExclusion } as unknown as RulesService,
          repo,
          {} as Repository<Collection>,
          {} as Repository<RuleGroup>,
          logger,
        );

        await service.onApplicationBootstrap();

        expect(
          (await repo.find({ order: { id: 'ASC' } })).map(
            ({ mediaServerId, tmdbId, path: stored, libraryId }) => [
              mediaServerId,
              tmdbId,
              stored,
              libraryId,
            ],
          ),
        ).toEqual([
          ['11', 100, path, library],
          ['12', 100, path, null],
          ['13', null, null, null],
        ]);
        expect(removeExclusion).not.toHaveBeenCalled();
      } finally {
        await ds.destroy();
      }
    },
  );
});
