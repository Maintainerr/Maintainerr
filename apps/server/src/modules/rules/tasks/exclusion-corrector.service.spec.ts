import { createMockLogger } from '../../../../test/utils/data';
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
  }) => {
    const {
      exclusions = [],
      collections = [],
      ruleGroups = [],
    } = options ?? {};

    const exclusionRepo = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValue(createQueryBuilder(exclusions)),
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
      save: jest.fn().mockResolvedValue(undefined),
    };

    const service = new ExclusionTypeCorrectorService(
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
});
