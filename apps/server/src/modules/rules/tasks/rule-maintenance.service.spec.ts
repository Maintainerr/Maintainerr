import { Repository } from 'typeorm';
import { createMockLogger } from '../../../../test/utils/data';
import { Exclusion } from '../entities/exclusion.entities';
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
    const exclusionRepo = { update: jest.fn() };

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
      exclusionRepo as unknown as Repository<Exclusion>,
    );

    return {
      service,
      rulesService,
      mediaServer,
      collectionRepo,
      collectionsService,
      exclusionRepo,
    };
  };

  // Both prunes drop rows without asking the media server, so during an outage
  // they would strand a collection whose delete had just failed. The gate was
  // lost once already, when the task moved to the media-server abstraction.
  it.each([
    [true, [{ id: 2 }]],
    [false, []],
  ])(
    'prunes collections no rule group owns and types exclusions only while the media server is reachable (%s)',
    async (reachable, pruned) => {
      const { service, collectionRepo, collectionsService, exclusionRepo } =
        createService({
          reachable,
          collections: [{ id: 1 }, { id: 2 }],
          ruleGroups: [{ collection: { id: 1 } }],
          exclusions: [{ id: 1, mediaServerId: '11', type: null }],
          getMetadataBatch: jest
            .fn()
            .mockResolvedValue([{ id: '11', type: 'movie' }]),
        });

      await (service as any).executeTask();

      expect(collectionRepo.delete.mock.calls.map(([where]) => where)).toEqual(
        pruned,
      );
      expect(
        collectionsService.removeStaleCollectionMedia,
      ).toHaveBeenCalledTimes(reachable ? 1 : 0);
      expect(exclusionRepo.update).toHaveBeenCalledTimes(reachable ? 1 : 0);
    },
  );

  // The exclusions view lists typed rows only. The startup backfill that
  // typed them had not run since #2330.
  it('types an untyped exclusion from the media server', async () => {
    const { service, exclusionRepo } = createService({
      exclusions: [
        { id: 1, mediaServerId: '11', type: null },
        { id: 2, mediaServerId: '12', type: 'show' },
      ],
      getMetadataBatch: jest.fn().mockResolvedValue([
        { id: '11', type: 'season' },
        { id: '12', type: 'show' },
      ]),
    });

    await (
      service as unknown as { executeTask: () => Promise<void> }
    ).executeTask();

    expect(exclusionRepo.update.mock.calls).toEqual([[1, { type: 'season' }]]);
  });

  it('removes an exclusion only when the media server confirms the item is gone', async () => {
    const { service, rulesService } = createService({
      exclusions: [{ id: 1, mediaServerId: '11' }],
      itemExists: jest.fn().mockResolvedValue(false),
    });

    await (service as any).executeTask();

    expect(rulesService.removeExclusion).toHaveBeenCalledWith(1);
  });

  // #4255: a rule run moves it to the movie's new item, or the user removes it.
  it('keeps a gone movie exclusion', async () => {
    const { service, rulesService } = createService({
      exclusions: [{ id: 1, mediaServerId: '11', type: 'movie' }],
      itemExists: jest.fn().mockResolvedValue(false),
    });

    await (
      service as unknown as { executeTask: () => Promise<void> }
    ).executeTask();

    expect(rulesService.removeExclusion).not.toHaveBeenCalled();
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
});
