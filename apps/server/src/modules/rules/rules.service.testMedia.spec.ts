import {
  createMockLogger,
  createMockServarrTagService,
} from '../../../test/utils/data';
import cacheManager from '../api/lib/cache';
import { TracearrApiService } from '../api/tracearr-api/tracearr-api.service';
import { Application, RulePossibility } from './constants/rules.constants';
import { Rules } from './entities/rules.entities';
import { ArrLookupCache } from './helpers/arr-lookup-cache';
import { RulesService } from './rules.service';

describe('RulesService Test Media Tracearr freshness', () => {
  const createService = (firstValue: [number, number]) => {
    const tracearrApi = {
      prefetchHistory: jest.fn().mockResolvedValue(undefined),
      invalidateHistory: jest.fn(),
    } as unknown as jest.Mocked<TracearrApiService>;
    const mediaServer = {
      resetMetadataCache: jest.fn(),
      getMetadata: jest.fn().mockResolvedValue({ id: 'movie-1' }),
    };
    const rule = {
      id: 1,
      ruleGroupId: 1,
      section: 0,
      isActive: true,
      ruleJson: JSON.stringify({
        operator: null,
        action: RulePossibility.NOT_EXISTS,
        firstVal: firstValue,
        section: 0,
      }),
    } as Rules;
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([rule]),
    };
    const comparator = {
      executeRulesWithData: jest.fn().mockResolvedValue({ stats: [] }),
    };
    const service = new RulesService(
      {} as never,
      {
        findOne: jest.fn().mockResolvedValue({ id: 1, useRules: true }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { getService: jest.fn().mockResolvedValue(mediaServer) } as never,
      {
        getRepository: jest.fn().mockReturnValue({
          createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
        }),
      } as never,
      {} as never,
      { create: jest.fn().mockReturnValue(comparator) } as never,
      {} as never,
      {} as never,
      createMockServarrTagService() as never,
      createMockLogger() as never,
      tracearrApi,
      { getUsernames: jest.fn().mockResolvedValue([]) } as any,
    );

    return { service, tracearrApi, comparator };
  };

  it('refreshes Tracearr history before Test Media compares a Tracearr rule', async () => {
    const { service, tracearrApi, comparator } = createService([
      Application.TRACEARR,
      3,
    ]);

    await expect(service.testRuleGroupWithData(1, 'movie-1')).resolves.toEqual({
      code: 1,
      result: [],
    });

    expect(tracearrApi.prefetchHistory).toHaveBeenCalledTimes(1);
    // #3465: invalidating drops the snapshot the sweep resumes from.
    expect(tracearrApi.invalidateHistory).not.toHaveBeenCalled();
    expect(comparator.executeRulesWithData).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      undefined,
      undefined,
      expect.any(ArrLookupCache),
    );
  });

  // An action takes the series from the show: a former match that outlives the
  // test names another show's file.
  it('leaves nothing cached of Emby from before the test', async () => {
    const { service } = createService([Application.EMBY, 0]);
    const emby = cacheManager.getCache('emby').data;
    emby.set('emby:metadata:show-1', { id: 'show-1' });

    await service.testRuleGroupWithData(1, 'episode-1');

    expect(emby.keys()).toEqual([]);
  });

  it('reports a trashed item as unavailable instead of evaluating it', async () => {
    const { service } = createService([Application.PLEX, 43]);
    const { mediaServerFactory } = service as unknown as {
      mediaServerFactory: {
        getService: () => Promise<{ getMetadata: jest.Mock }>;
      };
    };
    (await mediaServerFactory.getService()).getMetadata.mockResolvedValue({
      id: 'episode-1',
      trashed: true,
    });

    await expect(
      service.testRuleGroupWithData(1, 'episode-1'),
    ).resolves.toEqual({
      code: 0,
      result:
        'This item is unavailable (in the media server trash) and is not evaluated',
    });
    // Asked for, as the media server reads it only on request.
    expect(
      (await mediaServerFactory.getService()).getMetadata,
    ).toHaveBeenCalledWith('episode-1', { trashState: true });
  });

  it('says the episodes could not be read when the trash is unconfirmed', async () => {
    const { service } = createService([Application.PLEX, 14]);
    const { mediaServerFactory } = service as unknown as {
      mediaServerFactory: {
        getService: () => Promise<{ getMetadata: jest.Mock }>;
      };
    };
    (await mediaServerFactory.getService()).getMetadata.mockResolvedValue({
      id: 'season-1',
      trashed: true,
      trashedUnconfirmed: true,
    });

    await expect(service.testRuleGroupWithData(1, 'season-1')).resolves.toEqual(
      {
        code: 0,
        result:
          'The episodes of this item could not be read, so it is not evaluated',
      },
    );
  });
});
