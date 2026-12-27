import { ServarrMediaLink } from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { ArrLibrary } from '../../metadata/interfaces/metadata-lookup-policy.interface';
import { findMetadataLookupMatch } from '../../metadata/metadata-lookup.util';
import { MetadataService } from '../../metadata/metadata.service';
import { SettingsDataService } from '../../settings/settings-data.service';
import { RadarrSettingRawDto } from "../../settings/dto's/radarr-setting.dto";
import { ServarrService } from './servarr.service';

type ArrService = 'radarr' | 'sonarr';
type ArrServer = RadarrSettingRawDto;

// A server that is switched off must not hold back the links to the others.
const ANSWER_DEADLINE_MS = 5000;

@Injectable()
export class ServarrMediaLinksService {
  constructor(
    private readonly servarrService: ServarrService,
    private readonly metadataService: MetadataService,
    private readonly settings: SettingsDataService,
  ) {}

  /** The page of a movie in every Radarr, or of a show in every Sonarr, that has it. */
  async getLinks(
    service: ArrService,
    mediaServerId: string,
  ): Promise<ServarrMediaLink[]> {
    const servers =
      service === 'radarr'
        ? await this.settings.getRadarrSettings()
        : await this.settings.getSonarrSettings();
    if (!Array.isArray(servers) || servers.length === 0) {
      return [];
    }

    const links = await Promise.all(
      servers.map(async (server) => {
        const page = await this.findPage(service, mediaServerId, server);
        return page
          ? {
              serverId: server.id,
              serverName: server.serverName,
              url: buildLink(server.url, page),
            }
          : undefined;
      }),
    );
    return links.filter((link) => link !== undefined);
  }

  private async findPage(
    service: ArrService,
    mediaServerId: string,
    server: ArrServer,
  ): Promise<string | undefined> {
    const resolve = (library: ArrLibrary) =>
      this.metadataService.resolveLookupCandidatesForService(
        mediaServerId,
        service,
        {},
        library,
      );

    // The client of these settings, not of the server's id, so that the link
    // leads to the server that was asked, also when it is being edited.
    if (service === 'radarr') {
      const client = await this.servarrService.getRadarrApiClient(server);
      const candidates = await resolve(() => inTime(client.getMovies()));
      const movie = await inTime(
        findMetadataLookupMatch(candidates, {
          tmdb: (id) => client.getMovieByTmdbId(id),
        }),
      );
      return movie?.result?.titleSlug && `movie/${movie.result.titleSlug}`;
    }

    const client = await this.servarrService.getSonarrApiClient(server);
    const candidates = await resolve(() => inTime(client.getSeries()));
    const series = await inTime(
      findMetadataLookupMatch(candidates, {
        tvdb: (id) => client.getSeriesByTvdbId(id),
      }),
    );
    return series?.result?.titleSlug && `series/${series.result.titleSlug}`;
  }
}

function inTime<T>(answer: Promise<T>): Promise<T | undefined> {
  return Promise.race([
    answer,
    setTimeout(ANSWER_DEADLINE_MS, undefined, { ref: false }),
  ]);
}

/** Without the user and password a saved URL can carry: a link gets shared. */
function buildLink(serverUrl: string, page: string): string {
  const url = new URL(`${serverUrl}/${page}`);
  url.username = '';
  url.password = '';
  return url.href;
}
