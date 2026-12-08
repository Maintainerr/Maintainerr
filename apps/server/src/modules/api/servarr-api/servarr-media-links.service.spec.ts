import { MediaItem } from '@maintainerr/contracts';
import { Mocked, TestBed } from '@suites/unit';
import { MetadataService } from '../../metadata/metadata.service';
import { RadarrSettings } from '../../settings/entities/radarr_settings.entities';
import { SonarrSettings } from '../../settings/entities/sonarr_settings.entities';
import { SettingsDataService } from '../../settings/settings-data.service';
import { MediaServerFactory } from '../media-server/media-server.factory';
import { RadarrMovie } from './interfaces/radarr.interface';
import { SonarrSeries } from './interfaces/sonarr.interface';
import { ServarrMediaLinksService } from './servarr-media-links.service';
import { ServarrService } from './servarr.service';

describe('ServarrMediaLinksService', () => {
  let service: ServarrMediaLinksService;
  let settings: Mocked<SettingsDataService>;
  let metadata: Mocked<MetadataService>;
  let servarr: Mocked<ServarrService>;
  const getMetadata = jest.fn();
  const getMovieByTmdbId = jest.fn();
  const getSeriesByTvdbId = jest.fn();

  const movie = {
    id: 'movie-1',
    title: 'Sample Movie',
    type: 'movie',
    providerIds: { tmdb: ['77'] },
  } as MediaItem;
  const show = {
    id: 'show-1',
    title: 'Sample Series',
    type: 'show',
    providerIds: { tvdb: ['88'] },
  } as MediaItem;
  const radarr = (id: number, url = 'https://radarr.example/media/') =>
    Object.assign(new RadarrSettings(), {
      id,
      url,
      serverName: `Movies ${id}`,
      apiKey: 'server-only-secret',
    });
  const sonarr = () =>
    Object.assign(new SonarrSettings(), {
      id: 3,
      url: 'https://sonarr.example/tv/',
      serverName: 'TV',
      apiKey: 'server-only-secret',
    });

  beforeEach(async () => {
    getMetadata.mockReset();
    getMovieByTmdbId.mockReset();
    getSeriesByTvdbId.mockReset();
    const { unit, unitRef } = await TestBed.solitary(
      ServarrMediaLinksService,
    ).compile();
    service = unit;
    settings = unitRef.get(SettingsDataService);
    metadata = unitRef.get(MetadataService);
    servarr = unitRef.get(ServarrService);
    unitRef.get(MediaServerFactory).getService.mockResolvedValue({
      getMetadata,
    } as never);
    getMetadata.mockResolvedValue(movie);
    settings.getRadarrSettings.mockResolvedValue([radarr(1)]);
    settings.getSonarrSettings.mockResolvedValue([sonarr()]);
    metadata.resolveLookupCandidatesFromMediaItemForService.mockImplementation(
      async (item, source) =>
        item.id === movie.id && source === 'radarr'
          ? [{ providerKey: 'tmdb', id: 77 }]
          : item.id === show.id && source === 'sonarr'
            ? [{ providerKey: 'tvdb', id: 88 }]
            : [],
    );
    servarr.getRadarrApiClient.mockResolvedValue({
      getMovieByTmdbId,
    } as never);
    servarr.getSonarrApiClient.mockResolvedValue({
      getSeriesByTvdbId,
    } as never);
    getMovieByTmdbId.mockResolvedValue({
      id: 501,
      tmdbId: 77,
      titleSlug: '77',
    } as RadarrMovie);
    getSeriesByTvdbId.mockResolvedValue({
      id: 601,
      tvdbId: 88,
      titleSlug: 'sample-series-88',
    } as SonarrSeries);
  });

  it('links every matching Radarr instance with its own base path and the TMDb id', async () => {
    settings.getRadarrSettings.mockResolvedValue([
      radarr(1),
      radarr(2, 'http://movies-uhd.example/'),
    ]);

    expect(await service.getLinks(movie.id)).toEqual([
      {
        service: 'radarr',
        serverId: 1,
        serverName: 'Movies 1',
        url: 'https://radarr.example/media/movie/77',
      },
      {
        service: 'radarr',
        serverId: 2,
        serverName: 'Movies 2',
        url: 'http://movies-uhd.example/movie/77',
      },
    ]);
  });

  it.each(['show', 'season', 'episode'] as const)(
    'links a %s to the matched Sonarr series, using the show identity',
    async (type) => {
      const item =
        type === 'show'
          ? show
          : ({
              id: `${type}-1`,
              type,
              parentId: type === 'season' ? show.id : 'season-1',
              grandparentId: type === 'episode' ? show.id : undefined,
              providerIds: { tvdb: ['999'] },
            } as MediaItem);
      getMetadata.mockImplementation(async (id) =>
        id === show.id ? show : item,
      );

      expect(await service.getLinks(item.id)).toEqual([
        {
          service: 'sonarr',
          serverId: 3,
          serverName: 'TV',
          url: 'https://sonarr.example/tv/series/sample-series-88',
        },
      ]);
    },
  );

  it.each([null, undefined])(
    'omits an instance with an absent or failed record lookup (%s)',
    async (result) => {
      settings.getRadarrSettings.mockResolvedValue([radarr(1), radarr(2)]);
      getMovieByTmdbId
        .mockResolvedValueOnce(result)
        .mockResolvedValueOnce({ id: 502, tmdbId: 77 });

      expect(await service.getLinks(movie.id)).toEqual([
        {
          service: 'radarr',
          serverId: 2,
          serverName: 'Movies 2',
          url: 'https://radarr.example/media/movie/77',
        },
      ]);
    },
  );

  it('keeps other instance links when one instance cannot be initialized', async () => {
    settings.getRadarrSettings.mockResolvedValue([radarr(1), radarr(2)]);
    servarr.getRadarrApiClient.mockRejectedValueOnce(new Error('Unavailable'));

    expect(await service.getLinks(movie.id)).toEqual([
      {
        service: 'radarr',
        serverId: 2,
        serverName: 'Movies 2',
        url: 'https://radarr.example/media/movie/77',
      },
    ]);
  });

  it('does not guess a link when metadata resolution finds no supported id', async () => {
    metadata.resolveLookupCandidatesFromMediaItemForService.mockResolvedValue(
      [],
    );

    expect(await service.getLinks(movie.id)).toEqual([]);
  });

  it.each([undefined, movie])(
    'does not link a child when its parent is missing or is not a show (%s)',
    async (parent) => {
      getMetadata.mockResolvedValueOnce({
        id: 'episode-1',
        type: 'episode',
        grandparentId: show.id,
        providerIds: { tvdb: ['999'] },
      });
      getMetadata.mockResolvedValueOnce(parent);

      expect(await service.getLinks('episode-1')).toEqual([]);
    },
  );

  it('omits links when media-server metadata cannot be read', async () => {
    getMetadata.mockRejectedValue(new Error('Unavailable'));

    expect(await service.getLinks(movie.id)).toEqual([]);
  });

  it.each([
    'javascript:alert(1)',
    'file:///media/',
    'https://user:password@radarr.example/',
  ])('does not return an unsafe or credential-bearing URL: %s', async (url) => {
    settings.getRadarrSettings.mockResolvedValue([radarr(1, url)]);

    expect(await service.getLinks(movie.id)).toEqual([]);
  });

  it('does not propagate configuration query parameters or fragments to the browser', async () => {
    settings.getRadarrSettings.mockResolvedValue([
      radarr(1, 'https://radarr.example/media/?apikey=secret#fragment'),
    ]);

    expect(await service.getLinks(movie.id)).toEqual([
      {
        service: 'radarr',
        serverId: 1,
        serverName: 'Movies 1',
        url: 'https://radarr.example/media/movie/77',
      },
    ]);
  });

  it('encodes a Sonarr slug as a single route segment', async () => {
    getMetadata.mockResolvedValue(show);
    getSeriesByTvdbId.mockResolvedValue({
      id: 601,
      titleSlug: 'sample/series?view=all',
    });

    expect((await service.getLinks(show.id))[0]?.url).toBe(
      'https://sonarr.example/tv/series/sample%2Fseries%3Fview%3Dall',
    );
  });
});
