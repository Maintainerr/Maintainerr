import {
  createMockLogger,
  createMockServarrTagService,
} from '../../../test/utils/data';
import { ServarrAction } from '../collections/interfaces/collection.interface';
import {
  Application,
  RulePossibility,
  RuleType,
} from './constants/rules.constants';
import { RulesService } from './rules.service';

describe('RulesService.updateRules', () => {
  const logger = createMockLogger();

  const createRulesService = (
    overrides: Partial<{
      rulesRepository: unknown;
      ruleGroupRepository: unknown;
      collectionMediaRepository: unknown;
      communityRuleKarmaRepository: unknown;
      exclusionRepo: unknown;
      settingsRepo: unknown;
      radarrSettingsRepo: unknown;
      sonarrSettingsRepo: unknown;
      sportarrSettingsRepo: unknown;
      collectionService: unknown;
      mediaServerFactory: unknown;
      connection: unknown;
      ruleYamlService: unknown;
      ruleComparatorServiceFactory: unknown;
      ruleMigrationService: unknown;
      eventEmitter: unknown;
      servarrTagService: unknown;
      ruleUsersService: unknown;
    }> = {},
  ) =>
    new RulesService(
      (overrides.rulesRepository ?? {}) as any,
      (overrides.ruleGroupRepository ?? {}) as any,
      (overrides.collectionMediaRepository ?? {}) as any,
      (overrides.communityRuleKarmaRepository ?? {}) as any,
      (overrides.exclusionRepo ?? {}) as any,
      (overrides.settingsRepo ?? {}) as any,
      (overrides.radarrSettingsRepo ?? {}) as any,
      (overrides.sonarrSettingsRepo ?? {}) as any,
      (overrides.sportarrSettingsRepo ?? {}) as any,
      (overrides.collectionService ?? {}) as any,
      (overrides.mediaServerFactory ?? {}) as any,
      (overrides.connection ?? {}) as any,
      (overrides.ruleYamlService ?? {}) as any,
      (overrides.ruleComparatorServiceFactory ?? {}) as any,
      (overrides.ruleMigrationService ?? {}) as any,
      (overrides.eventEmitter ?? {}) as any,
      (overrides.servarrTagService ?? createMockServarrTagService()) as any,
      logger as any,
      {} as any,
      (overrides.ruleUsersService ?? {
        getUsernames: jest.fn().mockResolvedValue([]),
      }) as any,
    );

  // Let the fire-and-forget membership reconcile settle before asserting on it.
  const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // TypeORM drops an undefined id from the where clause instead of rejecting
  // it, so this has to be caught before the lookup (#3384).
  it('rejects an update that names no rule group', async () => {
    const ruleGroupRepository = { findOne: jest.fn() };
    const service = createRulesService({ ruleGroupRepository });

    await expect(
      service.updateRules({
        libraryId: '1',
        dataType: 'movie',
        name: 'Test',
        rules: [],
        description: '',
      } as any),
    ).rejects.toMatchObject({
      status: 400,
      message: 'A rule group id is required',
    });
    expect(ruleGroupRepository.findOne).not.toHaveBeenCalled();
  });

  // Moving libraries wipes the collection's members. A library the media
  // server does not have is rejected before that happens, so a bad payload
  // cannot cost the collection its contents on the way to a 400.
  it('rejects an unknown library without wiping the collection first', async () => {
    const collectionMediaRepository = { delete: jest.fn() };
    const exclusionRepo = { delete: jest.fn() };
    const mediaServer = {
      getLibraries: jest
        .fn()
        .mockResolvedValue([{ id: '1', title: 'Movies', type: 'movie' }]),
      cleanupCollectionForLibrary: jest.fn(),
    };

    const service = createRulesService({
      ruleGroupRepository: {
        findOne: jest
          .fn()
          .mockResolvedValue({ id: 5, collectionId: 42, dataType: 'movie' }),
      },
      collectionMediaRepository,
      exclusionRepo,
      collectionService: {
        getCollection: jest
          .fn()
          .mockResolvedValue({ id: 42, libraryId: 'old-library' }),
      },
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue(mediaServer),
      },
    });

    await expect(
      service.updateRules({
        id: 5,
        libraryId: 'gone-library',
        dataType: 'movie',
        name: 'Test',
        rules: [],
        description: '',
      } as any),
    ).rejects.toMatchObject({
      status: 400,
      message: 'Library gone-library does not exist on the media server',
    });

    expect(collectionMediaRepository.delete).not.toHaveBeenCalled();
    expect(exclusionRepo.delete).not.toHaveBeenCalled();
    expect(mediaServer.cleanupCollectionForLibrary).not.toHaveBeenCalled();
  });

  // An action the handler refuses on every run (#4137) is rejected before a
  // type change wipes the collection's members.
  it('rejects an action Sonarr cannot take on episodes without wiping the collection first', async () => {
    const collectionMediaRepository = { delete: jest.fn() };
    const service = createRulesService({
      ruleGroupRepository: {
        findOne: jest
          .fn()
          .mockResolvedValue({ id: 5, collectionId: 42, dataType: 'season' }),
      },
      collectionMediaRepository,
      exclusionRepo: { delete: jest.fn() },
      collectionService: {
        getCollection: jest.fn().mockResolvedValue({ id: 42, libraryId: '2' }),
        releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
        saveCollection: jest.fn(),
        addLogRecord: jest.fn(),
      },
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue({
          getLibraries: jest
            .fn()
            .mockResolvedValue([{ id: '2', title: 'TV Shows', type: 'show' }]),
        }),
      },
    });

    await expect(
      service.updateRules({
        id: 5,
        libraryId: '2',
        dataType: 'episode',
        name: 'Episodes',
        description: '',
        rules: [],
        arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
        sonarrSettingsId: 1,
      } as any),
    ).rejects.toMatchObject({
      status: 400,
      message:
        'UNMONITOR_DELETE_EXISTING is not supported for episode collections managed by Sonarr. Supported: DELETE, UNMONITOR, DO_NOTHING',
    });
    expect(collectionMediaRepository.delete).not.toHaveBeenCalled();
  });

  it('continues past validation for date rules using custom_days values', async () => {
    const ruleGroupRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    const service = createRulesService({ ruleGroupRepository });

    // Reaching the (missing) rule group means validation let the rule through.
    await expect(
      service.updateRules({
        id: 999,
        libraryId: '1',
        dataType: 'movie',
        name: 'Test',
        description: '',
        rules: [
          {
            operator: null,
            action: RulePossibility.EQUALS,
            firstVal: [Application.PLEX, 7],
            customVal: {
              ruleTypeId: +RuleType.NUMBER,
              value: (330 * 86400).toString(),
            },
            section: 0,
          },
        ],
      } as any),
    ).rejects.toMatchObject({ status: 404 });

    expect(ruleGroupRepository.findOne).toHaveBeenCalledWith({
      where: { id: 999 },
    });
  });

  it('rejects numeric custom values for non-date rules', async () => {
    const ruleGroupRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    const service = createRulesService({ ruleGroupRepository });

    const result = await service.updateRules({
      id: 999,
      libraryId: '1',
      dataType: 'movie',
      name: 'Test',
      description: '',
      rules: [
        {
          operator: null,
          action: RulePossibility.EQUALS,
          firstVal: [Application.PLEX, 10],
          customVal: {
            ruleTypeId: +RuleType.NUMBER,
            value: '6',
          },
          section: 0,
        },
      ],
    } as any);

    expect(ruleGroupRepository.findOne).not.toHaveBeenCalled();
    expect(result).toEqual({
      code: 0,
      result: 'Validation failed',
      message: 'Validation failed',
    });
  });

  it('rejects missing operators on non-first rules before saving', async () => {
    const ruleGroupRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    const service = createRulesService({ ruleGroupRepository });

    const result = await service.updateRules({
      id: 999,
      libraryId: '1',
      dataType: 'movie',
      name: 'Test',
      description: '',
      rules: [
        {
          operator: null,
          action: RulePossibility.EXISTS,
          firstVal: [Application.PLEX, 10],
          section: 0,
        },
        {
          operator: null,
          action: RulePossibility.EXISTS,
          firstVal: [Application.PLEX, 10],
          section: 1,
        },
      ],
    } as any);

    expect(ruleGroupRepository.findOne).not.toHaveBeenCalled();
    expect(result).toEqual({
      code: 0,
      result: 'Operator is required for every rule after the first',
      message: 'Operator is required for every rule after the first',
    });
  });

  it('returns a clean status (not a crash) when a rule references a property not on this server', async () => {
    const ruleGroupRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    const service = createRulesService({ ruleGroupRepository });

    const result = await service.updateRules({
      id: 999,
      libraryId: '1',
      dataType: 'movie',
      name: 'Test',
      description: '',
      rules: [
        {
          operator: null,
          action: RulePossibility.EQUALS,
          // Application/property that does not exist (e.g. an imported rule for
          // an unconfigured service). Previously threw a TypeError that surfaced
          // as a generic "Unexpected error occurred".
          firstVal: [999, 999],
          customVal: { ruleTypeId: 0, value: '1' },
          section: 0,
        },
      ],
    } as any);

    expect(ruleGroupRepository.findOne).not.toHaveBeenCalled();
    expect(result).toEqual({
      code: 0,
      result: 'First value is not available for this server',
      message: 'First value is not available for this server',
    });
  });

  it('cleans up the previous library when a rule moves libraries', async () => {
    const rulesRepository = {
      delete: jest.fn().mockResolvedValue(undefined),
      save: jest.fn().mockResolvedValue(undefined),
    };

    const group = {
      id: 5,
      collectionId: 42,
      dataType: 'show',
    };

    const ruleGroupRepository = {
      findOne: jest.fn().mockResolvedValue(group),
    };

    const collectionMediaRepository = {
      delete: jest.fn().mockResolvedValue(undefined),
    };

    const exclusionRepo = {
      delete: jest.fn().mockResolvedValue(undefined),
    };

    const dbCollection = {
      id: 42,
      libraryId: 'old-library',
      mediaServerId: 'server-collection-id',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    };

    const collectionService = {
      getCollection: jest.fn().mockResolvedValue(dbCollection),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
      addLogRecord: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest.fn().mockResolvedValue({
        dbCollection: { id: 42 },
      }),
    };

    const mediaServer = {
      cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
      getLibraries: jest.fn().mockResolvedValue([
        {
          id: 'new-library',
          title: 'New Library',
          type: 'show',
        },
      ]),
    };

    const service = createRulesService({
      rulesRepository,
      ruleGroupRepository,
      collectionMediaRepository,
      exclusionRepo,
      collectionService,
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue(mediaServer),
      },
    });

    jest
      .spyOn(service as any, 'createOrUpdateGroup')
      .mockResolvedValue(group.id);

    const result = await service.updateRules({
      id: group.id,
      libraryId: 'new-library',
      dataType: 'show',
      name: 'Test Rule Group',
      description: 'Test description',
      rules: [],
      useRules: true,
      isActive: true,
      collection: {
        manualCollection: true,
        manualCollectionName: 'Shared Collection',
        keepLogsForMonths: 1,
      },
      notifications: [],
    } as any);

    // the old library and the manual flag travel on dbCollection
    expect(
      collectionService.releaseMediaServerCollectionForReset,
    ).toHaveBeenCalledWith(dbCollection);
    expect(collectionMediaRepository.delete).toHaveBeenCalledWith({
      collectionId: group.collectionId,
    });
    expect(collectionService.saveCollection).toHaveBeenCalledWith({
      ...dbCollection,
      mediaServerId: null,
    });
    expect(collectionService.updateCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        id: group.collectionId,
        libraryId: 'new-library',
      }),
    );
    expect(rulesRepository.delete).toHaveBeenCalledWith({
      ruleGroupId: group.id,
    });
    expect(result).toEqual({
      code: 1,
      result: 'Success',
      message: 'Success',
    });
  });

  // Leaving the collection block out of an update shouldn't throw, wipe media,
  // or quietly drop the saved keepLogsForMonths, manual link, or visibility
  // (#3044 + partial-update review).
  it('keeps existing collection settings when the collection block is omitted', async () => {
    const group = { id: 5, collectionId: 42, dataType: 'movie' };
    const dbCollection = {
      id: 42,
      libraryId: 'lib-1',
      mediaServerId: 'col-1',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
      visibleOnHome: true,
      visibleOnRecommended: true,
      deleteAfterDays: 30,
      overlayScope: 'show_only',
    };

    const collectionMediaRepository = { delete: jest.fn() };
    const collectionService = {
      getCollection: jest.fn().mockResolvedValue(dbCollection),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
      addLogRecord: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest
        .fn()
        .mockResolvedValue({ dbCollection: { id: 42 } }),
    };
    const mediaServer = {
      cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
      getLibraries: jest
        .fn()
        .mockResolvedValue([{ id: 'lib-1', title: 'Movies', type: 'movie' }]),
    };

    const service = createRulesService({
      rulesRepository: { delete: jest.fn(), save: jest.fn() },
      ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
      collectionMediaRepository,
      exclusionRepo: { delete: jest.fn() },
      collectionService,
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue(mediaServer),
      },
    });

    jest
      .spyOn(service as any, 'createOrUpdateGroup')
      .mockResolvedValue(group.id);

    const result = await service.updateRules({
      id: group.id,
      libraryId: 'lib-1',
      dataType: 'movie',
      name: 'No collection block',
      description: '',
      rules: [],
      useRules: true,
      isActive: true,
      // collection intentionally omitted
    } as any);

    // An absent block means "unchanged", not a crucial change or a reset.
    expect(collectionMediaRepository.delete).not.toHaveBeenCalled();
    expect(collectionService.updateCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        keepLogsForMonths: 6,
        manualCollection: true,
        manualCollectionName: 'Shared Collection',
        visibleOnHome: true,
        visibleOnRecommended: true,
        // The field that decides whether files get deleted: clearing it made
        // the whole collection due at once.
        deleteAfterDays: 30,
        // Widening a narrowed overlay scope would redraw every episode.
        overlayScope: 'show_only',
      }),
    );
    expect(result).toEqual({
      code: 1,
      result: 'Success',
      message: 'Success',
    });
  });

  // The rule-group payload is the only way the UI can turn the leftover-folder
  // cleanup off again; updateRules used to drop the field, so an enabled
  // collection could never be switched back.
  it('round-trips the leftover-folder cleanup opt-in, clamped to the chosen action', async () => {
    const runUpdate = async (arrAction: number) => {
      const group = { id: 5, collectionId: 42, dataType: 'movie' };
      const collectionService = {
        getCollection: jest.fn().mockResolvedValue({ id: 42 }),
        saveCollection: jest.fn().mockResolvedValue(undefined),
        releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
        addLogRecord: jest.fn().mockResolvedValue(undefined),
        updateCollection: jest
          .fn()
          .mockResolvedValue({ dbCollection: { id: 42 } }),
      };

      const service = createRulesService({
        rulesRepository: { delete: jest.fn(), save: jest.fn() },
        ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
        collectionMediaRepository: { delete: jest.fn() },
        exclusionRepo: { delete: jest.fn() },
        collectionService,
        mediaServerFactory: {
          getService: jest.fn().mockReturnValue({
            cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
            getLibraries: jest
              .fn()
              .mockResolvedValue([
                { id: 'lib-1', title: 'Movies', type: 'movie' },
              ]),
          }),
        },
      });

      jest
        .spyOn(service as any, 'createOrUpdateGroup')
        .mockResolvedValue(group.id);

      await service.updateRules({
        id: group.id,
        libraryId: 'lib-1',
        dataType: 'movie',
        name: 'Cleanup toggle',
        description: '',
        rules: [],
        useRules: true,
        isActive: true,
        arrAction,
        radarrSettingsId: 1,
        cleanupLeftoverFolders: true,
      } as any);

      return collectionService.updateCollection;
    };

    // Per-file delete: the folder is stranded, so the opt-in is honoured.
    expect(
      await runUpdate(ServarrAction.UNMONITOR_DELETE_ALL),
    ).toHaveBeenCalledWith(
      expect.objectContaining({ cleanupLeftoverFolders: true }),
    );
    // Whole-entity delete: Radarr removes the folder itself, so it is cleared.
    expect(await runUpdate(ServarrAction.DELETE)).toHaveBeenCalledWith(
      expect.objectContaining({ cleanupLeftoverFolders: false }),
    );
  });

  // Radarr runs it as Delete on its own server, and the API documents it for
  // every *arr.
  it("saves Radarr's unmonitor and delete existing as Delete on its own server", async () => {
    const group = { id: 5, collectionId: 42, dataType: 'movie' };
    const collectionService = {
      getCollection: jest.fn().mockResolvedValue({ id: 42 }),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
      addLogRecord: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest
        .fn()
        .mockResolvedValue({ dbCollection: { id: 42 } }),
    };
    const service = createRulesService({
      rulesRepository: { delete: jest.fn(), save: jest.fn() },
      ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
      collectionMediaRepository: { delete: jest.fn() },
      exclusionRepo: { delete: jest.fn() },
      collectionService,
      connection: {
        getRepository: () => ({
          existsBy: jest.fn().mockResolvedValue(true),
        }),
      },
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue({
          cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
          getLibraries: jest
            .fn()
            .mockResolvedValue([
              { id: 'lib-1', title: 'Movies', type: 'movie' },
            ]),
        }),
      },
    });
    jest
      .spyOn(service as any, 'createOrUpdateGroup')
      .mockResolvedValue(group.id);

    await service.updateRules({
      id: group.id,
      libraryId: 'lib-1',
      dataType: 'movie',
      name: 'Movies',
      description: '',
      rules: [],
      useRules: true,
      isActive: true,
      arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
      radarrSettingsId: 1,
      additionalArrSettingsIds: [2],
    });

    expect(collectionService.updateCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        arrAction: ServarrAction.DELETE,
        additionalArrSettingsIds: null,
      }),
    );
  });

  // Outside a movie library its members are shows or leagues, which Delete
  // would take from Sonarr or Sportarr. A server or overlay template that does
  // not exist (999 here) fails the collection's write, after the wipe.
  it.each([
    {
      where: 'outside a movie library',
      library: { id: '2', title: 'TV Shows', type: 'show' },
      ids: { radarrSettingsId: 1, sonarrSettingsId: 1 },
    },
    {
      where: 'for a Radarr server that does not exist',
      library: { id: '2', title: 'More Movies', type: 'movie' },
      ids: { radarrSettingsId: 999 },
    },
    {
      where: 'naming a Sonarr server that does not exist',
      library: { id: '2', title: 'More Movies', type: 'movie' },
      ids: { radarrSettingsId: 1, sonarrSettingsId: 999 },
    },
    {
      where: 'naming an overlay template that does not exist',
      library: { id: '2', title: 'More Movies', type: 'movie' },
      ids: { radarrSettingsId: 1, collection: { overlayTemplateId: 999 } },
    },
  ])(
    "refuses Radarr's unmonitor and delete existing $where without wiping the collection first",
    async ({ library, ids }) => {
      const collectionMediaRepository = { delete: jest.fn() };
      const service = createRulesService({
        ruleGroupRepository: {
          findOne: jest.fn().mockResolvedValue({
            id: 5,
            collectionId: 42,
            dataType: library.type,
          }),
        },
        collectionMediaRepository,
        exclusionRepo: { delete: jest.fn() },
        collectionService: {
          getCollection: jest
            .fn()
            .mockResolvedValue({ id: 42, libraryId: '1' }),
          releaseMediaServerCollectionForReset: jest
            .fn()
            .mockResolvedValue(true),
          saveCollection: jest.fn(),
          addLogRecord: jest.fn(),
        },
        connection: {
          getRepository: () => ({
            existsBy: ({ id }: { id: number }) => Promise.resolve(id !== 999),
          }),
        },
        mediaServerFactory: {
          getService: jest.fn().mockReturnValue({
            getLibraries: jest.fn().mockResolvedValue([library]),
          }),
        },
      });

      await expect(
        service.updateRules({
          id: 5,
          libraryId: '2',
          dataType: 'movie',
          name: 'Movies',
          description: '',
          rules: [],
          useRules: true,
          isActive: true,
          arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
          ...ids,
        } as any),
      ).rejects.toMatchObject({
        status: 400,
        message:
          'UNMONITOR_DELETE_EXISTING is not supported for movie collections managed by Radarr. Supported: DELETE, UNMONITOR_DELETE_ALL, UNMONITOR, DO_NOTHING, CHANGE_QUALITY_PROFILE',
      });
      expect(collectionMediaRepository.delete).not.toHaveBeenCalled();
    },
  );

  // A group saved without a media type has its collection's, which the rule
  // editor sends on the next save; an API client may send back the null it
  // read. Another type still resets it, as does a library that gives the
  // collection another (the collection endpoint can save a show collection
  // in a movie library).
  it.each([
    { library: 'movie', collection: 'movie', sent: 'movie', reset: false },
    { library: 'movie', collection: 'movie', sent: null, reset: false },
    { library: 'show', collection: 'show', sent: 'show', reset: false },
    { library: 'show', collection: 'show', sent: 'season', reset: true },
    { library: 'movie', collection: 'show', sent: 'show', reset: true },
  ] as const)(
    'resets a $collection collection in a $library library saved without a media type, sent $sent: $reset',
    async ({ library, collection, sent, reset }) => {
      const collectionMediaRepository = { delete: jest.fn() };
      const service = createRulesService({
        rulesRepository: { delete: jest.fn(), save: jest.fn() },
        ruleGroupRepository: {
          findOne: jest
            .fn()
            .mockResolvedValue({ id: 5, collectionId: 42, dataType: null }),
        },
        collectionMediaRepository,
        exclusionRepo: { delete: jest.fn() },
        collectionService: {
          getCollection: jest.fn().mockResolvedValue({
            id: 42,
            libraryId: 'lib-1',
            type: collection,
            manualCollection: false,
            manualCollectionName: '',
          }),
          saveCollection: jest.fn().mockResolvedValue(undefined),
          releaseMediaServerCollectionForReset: jest
            .fn()
            .mockResolvedValue(true),
          addLogRecord: jest.fn().mockResolvedValue(undefined),
          updateCollection: jest
            .fn()
            .mockResolvedValue({ dbCollection: { id: 42 } }),
        },
        mediaServerFactory: {
          getService: jest.fn().mockReturnValue({
            cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
            getLibraries: jest
              .fn()
              .mockResolvedValue([
                { id: 'lib-1', title: 'Library', type: library },
              ]),
          }),
        },
      });
      jest.spyOn(service as any, 'createOrUpdateGroup').mockResolvedValue(5);

      await service.updateRules({
        id: 5,
        libraryId: 'lib-1',
        dataType: sent,
        name: 'Renamed',
        description: '',
        rules: [],
        useRules: true,
        isActive: true,
        arrAction: ServarrAction.DO_NOTHING,
      });

      expect(collectionMediaRepository.delete).toHaveBeenCalledTimes(
        reset ? 1 : 0,
      );
    },
  );

  const buildSortTransitionFixture = (options: {
    previousSort: string | null;
    nextSort: string | null;
  }) => {
    const dbCollection = {
      id: 7,
      libraryId: 'lib-1',
      mediaServerId: 'plex-col-1',
      manualCollection: false,
      manualCollectionName: '',
      mediaServerSort: options.previousSort,
    } as any;

    const freshCollection = {
      ...dbCollection,
      mediaServerSort: options.nextSort,
    } as any;

    const collectionService = {
      getCollection: jest.fn().mockResolvedValue(dbCollection),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
      addLogRecord: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest.fn().mockResolvedValue({
        dbCollection: freshCollection,
      }),
      applyCollectionSort: jest.fn().mockResolvedValue(undefined),
    };

    const mediaServer = {
      cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
      getLibraries: jest
        .fn()
        .mockResolvedValue([{ id: 'lib-1', title: 'Movies', type: 'movie' }]),
    };

    const service = createRulesService({
      rulesRepository: { delete: jest.fn(), save: jest.fn() },
      ruleGroupRepository: {
        findOne: jest.fn().mockResolvedValue({
          id: 5,
          collectionId: dbCollection.id,
          dataType: 'movie',
        }),
      },
      collectionMediaRepository: { delete: jest.fn() },
      exclusionRepo: { delete: jest.fn() },
      collectionService,
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue(mediaServer),
      },
    });

    jest.spyOn(service as any, 'createOrUpdateGroup').mockResolvedValue(5);

    return { service, collectionService, dbCollection, freshCollection };
  };

  it('applies the collection sort immediately when newly enabled on save', async () => {
    const { service, collectionService, freshCollection } =
      buildSortTransitionFixture({
        previousSort: null,
        nextSort: 'title.asc',
      });

    await service.updateRules({
      id: 5,
      libraryId: 'lib-1',
      dataType: 'movie',
      name: 'rg',
      description: '',
      rules: [],
      useRules: false,
      isActive: true,
      collection: {
        manualCollection: false,
        manualCollectionName: '',
        keepLogsForMonths: 1,
        mediaServerSort: 'title.asc',
      },
      notifications: [],
    } as any);

    expect(collectionService.applyCollectionSort).toHaveBeenCalledWith(
      freshCollection,
    );
  });

  it('backfills *arr membership tags when tagInArr is turned on (false→true)', async () => {
    const group = { id: 5, collectionId: 42, dataType: 'movie' };
    const dbCollection = {
      id: 42,
      libraryId: '1',
      manualCollection: false,
      manualCollectionName: '',
      tagInArr: false,
    };
    const savedCollection = {
      id: 42,
      title: 'My Group',
      type: 'movie',
      radarrSettingsId: 1,
      tagInArr: true,
    };
    const members = [{ mediaServerId: 'm1', tmdbId: 1, tvdbId: null }];
    const servarrTagService = createMockServarrTagService();
    const collectionService = {
      getCollection: jest.fn().mockResolvedValue(dbCollection),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
      addLogRecord: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest
        .fn()
        .mockResolvedValue({ dbCollection: savedCollection }),
      getCollectionMedia: jest.fn().mockResolvedValue(members),
      applyCollectionSort: jest.fn(),
    };
    const mediaServer = {
      getLibraries: jest
        .fn()
        .mockResolvedValue([{ id: '1', title: 'Movies', type: 'movie' }]),
    };
    const service = createRulesService({
      rulesRepository: {
        delete: jest.fn().mockResolvedValue(undefined),
        save: jest.fn().mockResolvedValue(undefined),
      },
      ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
      collectionMediaRepository: {
        delete: jest.fn().mockResolvedValue(undefined),
      },
      collectionService,
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue(mediaServer),
      },
      servarrTagService,
    });
    jest
      .spyOn(service as any, 'createOrUpdateGroup')
      .mockResolvedValue(group.id);

    await service.updateRules({
      id: 5,
      libraryId: '1',
      dataType: 'movie',
      name: 'My Group',
      description: '',
      rules: [],
      useRules: false,
      isActive: true,
      radarrSettingsId: 1,
      tagInArr: true,
      collection: {
        manualCollection: false,
        manualCollectionName: '',
        keepLogsForMonths: 1,
      },
      notifications: [],
    } as any);
    await flushAsync();

    expect(servarrTagService.syncMembershipTags).toHaveBeenCalledWith(
      savedCollection,
      [{ mediaServerId: 'm1', tmdbId: 1, tvdbId: null }],
      [],
    );
  });

  it('untags members captured before the wipe when tagInArr is disabled alongside a crucial change', async () => {
    const group = { id: 5, collectionId: 42, dataType: 'movie' };
    const dbCollection = {
      id: 42,
      libraryId: 'old-lib',
      mediaServerId: 'srv-coll',
      manualCollection: false,
      manualCollectionName: '',
      title: 'My Group',
      type: 'movie',
      radarrSettingsId: 1,
      tagInArr: true,
    };
    const savedCollection = {
      id: 42,
      title: 'My Group',
      type: 'movie',
      radarrSettingsId: 1,
      tagInArr: false,
    };
    const members = [{ mediaServerId: 'm1', tmdbId: 1, tvdbId: null }];
    const servarrTagService = createMockServarrTagService();
    const collectionService = {
      getCollection: jest.fn().mockResolvedValue(dbCollection),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
      addLogRecord: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest
        .fn()
        .mockResolvedValue({ dbCollection: savedCollection }),
      // members exist pre-wipe; the crucial-change deletion empties them afterward
      getCollectionMedia: jest
        .fn()
        .mockResolvedValueOnce(members)
        .mockResolvedValue([]),
      applyCollectionSort: jest.fn(),
    };
    const mediaServer = {
      cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
      getLibraries: jest
        .fn()
        .mockResolvedValue([{ id: 'new-lib', title: 'Movies', type: 'movie' }]),
    };
    const service = createRulesService({
      rulesRepository: {
        delete: jest.fn().mockResolvedValue(undefined),
        save: jest.fn().mockResolvedValue(undefined),
      },
      ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
      collectionMediaRepository: {
        delete: jest.fn().mockResolvedValue(undefined),
      },
      exclusionRepo: { delete: jest.fn().mockResolvedValue(undefined) },
      collectionService,
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue(mediaServer),
      },
      servarrTagService,
    });
    jest
      .spyOn(service as any, 'createOrUpdateGroup')
      .mockResolvedValue(group.id);

    await service.updateRules({
      id: 5,
      libraryId: 'new-lib',
      dataType: 'movie',
      name: 'My Group',
      description: '',
      rules: [],
      useRules: false,
      isActive: true,
      radarrSettingsId: 1,
      tagInArr: false,
      collection: {
        manualCollection: false,
        manualCollectionName: '',
        keepLogsForMonths: 1,
      },
      notifications: [],
    } as any);
    await flushAsync();

    // untagged via the previous collection, using the pre-wipe member snapshot
    expect(servarrTagService.syncMembershipTags).toHaveBeenCalledWith(
      dbCollection,
      [],
      [{ mediaServerId: 'm1', tmdbId: 1, tvdbId: null }],
    );
  });

  describe('*arr membership tags on save', () => {
    const ruleMember = { mediaServerId: 'm1', tmdbId: 1, tvdbId: null };
    const manualMember = { mediaServerId: 'm2', tmdbId: 2, tvdbId: null };
    const members = [
      ruleMember,
      {
        ...manualMember,
        includedByRule: false,
        manualMembershipSource: 'local',
        isManual: true,
      },
    ];
    const tagging = {
      id: 42,
      libraryId: '1',
      manualCollection: false,
      manualCollectionName: '',
      title: 'My Group',
      type: 'movie',
      radarrSettingsId: 1,
      tagInArr: true,
    };

    const save = async (
      savedCollection: Record<string, unknown>,
      params: Record<string, unknown>,
    ) => {
      const group = { id: 5, collectionId: 42, dataType: 'movie' };
      const servarrTagService = createMockServarrTagService();
      const service = createRulesService({
        rulesRepository: {
          delete: jest.fn().mockResolvedValue(undefined),
          save: jest.fn().mockResolvedValue(undefined),
        },
        ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
        collectionMediaRepository: {
          delete: jest.fn().mockResolvedValue(undefined),
        },
        exclusionRepo: { delete: jest.fn().mockResolvedValue(undefined) },
        collectionService: {
          getCollection: jest.fn().mockResolvedValue(tagging),
          saveCollection: jest.fn().mockResolvedValue(undefined),
          releaseMediaServerCollectionForReset: jest
            .fn()
            .mockResolvedValue(true),
          addLogRecord: jest.fn().mockResolvedValue(undefined),
          updateCollection: jest
            .fn()
            .mockResolvedValue({ dbCollection: savedCollection }),
          getCollectionMedia: jest.fn().mockResolvedValue(members),
          applyCollectionSort: jest.fn(),
        },
        mediaServerFactory: {
          getService: jest.fn().mockReturnValue({
            getLibraries: jest.fn().mockResolvedValue([
              { id: '1', title: 'Movies', type: 'movie' },
              { id: '2', title: 'More Movies', type: 'movie' },
            ]),
          }),
        },
        servarrTagService,
      });
      jest
        .spyOn(service as any, 'createOrUpdateGroup')
        .mockResolvedValue(group.id);

      await service.updateRules({
        id: 5,
        libraryId: '1',
        dataType: 'movie',
        name: 'My Group',
        description: '',
        rules: [],
        useRules: false,
        isActive: true,
        radarrSettingsId: 1,
        tagInArr: true,
        collection: {
          manualCollection: false,
          manualCollectionName: '',
          keepLogsForMonths: 1,
        },
        notifications: [],
        ...params,
      } as any);
      await flushAsync();
      return servarrTagService.syncMembershipTags;
    };

    it('moves the tag to the new name, on rule-held members only', async () => {
      const change = { title: 'New Name', name: 'New Name' };
      const saved = { ...tagging, ...change };
      const sync = await save(saved, change);

      expect(sync).toHaveBeenNthCalledWith(
        1,
        tagging,
        [],
        [ruleMember, manualMember],
      );
      expect(sync).toHaveBeenNthCalledWith(2, saved, [ruleMember], []);
    });

    it('untags the members a crucial-setting reset wipes, tagging kept on', async () => {
      const sync = await save(
        { ...tagging, libraryId: '2' },
        { libraryId: '2' },
      );

      expect(sync).toHaveBeenCalledTimes(1);
      expect(sync).toHaveBeenCalledWith(
        tagging,
        [],
        [ruleMember, manualMember],
      );
    });
  });

  // A per-user rule keeps working on the items it can still resolve and pauses
  // on the rest, so an account that has since gone must not block every later
  // edit to the group it sits in.
  describe('a user the media server no longer reports', () => {
    const perUserRule = (username: string) => ({
      operator: null,
      action: RulePossibility.BIGGER,
      firstVal: [Application.TAUTULLI, 9],
      customVal: { ruleTypeId: 0, value: '3' },
      username,
      section: 0,
    });

    const updateWith = (username: string, savedUsername?: string) => {
      const service = createRulesService({
        ruleGroupRepository: {
          findOne: jest.fn().mockResolvedValue({ id: 1, collectionId: 1 }),
        },
        ruleUsersService: {
          getUsernames: jest.fn().mockResolvedValue(['alice']),
        },
      });
      jest
        .spyOn(service, 'getRules')
        .mockResolvedValue(
          savedUsername
            ? ([
                { ruleJson: JSON.stringify(perUserRule(savedUsername)) },
              ] as never)
            : ([] as never),
        );

      return service.updateRules({
        id: 1,
        libraryId: '1',
        name: 'Per-user group',
        description: '',
        useRules: true,
        isActive: true,
        rules: [perUserRule(username)],
        collection: { keepLogsForMonths: 6 },
      } as never);
    };

    it('keeps a user the group already saved', async () => {
      // The save itself runs past validation into repositories this test does
      // not stand up, so assert only on what is under test: it is not the
      // username that stops it.
      const outcome = await updateWith('bob', 'bob').catch((error) => error);

      expect(outcome).not.toMatchObject({
        result: "The media server has no user named 'bob'",
      });
    });

    it('still rejects one the group never had', async () => {
      await expect(updateWith('bob')).resolves.toMatchObject({
        code: 0,
        result: "The media server has no user named 'bob'",
      });
    });
  });
  // #11: turning "keep in Maintainerr only" on tears down the media-server
  // collection. Keyed on the flag, not on the toggle transition: a failed delete
  // keeps the link, so every later save retries it. Turning it back off needs
  // nothing - the next run recreates it through the ordinary add path.
  describe('keep in Maintainerr only', () => {
    const saveWith = async ({
      dbCollection,
      savedCollection,
      params = {},
    }: {
      dbCollection: Record<string, unknown>;
      savedCollection: Record<string, unknown>;
      params?: Record<string, unknown>;
    }) => {
      const group = { id: 5, collectionId: 42, dataType: 'movie' };
      const collectionService = {
        getCollection: jest.fn().mockResolvedValue(dbCollection),
        saveCollection: jest.fn().mockResolvedValue(undefined),
        releaseMediaServerCollectionForReset: jest.fn().mockResolvedValue(true),
        addLogRecord: jest.fn().mockResolvedValue(undefined),
        updateCollection: jest
          .fn()
          .mockResolvedValue({ dbCollection: savedCollection }),
        stopMediaServerSync: jest.fn().mockResolvedValue(undefined),
      };

      const service = createRulesService({
        rulesRepository: { delete: jest.fn(), save: jest.fn() },
        ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
        collectionMediaRepository: { delete: jest.fn() },
        exclusionRepo: { delete: jest.fn() },
        collectionService,
        mediaServerFactory: {
          getService: jest.fn().mockReturnValue({
            cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
            getLibraries: jest
              .fn()
              .mockResolvedValue([
                { id: 'lib-1', title: 'Movies', type: 'movie' },
              ]),
          }),
        },
      });
      jest
        .spyOn(service as any, 'createOrUpdateGroup')
        .mockResolvedValue(group.id);

      await service.updateRules({
        id: group.id,
        libraryId: 'lib-1',
        dataType: 'movie',
        name: 'Kept local',
        description: '',
        rules: [],
        useRules: true,
        isActive: true,
        keepInMaintainerrOnly: true,
        collection: { keepLogsForMonths: 6 },
        ...params,
      } as any);

      return collectionService;
    };

    it('removes the media server collection when it is turned on', async () => {
      const savedCollection = {
        id: 42,
        keepInMaintainerrOnly: true,
        mediaServerId: 'coll-1',
      };
      const collectionService = await saveWith({
        dbCollection: { id: 42, keepInMaintainerrOnly: false },
        savedCollection,
      });

      expect(collectionService.updateCollection).toHaveBeenCalledWith(
        expect.objectContaining({ keepInMaintainerrOnly: true }),
      );
      expect(collectionService.stopMediaServerSync).toHaveBeenCalledWith(
        savedCollection,
      );
    });

    it('retries on a later save when an earlier delete left the link behind', async () => {
      const savedCollection = {
        id: 42,
        keepInMaintainerrOnly: true,
        mediaServerId: 'coll-1',
      };
      const collectionService = await saveWith({
        dbCollection: { id: 42, keepInMaintainerrOnly: true },
        savedCollection,
      });

      expect(collectionService.stopMediaServerSync).toHaveBeenCalledWith(
        savedCollection,
      );
    });

    it('never keeps a custom collection in Maintainerr only - the two are exclusive', async () => {
      const collectionService = await saveWith({
        dbCollection: { id: 42 },
        savedCollection: { id: 42 },
        params: {
          name: 'Custom collection',
          collection: {
            manualCollection: true,
            manualCollectionName: 'Shared Collection',
            keepLogsForMonths: 6,
          },
        },
      });

      expect(collectionService.updateCollection).toHaveBeenCalledWith(
        expect.objectContaining({ keepInMaintainerrOnly: false }),
      );
      expect(collectionService.stopMediaServerSync).not.toHaveBeenCalled();
    });
  });

  // Deleting a Radarr server leaves its id in the saved list, and the editor
  // only lists servers that still exist, so the user cannot untick it. The save
  // must go through and drop it, not fail on an id the user cannot see.
  it('drops a saved additional server that has since been deleted', async () => {
    const group = { id: 5, collectionId: 42, dataType: 'movie' };
    const collectionService = {
      getCollection: jest.fn().mockResolvedValue({
        id: 42,
        libraryId: 'lib-1',
        additionalArrSettingsIds: [2, 3],
      }),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      addLogRecord: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest
        .fn()
        .mockResolvedValue({ dbCollection: { id: 42 } }),
    };

    const service = createRulesService({
      rulesRepository: { delete: jest.fn(), save: jest.fn() },
      ruleGroupRepository: { findOne: jest.fn().mockResolvedValue(group) },
      collectionMediaRepository: { delete: jest.fn() },
      exclusionRepo: { delete: jest.fn() },
      radarrSettingsRepo: { find: jest.fn().mockResolvedValue([{ id: 3 }]) },
      collectionService,
      mediaServerFactory: {
        getService: jest.fn().mockReturnValue({
          getLibraries: jest
            .fn()
            .mockResolvedValue([
              { id: 'lib-1', title: 'Movies', type: 'movie' },
            ]),
        }),
      },
    });
    jest
      .spyOn(service as any, 'createOrUpdateGroup')
      .mockResolvedValue(group.id);

    await service.updateRules({
      id: group.id,
      libraryId: 'lib-1',
      dataType: 'movie',
      name: 'Merged copies',
      description: '',
      rules: [],
      useRules: true,
      isActive: true,
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      additionalArrSettingsIds: [2, 3],
      collection: { keepLogsForMonths: 6 },
    } as any);

    expect(collectionService.updateCollection).toHaveBeenCalledWith(
      expect.objectContaining({ additionalArrSettingsIds: [3] }),
    );
  });
});
