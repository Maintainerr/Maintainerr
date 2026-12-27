import {
  DownloadClientType,
  maskSecret,
  MediaServerType,
  settingsUpdateSchema,
  TracearrSetting,
} from '@maintainerr/contracts';
import { TestBed, type Mocked } from '@suites/unit';
import { Repository } from 'typeorm';
import { InternalApiService } from '../api/internal-api/internal-api.service';
import { BACKGROUND_CONNECTION_TEST_TIMEOUT_MS } from '../api/lib/httpTimeouts';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { PlexApiService } from '../api/plex-api/plex-api.service';
import { SeerrApiService } from '../api/seerr-api/seerr-api.service';
import { ServarrService } from '../api/servarr-api/servarr.service';
import { StreamystatsApiService } from '../api/streamystats-api/streamystats-api.service';
import { TautulliApiService } from '../api/tautulli-api/tautulli-api.service';
import { TracearrApiService } from '../api/tracearr-api/tracearr-api.service';
import { MaintainerrLogger } from '../logging/logs.service';
import { Settings } from './entities/settings.entities';
import { RadarrSettings } from './entities/radarr_settings.entities';
import { SonarrSettings } from './entities/sonarr_settings.entities';
import { SportarrSettings } from './entities/sportarr_settings.entities';
import { SettingsOperationsService } from './settings-operations.service';
import { SettingsDataService, settingsRevision } from './settings-data.service';

describe('SettingsOperationsService', () => {
  let service: SettingsOperationsService;
  let settingsDataService: Mocked<SettingsDataService>;
  let settingsRepo: Mocked<Repository<Settings>>;
  let mediaServerFactory: Mocked<MediaServerFactory>;
  let plexApi: Mocked<PlexApiService>;
  let seerr: Mocked<SeerrApiService>;
  let tautulli: Mocked<TautulliApiService>;
  let streamystats: Mocked<StreamystatsApiService>;
  let tracearr: Mocked<TracearrApiService>;
  let internalApi: Mocked<InternalApiService>;
  let servarr: Mocked<ServarrService>;
  let logger: Mocked<MaintainerrLogger>;
  let radarrSettingsRepo: Mocked<Repository<RadarrSettings>>;
  let sonarrSettingsRepo: Mocked<Repository<SonarrSettings>>;
  let sportarrSettingsRepo: Mocked<Repository<SportarrSettings>>;

  const createSettings = (overrides: Partial<Settings> = {}): Settings =>
    Object.assign(new Settings(), {
      id: 1,
      clientId: 'client-id',
      applicationTitle: 'Maintainerr',
      applicationUrl: 'http://localhost:6246',
      apikey: 'api-key',
      locale: 'en',
      media_server_type: MediaServerType.PLEX,
      plex_name: 'Plex',
      plex_hostname: 'plex.local',
      plex_port: 32400,
      plex_ssl: 0,
      plex_auth_token: 'plex-token',
      seerr_url: 'http://seerr.local',
      seerr_api_key: 'seerr-key',
      tautulli_url: 'http://tautulli.local',
      tautulli_api_key: 'tautulli-key',
      collection_handler_job_cron: '0 * * * *',
      rules_handler_job_cron: '0 * * * *',
      ...overrides,
    });

  beforeEach(async () => {
    const { unit, unitRef } = await TestBed.solitary(
      SettingsOperationsService,
    ).compile();

    service = unit;
    settingsDataService = unitRef.get(SettingsDataService);
    settingsRepo = unitRef.get('SettingsRepository');
    radarrSettingsRepo = unitRef.get('RadarrSettingsRepository');
    sonarrSettingsRepo = unitRef.get('SonarrSettingsRepository');
    sportarrSettingsRepo = unitRef.get('SportarrSettingsRepository');
    mediaServerFactory = unitRef.get(MediaServerFactory);
    plexApi = unitRef.get(PlexApiService);
    servarr = unitRef.get(ServarrService);
    seerr = unitRef.get(SeerrApiService);
    tautulli = unitRef.get(TautulliApiService);
    streamystats = unitRef.get(StreamystatsApiService);
    tracearr = unitRef.get(TracearrApiService);
    internalApi = unitRef.get(InternalApiService);
    logger = unitRef.get(MaintainerrLogger);

    settingsRepo.findOne.mockResolvedValue(createSettings());
    settingsRepo.save.mockImplementation(
      async (settings) => settings as Settings,
    );
    settingsDataService.saveSettings.mockImplementation(
      async (settings) => settings as Settings,
    );
    settingsDataService.init.mockResolvedValue(undefined);
    settingsDataService.cronIsValid.mockImplementation((schedule) =>
      Boolean(schedule),
    );
    // SettingsOperationsService delegates field reads to the store snapshot.
    settingsDataService.plex_auth_token = 'plex-token';
    plexApi.initialize.mockResolvedValue(undefined);
    plexApi.validateAuthToken.mockResolvedValue('valid');
    plexApi.testConnection.mockResolvedValue({
      version: '1.0.0',
      machineIdentifier: 'server-id',
    });
    seerr.init.mockImplementation();
    tautulli.init.mockImplementation();
    streamystats.init.mockImplementation();
    tracearr.init.mockImplementation();
    internalApi.init.mockImplementation();
  });

  it('saves Tracearr settings and reinitializes the client', async () => {
    const setting: TracearrSetting = {
      url: 'http://tracearr.local',
      api_key: 'trr_pub_token',
    };
    tracearr.resolveServerId.mockResolvedValue(
      '11111111-1111-4111-8111-111111111111',
    );

    await expect(service.updateTracearrSetting(setting)).resolves.toEqual({
      status: 'OK',
      code: 1,
      message: 'Success',
    });

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        tracearr_url: setting.url,
        tracearr_api_key: setting.api_key,
        tracearr_server_id: '11111111-1111-4111-8111-111111111111',
      }),
    );
    expect(tracearr.init).toHaveBeenCalledTimes(1);
  });

  it('clears the Tracearr server selection when the reconfigured media server no longer matches', async () => {
    tracearr.savedServerTracksMediaServer.mockResolvedValue(false);

    await service.updateSettings({ plex_hostname: 'other-plex.local' });

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ tracearr_server_id: null }),
    );
    expect(tracearr.invalidateHistory).toHaveBeenCalledTimes(1);
  });

  // The selection survives an inconclusive check, but the snapshot it was
  // verified against does not: keeping it would let the next run read the
  // previous media server's history without probing again.
  it('keeps the Tracearr server selection but drops its snapshot when the match cannot be determined', async () => {
    tracearr.savedServerTracksMediaServer.mockResolvedValue(undefined);

    await service.updateSettings({ plex_hostname: 'other-plex.local' });

    expect(settingsDataService.saveSettings).not.toHaveBeenCalledWith(
      expect.objectContaining({ tracearr_server_id: null }),
    );
    expect(tracearr.invalidateHistory).toHaveBeenCalledTimes(1);
  });

  // Re-pointing is what invalidates the binding, so an unchanged save must not
  // drop the history snapshot and re-probe the media server for nothing.
  it('leaves the Tracearr snapshot alone when a Jellyfin save changes nothing', async () => {
    settingsRepo.findOne.mockResolvedValue(
      createSettings({
        media_server_type: MediaServerType.JELLYFIN,
        jellyfin_url: 'http://jellyfin.local',
        jellyfin_api_key: 'jellyfin-key',
      }),
    );
    jest.spyOn(service, 'testJellyfin').mockResolvedValue({
      status: 'OK',
      code: 1,
      message: 'Success',
      users: [{ id: 'user-1', name: 'admin' }],
    });

    await service.saveJellyfinSettings({
      jellyfin_url: 'http://jellyfin.local',
      jellyfin_api_key: 'jellyfin-key',
      jellyfin_user_id: 'user-1',
    });

    expect(tracearr.invalidateHistory).not.toHaveBeenCalled();
  });

  it('revalidates the Tracearr binding when a Jellyfin save changes the server', async () => {
    settingsRepo.findOne.mockResolvedValue(
      createSettings({
        media_server_type: MediaServerType.JELLYFIN,
        jellyfin_url: 'http://jellyfin.local',
        jellyfin_api_key: 'jellyfin-key',
      }),
    );
    jest.spyOn(service, 'testJellyfin').mockResolvedValue({
      status: 'OK',
      code: 1,
      message: 'Success',
      users: [{ id: 'user-1', name: 'admin' }],
    });

    await service.saveJellyfinSettings({
      jellyfin_url: 'http://other-jellyfin.local',
      jellyfin_api_key: 'jellyfin-key',
      jellyfin_user_id: 'user-1',
    });

    expect(tracearr.invalidateHistory).toHaveBeenCalledTimes(1);
  });

  it('defaults the Jellyfin admin user to the first admin the connection test lists', async () => {
    settingsRepo.findOne.mockResolvedValue(createSettings({}));
    jest.spyOn(service, 'testJellyfin').mockResolvedValue({
      status: 'OK',
      code: 1,
      message: 'Success',
      users: [
        { id: 'admin-1', name: 'admin' },
        { id: 'admin-2', name: 'other' },
      ],
    });

    await service.saveJellyfinSettings({
      jellyfin_url: 'http://jellyfin.local',
      jellyfin_api_key: 'jellyfin-key',
    });

    // Nothing else: written back, the row read before the connection test
    // undid what another route saved while it ran, such as a new title.
    expect(settingsDataService.saveSettings).toHaveBeenCalledWith({
      jellyfin_url: 'http://jellyfin.local',
      jellyfin_api_key: 'jellyfin-key',
      jellyfin_user_id: 'admin-1',
      jellyfin_server_name: null,
      media_server_type: MediaServerType.JELLYFIN,
    });
  });

  it('revokes the stored Plex token and keeps the server settings when clearing it', async () => {
    settingsRepo.findOne.mockResolvedValue(createSettings());

    const response = await service.deletePlexApiAuth();

    expect(response.status).toBe('OK');
    expect(plexApi.revokeAuthToken).toHaveBeenCalledWith('plex-token');
    expect(settingsRepo.update).toHaveBeenCalledWith(
      { id: 1 },
      { plex_auth_token: null },
    );
  });

  it('rejects Plex server setting changes when no Plex credentials are stored', async () => {
    settingsRepo.findOne.mockResolvedValue(
      createSettings({ plex_auth_token: null }),
    );

    const response = await service.updateSettings({
      plex_hostname: 'plex.internal',
    });

    expect(response).toEqual({
      status: 'NOK',
      code: 0,
      message: 'Authenticate with Plex before saving Plex server settings.',
    });
    expect(settingsDataService.saveSettings).not.toHaveBeenCalled();
  });

  it('accepts an update that omits the cron schedules', async () => {
    // Both routes merge over the stored row, so an absent schedule means "leave
    // as-is". Validating it anyway reached `undefined.trim()` and threw a 500.
    const response = await service.updateSettings({
      applicationTitle: 'Maintainerr Dev',
    });

    expect(response).toEqual({ status: 'OK', code: 1, message: 'Success' });
    expect(settingsDataService.saveSettings).toHaveBeenCalledTimes(1);
  });

  it('keeps a stored secret that comes back masked', async () => {
    // A read-modify-write sends GET's masks back through the schema, maybe
    // from a read older than the secret, or from before an upgrade, which
    // masked a secret with the spaces around it; storing one replaced the
    // secret with its mask, also when the secret's own dot ran into it. A
    // blank value reads as null, as unset, so it changes nothing either.
    const stored = createSettings({
      plex_auth_token: 'pl.x-token-1',
      jellyfin_api_key: 'jellyfin-key',
      jellyfin_user_id: '  ',
      emby_api_key: 'emby-key-12',
      seerr_api_key: ' seerr-key',
      ombi_api_key: 'ombi-key-2',
      tmdb_api_key: '',
      tvdb_api_key: '       ',
      tracearr_api_key: ' tracearr-key ',
      download_client_password: 'pass-word-12',
    });
    settingsRepo.findOne.mockResolvedValue(stored);
    const { unit: data, unitRef } =
      await TestBed.solitary(SettingsDataService).compile();
    const dataRepo: Mocked<Repository<Settings>> =
      unitRef.get('SettingsRepository');
    dataRepo.findOne.mockResolvedValue(stored);
    const body = settingsUpdateSchema.parse({
      ...(await data.getPublicSettings()),
      ombi_api_key: maskSecret('ombi-key-1'),
      tracearr_api_key: ' tr...ey ',
    });
    expect(body).toMatchObject({
      plex_auth_token: 'pl....n-1',
      jellyfin_api_key: 'jel...key',
      jellyfin_user_id: null,
      emby_api_key: 'emb...-12',
      seerr_api_key: 'see...key',
      tmdb_api_key: null,
      tvdb_api_key: '****',
      tautulli_api_key: 'tau...key',
      download_client_password: 'pas...-12',
    });

    await service.patchSettings(body);

    // Nothing changed, so nothing is written, a mask least of all.
    expect(settingsDataService.saveSettings).toHaveBeenCalledWith({});
  });

  it('keeps secrets out of the revision GET returns', async () => {
    // GET answers without authentication, and a revision over a secret would
    // let anyone test a guess at it.
    const { unit: data, unitRef } =
      await TestBed.solitary(SettingsDataService).compile();
    const dataRepo: Mocked<Repository<Settings>> =
      unitRef.get('SettingsRepository');
    const revisionWith = async (password: string) => {
      dataRepo.findOne.mockResolvedValue(
        createSettings({ download_client_password: password }),
      );
      return ((await data.getPublicSettings()) as { revision: string })
        .revision;
    };

    expect(await revisionWith('first-password')).toBe(
      await revisionWith('second-password'),
    );
  });

  it('takes a null as no change', async () => {
    // GET shows null for an unset column, and a body sent again still
    // carries it. As a clear, a null skipped the service's own route,
    // download_client_delete_data read it as true, and init selected a
    // server again, perhaps another one.
    const stored = createSettings({
      download_client_type: DownloadClientType.QBITTORRENT,
      download_client_delete_data: false,
    });
    settingsRepo.findOne.mockResolvedValue(stored);

    await service.patchSettings({
      revision: settingsRevision(stored),
      download_client_type: null,
      download_client_delete_data: null,
      tautulli_url: null,
      media_server_type: null,
      applicationTitle: 'New title',
    });

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith({
      applicationTitle: 'New title',
    });
  });

  it.each([
    {
      case: 'read before the settings changed',
      body: {
        revision: settingsRevision(
          createSettings({ applicationTitle: 'Earlier title' }),
        ),
        applicationTitle: 'New title',
      },
    },
    {
      case: 'with a null and no revision',
      body: { tautulli_url: null, applicationTitle: 'New title' },
    },
  ])('refuses a body $case', async ({ body }) => {
    // Sent back after the settings changed, a GET body put back what changed
    // since: a service set up after it, or a choice made since.
    const response = await service.patchSettings(body);

    expect(response).toEqual({
      status: 'NOK',
      code: 0,
      message:
        'The settings changed since this body was read, or it has no revision; read them again and send the change once more.',
    });
    expect(settingsDataService.saveSettings).not.toHaveBeenCalled();
  });

  it.each([
    {
      what: 'a changed secret',
      body: { tautulli_api_key: 'new-tautulli-key' },
      expected: { tautulli_api_key: 'new-tautulli-key' },
    },
    {
      // The schema keeps this password verbatim, so only GET's own mask of it
      // is one.
      what: 'a download client password shaped like a trimmed mask',
      body: { download_client_password: 'ab...ghi' },
      expected: { download_client_password: 'ab...ghi' },
    },
    {
      // Development took a null client type, so it needs no revision.
      what: 'cleanup choices sent with no download client',
      body: {
        download_client_type: null,
        download_client_delete_data: false,
        download_client_fallback_ratio: 2,
      },
      expected: {
        download_client_delete_data: false,
        download_client_fallback_ratio: 2,
      },
    },
  ])('saves $what', async ({ body, expected }) => {
    await service.patchSettings(body);

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining(expected),
    );
  });

  it.each([
    { when: 'its settings were deleted', storedKey: null, body: {} },
    {
      when: 'the same body clears its key',
      storedKey: 'jellyfin-key',
      body: { jellyfin_api_key: '' },
    },
  ])('unselects a media server when $when', async ({ storedKey, body }) => {
    // Its own DELETE clears the key and leaves the server selected.
    settingsRepo.findOne.mockResolvedValue(
      createSettings({
        media_server_type: MediaServerType.JELLYFIN,
        jellyfin_api_key: storedKey,
      }),
    );

    await service.patchSettings({ ...body, media_server_type: null });

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ media_server_type: null }),
    );
  });

  it('still rejects a schedule that is present but invalid', async () => {
    settingsDataService.cronIsValid.mockReturnValue(false);

    const response = await service.updateSettings({
      collection_handler_job_cron: 'not a cron',
    });

    expect(response).toEqual({
      status: 'NOK',
      code: 0,
      message: 'Update failed, invalid CRON value was found',
    });
    expect(settingsDataService.saveSettings).not.toHaveBeenCalled();
  });

  it.each([
    ['plex.local', 'HTTP://PLEX.LOCAL'],
    ['νασ.example', 'ΝΑΣ.Example'],
  ])(
    'treats %s and %s as the same Plex host for auth enforcement',
    async (stored, sent) => {
      settingsRepo.findOne.mockResolvedValue(
        createSettings({
          plex_auth_token: null,
          plex_hostname: stored,
          plex_port: 32400,
          plex_ssl: 0,
        }),
      );

      const response = await service.updateSettings({
        applicationTitle: 'Maintainerr Dev',
        plex_hostname: sent,
        plex_port: 32400,
        plex_ssl: 0,
      });

      expect(response).toEqual({ status: 'OK', code: 1, message: 'Success' });
      expect(settingsDataService.saveSettings).toHaveBeenCalledTimes(1);
    },
  );

  it('normalizes Plex hostname and derives ssl before saving', async () => {
    await service.updateSettings(
      createSettings({
        plex_hostname: 'HTTPS://Plex.Local',
        plex_port: 32400,
        plex_ssl: 0,
      }),
    );

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        plex_hostname: 'plex.local',
        plex_port: 32400,
        plex_ssl: 1,
      }),
    );
  });

  it('leaves the Plex token to signing in when the connection changes', async () => {
    await service.patchSettings({ plex_hostname: 'new-plex.local' });

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith(
      expect.not.objectContaining({ plex_auth_token: expect.anything() }),
    );
  });

  // Another save may clear the client after this one read it, which left the
  // replacement with the default options: delete the files, at ratio 0.5.
  it('stores a replaced download client with the options it keeps', async () => {
    const options = {
      download_client_delete_data: false,
      download_client_fallback_ratio: 1.75,
    };
    settingsRepo.findOne.mockResolvedValue(
      createSettings({ download_client_url: 'http://old.local', ...options }),
    );

    await service.patchSettings({ download_client_url: 'http://new.local' });

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith({
      download_client_url: 'http://new.local',
      ...options,
    });
  });

  // Normalizing the stored connection wrote plex_ssl 0 where it was null,
  // over a first Plex setup saved meanwhile.
  it('leaves the Plex connection alone when an update does not change it', async () => {
    settingsRepo.findOne.mockResolvedValue(
      createSettings({
        plex_hostname: 'abc.plex.direct',
        plex_port: 32400,
        plex_ssl: null,
      }),
    );

    const response = await service.patchSettings({
      applicationTitle: 'Maintainerr Dev',
      plex_port: 32400,
    });

    expect(response).toEqual({ status: 'OK', code: 1, message: 'Success' });
    expect(settingsDataService.saveSettings).toHaveBeenCalledWith({
      applicationTitle: 'Maintainerr Dev',
    });
  });

  it('lets an explicit plex_ssl update turn ssl off for a bare hostname', async () => {
    settingsRepo.findOne.mockResolvedValue(
      createSettings({
        plex_hostname: 'abc.plex.direct',
        plex_port: 32400,
        plex_ssl: 1,
      }),
    );

    const response = await service.patchSettings({ plex_ssl: 0 });

    expect(response).toEqual({ status: 'OK', code: 1, message: 'Success' });
    expect(settingsDataService.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ plex_ssl: 0 }),
    );
  });

  it.each([
    {
      change: 'connection',
      save: () =>
        service.updateSettings(createSettings({ plex_hostname: 'plex.other' })),
    },
    { change: 'token', save: () => service.savePlexApiAuthToken('new-token') },
  ])(
    'drops the running Plex client when its $change is saved (#4024)',
    async ({ save }) => {
      await save();

      expect(mediaServerFactory.uninitializeServer).toHaveBeenCalledWith(
        MediaServerType.PLEX,
      );
    },
  );

  it.each([
    ['addRadarrSetting', () => radarrSettingsRepo],
    ['updateRadarrSetting', () => radarrSettingsRepo],
    ['addSonarrSetting', () => sonarrSettingsRepo],
    ['updateSonarrSetting', () => sonarrSettingsRepo],
    ['addSportarrSetting', () => sportarrSettingsRepo],
    ['updateSportarrSetting', () => sportarrSettingsRepo],
  ] as const)(
    '%s saves the URL path and userinfo as typed',
    async (method, repo) => {
      // A reverse proxy can match a path, and a password, by case; lowering
      // the whole URL broke an *arr behind /Media/Radarr on save.
      await service[method]({
        id: 3,
        serverName: 'Arr',
        url: 'http://User:Pass@Arr.LOCAL:7878/Media/Arr',
        apiKey: 'api-key',
      });

      expect(repo().save).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'http://User:Pass@arr.local:7878/Media/Arr',
        }),
      );
    },
  );

  it.each([
    {
      where: 'up to a backslash',
      url: 'http://Arr.LOCAL:7878\\Media/Arr',
      saved: 'http://arr.local:7878\\Media/Arr',
    },
    {
      where: 'past extra slashes after the scheme',
      url: 'http:///Arr.LOCAL:7878/Media/Arr',
      saved: 'http:///arr.local:7878/Media/Arr',
    },
  ])(
    'reads the host $where, as the HTTP client does',
    async ({ url, saved }) => {
      // Both pass the URL schema, and the client reads the host as arr.local.
      await service.addRadarrSetting({
        serverName: 'Arr',
        url,
        apiKey: 'api-key',
      });

      expect(radarrSettingsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ url: saved }),
      );
    },
  );

  // Every bulk save lowered both stored URLs, so a Seerr behind /Media/Seerr
  // broke when the Jobs page was saved. The schema drops the trailing slash an
  // older version stored: sent back as GET shows it, that is no change; sent
  // without the slash, it is a correction.
  it.each([
    ['sent back as GET shows it', 'http://Tautulli.local/Media/Tautulli/', {}],
    [
      'corrected',
      'http://Tautulli.local/Media/Tautulli',
      {
        tautulli_url: 'http://tautulli.local/Media/Tautulli',
        tautulli_api_key: 'tautulli-key',
      },
    ],
  ])(
    'keeps the case of a changed URL path, a stored URL %s',
    async (_case, tautulliUrl, corrected) => {
      const stored = createSettings({
        tautulli_url: 'http://Tautulli.local/Media/Tautulli/',
      });
      settingsRepo.findOne.mockResolvedValue(stored);
      const sent = {
        revision: settingsRevision(stored),
        seerr_url: 'http://Seerr.LOCAL/Media/Seerr',
        tautulli_url: tautulliUrl,
      };

      await service.patchSettings(settingsUpdateSchema.parse(sent), sent);

      expect(settingsDataService.saveSettings).toHaveBeenCalledWith({
        seerr_url: 'http://seerr.local/Media/Seerr',
        seerr_api_key: 'seerr-key',
        ...corrected,
      });
    },
  );

  // A title saved from GET reloaded the running schedule with the stored one,
  // tidied of a trailing space, over a schedule saved meanwhile.
  it('reloads the collection schedule only when the request writes it', async () => {
    const stored = createSettings({
      collection_handler_job_cron: '0 2 * * * ',
    });
    settingsRepo.findOne.mockResolvedValue(stored);
    const sent = {
      revision: settingsRevision(stored),
      applicationTitle: 'New title',
      collection_handler_job_cron: '0 2 * * * ',
    };

    await service.patchSettings(settingsUpdateSchema.parse(sent), sent);

    expect(settingsDataService.saveSettings).toHaveBeenCalledWith({
      applicationTitle: 'New title',
    });
    expect(internalApi.getApi).not.toHaveBeenCalled();
  });

  it('validates stored Plex auth tokens without requiring server settings', async () => {
    settingsDataService.plex_auth_token = 'masked-plex-token';

    const response = await service.testPlexAuthToken();

    expect(response).toEqual({ status: 'OK', code: 1, message: 'Success' });
    expect(plexApi.validateAuthToken).toHaveBeenCalledTimes(1);
    expect(plexApi.testConnection).not.toHaveBeenCalled();
  });

  it('reports invalid credentials when plex.tv rejects the stored token', async () => {
    settingsDataService.plex_auth_token = 'masked-plex-token';
    plexApi.validateAuthToken.mockResolvedValue('invalid');

    const response = await service.testPlexAuthToken();

    expect(response).toEqual({
      status: 'NOK',
      code: 0,
      message:
        'Stored Plex credentials are invalid. Re-authenticate with Plex.',
    });
  });

  it('flags a plex.tv connectivity failure as unreachable, not invalid', async () => {
    settingsDataService.plex_auth_token = 'masked-plex-token';
    plexApi.validateAuthToken.mockResolvedValue('unreachable');

    const response = await service.testPlexAuthToken();

    expect(response.status).toBe('NOK');
    expect(response.unreachable).toBe(true);
    expect(response.message).not.toContain('invalid');
  });

  // Answered, not thrown, so it was never logged behind "check logs".
  it('logs why a Radarr test failed when another *arr answers', async () => {
    servarr.getRadarrApiClient.mockResolvedValue({
      info: jest
        .fn()
        .mockResolvedValue({ appName: 'Sonarr', version: '4.0.0' }),
    } as never);

    await expect(service.testRadarr(1)).resolves.toEqual({
      status: 'NOK',
      code: 0,
      message: 'Unexpected application name returned: Sonarr',
    });
    expect(logger.error).toHaveBeenCalledWith(
      'Radarr connection test failed: Unexpected application name returned: Sonarr',
    );
  });

  it('gives the daily media-server check the background budget', async () => {
    settingsDataService.media_server_type = MediaServerType.JELLYFIN;
    settingsDataService.jellyfin_url = 'http://jellyfin.local';
    settingsDataService.jellyfin_api_key = 'jf-key';
    mediaServerFactory.testJellyfinConnection.mockResolvedValue({
      success: true,
      serverName: 'My Server',
      version: '12.0.0',
    });

    await expect(service.testMediaServerConnection()).resolves.toBe(true);

    expect(mediaServerFactory.testJellyfinConnection).toHaveBeenCalledWith(
      'http://jellyfin.local',
      'jf-key',
      BACKGROUND_CONNECTION_TEST_TIMEOUT_MS,
    );
  });

  it('re-initialises Streamystats after a successful Jellyfin save', async () => {
    settingsRepo.findOne.mockResolvedValue(
      createSettings({ media_server_type: MediaServerType.JELLYFIN }),
    );
    mediaServerFactory.testJellyfinConnection.mockResolvedValue({
      success: true,
      serverName: 'My Server',
      version: '10.11.8',
      users: [{ id: 'user-1', name: 'admin' }],
    });
    mediaServerFactory.uninitializeServer.mockImplementation();

    const result = await service.saveJellyfinSettings({
      jellyfin_url: 'http://jellyfin.local',
      jellyfin_api_key: 'jf-key',
      jellyfin_user_id: 'user-1',
    });

    expect(result.code).toBe(1);
    // Streamystats reuses jellyfin_api_key + jellyfin_server_name; it must
    // re-init when those change.
    expect(streamystats.init).toHaveBeenCalled();
  });

  it('clears streamystats_url and re-initialises Streamystats when Jellyfin is removed', async () => {
    settingsRepo.findOne.mockResolvedValue(
      createSettings({
        media_server_type: MediaServerType.JELLYFIN,
        jellyfin_url: 'http://jellyfin.local',
        jellyfin_api_key: 'jf-key',
        streamystats_url: 'http://streamystats.local',
      }),
    );
    mediaServerFactory.uninitializeServer.mockImplementation();

    const result = await service.removeJellyfinSettings();

    expect(result.code).toBe(1);
    const saved = settingsDataService.saveSettings.mock.calls.at(
      -1,
    )?.[0] as Settings;
    expect(saved.streamystats_url).toBeNull();
    expect(streamystats.init).toHaveBeenCalled();
  });

  // JavaScript lowers a capital sigma before a hyphen to the final sigma,
  // which the URL parser reads as another host than the one typed.
  it.each([
    [
      'an *arr URL',
      async () => {
        await service.addRadarrSetting({
          serverName: 'Arr',
          url: 'http://ΝΑΣ-01.Example:7878',
          apiKey: 'api-key',
        });
        return (radarrSettingsRepo.save.mock.calls[0][0] as RadarrSettings).url;
      },
    ],
    [
      'the Plex hostname',
      async () => {
        await service.updateSettings(
          createSettings({ plex_hostname: 'ΝΑΣ-01.Example', plex_port: 7878 }),
        );
        const saved = settingsDataService.saveSettings.mock
          .calls[0][0] as Settings;
        return `http://${saved.plex_hostname}:7878`;
      },
    ],
  ])('saves %s with the host it was typed with', async (_case, save) => {
    expect(new URL(await save()).host).toBe(
      new URL('http://ΝΑΣ-01.Example:7878').host,
    );
  });
});
