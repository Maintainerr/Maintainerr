import { getRepositoryToken } from '@nestjs/typeorm';
import { Mocked, TestBed } from '@suites/unit';
import { Repository } from 'typeorm';
import { createMockLogger } from '../../../../test/utils/data';
import { MediaServerFactory } from '../../api/media-server/media-server.factory';
import { IMediaServerService } from '../../api/media-server/media-server.interface';
import { Collection } from '../../collections/entities/collection.entities';
import { SettingsOperationsService } from '../../settings/settings-operations.service';
import { Exclusion } from '../entities/exclusion.entities';
import { RulesService } from '../rules.service';
import { RuleMaintenanceService } from './rule-maintenance.service';

describe('RuleMaintenanceService', () => {
  const createService = (options?: {
    exclusions?: any[];
    itemExists?: jest.Mock;
    getMetadataBatch?: jest.Mock;
    reachable?: boolean;
    collections?: { id: number }[];
    ruleGroups?: { collection?: { id: number } }[];
  }) => {
    const {
      exclusions = [],
      reachable = true,
      collections = [],
      ruleGroups = [],
    } = options ?? {};

    const mediaServer = {
      getMetadataBatch:
        options?.getMetadataBatch ?? jest.fn().mockResolvedValue([]),
      itemExists: options?.itemExists ?? jest.fn().mockResolvedValue(true),
    };

    const rulesService = {
      getAllExclusions: jest.fn().mockResolvedValue(exclusions),
      getRuleGroups: jest.fn().mockResolvedValue(ruleGroups),
      removeExclusion: jest.fn(),
    };

    const collectionRepo = {
      find: jest.fn().mockResolvedValue(collections),
      delete: jest.fn(),
    };
    const collectionsService = { removeStaleCollectionMedia: jest.fn() };

    const service = new RuleMaintenanceService(
      { createJob: jest.fn(), updateJob: jest.fn() } as any,
      createMockLogger() as any,
      {
        testMediaServerConnection: jest.fn().mockResolvedValue(reachable),
      } as any,
      rulesService as any,
      collectionRepo as any,
      { getService: jest.fn().mockResolvedValue(mediaServer) } as any,
      collectionsService as any,
    );

    return {
      service,
      rulesService,
      mediaServer,
      collectionRepo,
      collectionsService,
    };
  };

  // Both prunes drop rows without asking the media server, so during an outage
  // they would strand a collection whose delete had just failed. The gate was
  // lost once already, when the task moved to the media-server abstraction.
  it.each([
    [true, [{ id: 2 }]],
    [false, []],
  ])(
    'prunes collections no rule group owns only while the media server is reachable (%s)',
    async (reachable, pruned) => {
      const { service, collectionRepo, collectionsService } = createService({
        reachable,
        collections: [{ id: 1 }, { id: 2 }],
        ruleGroups: [{ collection: { id: 1 } }],
      });

      await (service as any).executeTask();

      expect(collectionRepo.delete.mock.calls.map(([where]) => where)).toEqual(
        pruned,
      );
      expect(
        collectionsService.removeStaleCollectionMedia,
      ).toHaveBeenCalledTimes(reachable ? 1 : 0);
    },
  );

  it('removes an exclusion only when the media server confirms the item is gone', async () => {
    const { service, rulesService } = createService({
      exclusions: [{ id: 1, mediaServerId: '11' }],
      itemExists: jest.fn().mockResolvedValue(false),
    });

    await (service as any).executeTask();

    expect(rulesService.removeExclusion).toHaveBeenCalledWith(1);
  });

  it('keeps the exclusion when the existence check is inconclusive (#3307 follow-up)', async () => {
    // getMetadata-based checks removed exclusions on a transient blip; the
    // itemExists contract throws on inconclusive and must not delete.
    const { service, rulesService } = createService({
      exclusions: [{ id: 1, mediaServerId: '11' }],
      itemExists: jest.fn().mockRejectedValue(new Error('unreachable')),
    });

    await (service as any).executeTask();

    expect(rulesService.removeExclusion).not.toHaveBeenCalled();
  });
  // #4255: a rule run moves a movie's exclusion once the movie is listed under
  // a new id. Until then, or for good, it stays listed as missing for the user
  // to remove, even one recorded before its ids were kept.
  it('keeps the exclusion of a gone movie', async () => {
    const { unit, unitRef } = await TestBed.solitary(
      RuleMaintenanceService,
    ).compile();
    unitRef
      .get(SettingsOperationsService)
      .testMediaServerConnection.mockResolvedValue(true);
    const collectionRepo: Mocked<Repository<Collection>> = unitRef.get(
      getRepositoryToken(Collection) as string,
    );
    collectionRepo.find.mockResolvedValue([]);
    const rulesService = unitRef.get(RulesService);
    rulesService.getRuleGroups.mockResolvedValue([]);
    rulesService.getAllExclusions.mockResolvedValue([
      Object.assign(new Exclusion(), {
        id: 1,
        mediaServerId: 'movie-1',
        type: 'movie',
      }),
      Object.assign(new Exclusion(), {
        id: 2,
        mediaServerId: 'episode-1',
        type: 'episode',
        tvdbId: 200,
        path: '/media/series/Sample Series/Season 01/a.mkv',
      }),
    ]);
    unitRef.get(MediaServerFactory).getService.mockResolvedValue({
      getMetadataBatch: jest.fn().mockResolvedValue([]),
      itemExists: jest.fn().mockResolvedValue(false),
    } as unknown as Mocked<IMediaServerService>);

    await unit.execute();

    expect(rulesService.removeExclusion.mock.calls).toEqual([[2]]);
  });
});
