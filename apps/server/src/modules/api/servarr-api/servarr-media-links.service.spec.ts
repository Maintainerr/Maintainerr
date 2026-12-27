import { Mocked, TestBed } from '@suites/unit';
import { setTimeout } from 'node:timers/promises';
import { MetadataService } from '../../metadata/metadata.service';
import { SettingsDataService } from '../../settings/settings-data.service';
import { ServarrMediaLinksService } from './servarr-media-links.service';
import { ServarrService } from './servarr.service';

jest.mock('node:timers/promises', () => ({ setTimeout: jest.fn() }));

describe('ServarrMediaLinksService', () => {
  let service: ServarrMediaLinksService;
  let metadata: Mocked<MetadataService>;
  let servarr: Mocked<ServarrService>;
  let settings: Mocked<SettingsDataService>;
  const never = new Promise<never>(() => {});

  beforeEach(async () => {
    const { unit, unitRef } = await TestBed.solitary(
      ServarrMediaLinksService,
    ).compile();
    service = unit;
    metadata = unitRef.get(MetadataService);
    servarr = unitRef.get(ServarrService);
    settings = unitRef.get(SettingsDataService);
    jest.mocked(setTimeout).mockReturnValue(never);
  });

  const useRadarrs = (
    servers: [name: string, url: string, answer: unknown, library?: unknown][],
  ) => {
    settings.getRadarrSettings.mockResolvedValue(
      servers.map(([serverName, url], id) => ({
        id,
        serverName,
        url,
      })) as never,
    );
    servarr.getRadarrApiClient.mockImplementation(async (server) => {
      const [, , answer, library] = servers.find(
        ([, url]) => url === (server as { url: string }).url,
      );
      return {
        getMovies: async () => library,
        getMovieByTmdbId: async (tmdbId: number) =>
          tmdbId === 77 ? answer : null,
      } as never;
    });
    metadata.resolveLookupCandidatesForService.mockResolvedValue([
      { providerKey: 'tmdb', id: 77 },
    ]);
  };

  it('links a movie to its page in each Radarr that has it, without credentials', async () => {
    useRadarrs([
      ['HD', 'http://user:secret@hd.local/radarr', { titleSlug: '77' }],
      ['not tracked', 'http://4k.local', null],
      ['unreachable', 'http://down.local', undefined],
      ['behind a login page', 'http://login.local', '<'],
      ['Kids', 'http://kids.local:7878', { titleSlug: '77' }],
    ]);

    expect(await service.getLinks('radarr', 'movie-1')).toEqual([
      {
        serverId: 0,
        serverName: 'HD',
        url: 'http://hd.local/radarr/movie/77',
      },
      {
        serverId: 4,
        serverName: 'Kids',
        url: 'http://kids.local:7878/movie/77',
      },
    ]);
  });

  it('links a show to its page in Sonarr', async () => {
    settings.getSonarrSettings.mockResolvedValue([
      { id: 1, serverName: 'TV', url: 'http://tv.local' },
    ] as never);
    servarr.getSonarrApiClient.mockResolvedValue({
      getSeriesByTvdbId: async (id: number) =>
        id === 88 ? { titleSlug: 'sample-series' } : null,
    } as never);
    metadata.resolveLookupCandidatesForService.mockResolvedValue([
      { providerKey: 'tvdb', id: 88 },
    ]);

    expect(await service.getLinks('sonarr', 'show-1')).toEqual([
      {
        serverId: 1,
        serverName: 'TV',
        url: 'http://tv.local/series/sample-series',
      },
    ]);
  });

  it('does not wait for a server that is switched off', async () => {
    useRadarrs([
      ['Off', 'http://off.local', never],
      ['HD', 'http://hd.local', { titleSlug: '77' }],
    ]);
    jest
      .mocked(setTimeout)
      .mockReturnValueOnce(Promise.resolve(undefined))
      .mockReturnValue(never);

    expect(await service.getLinks('radarr', 'movie-1')).toEqual([
      { serverId: 1, serverName: 'HD', url: 'http://hd.local/movie/77' },
    ]);
  });

  it("goes by each server's own library when no provider knows the item (#3801)", async () => {
    useRadarrs([
      ['Off', 'http://off.local', { titleSlug: '77' }, never],
      ['HD', 'http://hd.local', { titleSlug: '77' }, [{ tmdbId: 77 }]],
      ['4K', 'http://4k.local', { titleSlug: '77' }, []],
    ]);
    jest
      .mocked(setTimeout)
      .mockReturnValueOnce(Promise.resolve(undefined))
      .mockReturnValue(never);
    metadata.resolveLookupCandidatesForService.mockImplementation(
      async (_item, _service, _ids, library) =>
        ((await library()) ?? []).map(({ tmdbId }) => ({
          providerKey: 'tmdb',
          id: tmdbId,
        })),
    );

    expect(await service.getLinks('radarr', 'movie-1')).toEqual([
      { serverId: 1, serverName: 'HD', url: 'http://hd.local/movie/77' },
    ]);
  });
});
