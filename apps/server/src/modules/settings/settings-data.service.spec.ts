import { EventEmitter2 } from '@nestjs/event-emitter';
import { TestBed, type Mocked } from '@suites/unit';
import { DataSource, Repository } from 'typeorm';
import { createMockLogger } from '../../../test/utils/data';
import { Settings } from './entities/settings.entities';
import { SettingsDataService } from './settings-data.service';

describe('SettingsDataService', () => {
  let service: SettingsDataService;
  let settingsRepo: Mocked<Repository<Settings>>;
  let repos: Record<string, Mocked<Repository<unknown>>>;

  beforeEach(async () => {
    const { unit, unitRef } =
      await TestBed.solitary(SettingsDataService).compile();

    service = unit;
    settingsRepo = unitRef.get('SettingsRepository');
    repos = {
      SettingsRepository: settingsRepo as Mocked<Repository<unknown>>,
      RadarrSettingsRepository: unitRef.get('RadarrSettingsRepository'),
      SonarrSettingsRepository: unitRef.get('SonarrSettingsRepository'),
      SportarrSettingsRepository: unitRef.get('SportarrSettingsRepository'),
    };
  });

  // Null is reserved for rows the telemetry migration carried over, which are
  // the only ones the consent prompt should appear for.
  it('answers telemetry when it creates the initial settings row', async () => {
    settingsRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(
        Object.assign(new Settings(), { id: 1, telemetryEnabled: true }),
      );

    await service.init();

    expect(settingsRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({ telemetryEnabled: true }),
    );
    expect(service.telemetryEnabled).toBe(true);
  });

  it('leaves an existing row unanswered', async () => {
    settingsRepo.findOne.mockResolvedValue(
      Object.assign(new Settings(), {
        id: 1,
        media_server_type: 'plex',
        plex_auth_token: 'token',
        telemetryEnabled: null,
      }),
    );

    await service.init();

    expect(settingsRepo.insert).not.toHaveBeenCalled();
    expect(service.telemetryEnabled).toBeNull();
  });

  // A locked database rejects rather than throwing synchronously, so these
  // getters have to await inside their try for the catch to see it at all.
  it('answers a status object when the database is locked', async () => {
    const locked = () => Promise.reject(new Error('SQLITE_BUSY'));
    const getters: [string, 'find' | 'findOne', () => Promise<unknown>][] = [
      ['SettingsRepository', 'findOne', () => service.getSettings()],
      ['RadarrSettingsRepository', 'find', () => service.getRadarrSettings()],
      [
        'RadarrSettingsRepository',
        'findOne',
        () => service.getRadarrSetting(1),
      ],
      ['SonarrSettingsRepository', 'find', () => service.getSonarrSettings()],
      [
        'SonarrSettingsRepository',
        'findOne',
        () => service.getSonarrSetting(1),
      ],
      [
        'SportarrSettingsRepository',
        'find',
        () => service.getSportarrSettings(),
      ],
      [
        'SportarrSettingsRepository',
        'findOne',
        () => service.getSportarrSetting(1),
      ],
    ];

    for (const [repo, method, call] of getters) {
      repos[repo][method].mockImplementation(locked);

      await expect(call()).resolves.toEqual(
        expect.objectContaining({ status: 'NOK', code: 0 }),
      );
    }
  });

  describe('a save overlapping another write', () => {
    let dataSource: DataSource;
    let repo: Repository<Settings>;
    let emit: jest.Mock;
    let settings: SettingsDataService;

    beforeEach(async () => {
      dataSource = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: [Settings],
        synchronize: true,
      }).initialize();
      repo = dataSource.getRepository(Settings);
      await repo.insert({ plex_port: 32400, tmdb_api_key: 'stored-key' });
      emit = jest.fn();
      settings = new SettingsDataService(
        repo,
        undefined,
        undefined,
        undefined,
        { emit } as unknown as EventEmitter2,
        createMockLogger(),
      );
    });

    afterEach(() => dataSource.destroy());

    // Writing back the row it had read, a save undid a Plex sign-in stored in
    // between. Leaving out what looked stored, it kept half of a failover.
    it('writes all it is given and nothing else', async () => {
      const update = repo.update.bind(repo);
      jest.spyOn(repo, 'update').mockImplementationOnce(async (...args) => {
        await update(args[0], { plex_auth_token: 'new-token', plex_port: 443 });
        return update(...args);
      });
      const connection = { plex_hostname: 'new.local', plex_port: 32400 };

      await settings.saveSettings(connection);
      // Nothing to write is no error.
      await settings.saveSettings({});

      await expect(repo.findOne({ where: {} })).resolves.toMatchObject({
        plex_auth_token: 'new-token',
        ...connection,
      });
    });

    // The TMDB client takes a key only when the event shows it as changed.
    it('announces each save by the row the one before it left', async () => {
      jest.spyOn(repo, 'update').mockRejectedValueOnce(new Error('locked'));

      const saves = await Promise.allSettled(
        ['failed-key', 'new-key', 'stored-key'].map((tmdb_api_key) =>
          settings.saveSettings({ tmdb_api_key }),
        ),
      );

      expect(saves[0].status).toBe('rejected');
      expect(
        emit.mock.calls.map(([, { oldSettings, settings: saved }]) => [
          oldSettings.tmdb_api_key,
          saved.tmdb_api_key,
        ]),
      ).toEqual([
        ['stored-key', 'new-key'],
        ['new-key', 'stored-key'],
      ]);
    });

    // The reload after a save kept the address from before a Plex failover.
    it('does not reload over what changed after it read', async () => {
      const findOne = repo.findOne.bind(repo);
      let failover: Promise<void>;
      jest.spyOn(repo, 'findOne').mockImplementationOnce(async (options) => {
        const row = await findOne(options);
        failover = settings.updatePlexConnectionDetails({
          plex_hostname: 'new.local',
        });
        await new Promise(setImmediate);
        return row;
      });

      await settings.init();
      await failover;

      expect(settings.plex_hostname).toBe('new.local');
    });
  });
});
