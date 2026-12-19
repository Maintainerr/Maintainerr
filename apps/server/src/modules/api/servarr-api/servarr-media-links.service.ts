import {
  MediaItem,
  ServarrMediaLink,
  stripTrailingSlashes,
} from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { chunk } from 'lodash';
import { MaintainerrLogger } from '../../logging/logs.service';
import { findMetadataLookupMatch } from '../../metadata/metadata-lookup.util';
import { MetadataService } from '../../metadata/metadata.service';
import { RadarrSettings } from '../../settings/entities/radarr_settings.entities';
import { SonarrSettings } from '../../settings/entities/sonarr_settings.entities';
import { SettingsDataService } from '../../settings/settings-data.service';
import { MediaServerFactory } from '../media-server/media-server.factory';
import { ServarrService } from './servarr.service';

const INSTANCE_LOOKUP_CONCURRENCY = 4;

@Injectable()
export class ServarrMediaLinksService {
  constructor(
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly metadataService: MetadataService,
    private readonly settings: SettingsDataService,
    private readonly servarr: ServarrService,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(ServarrMediaLinksService.name);
  }

  async getLinks(mediaServerId: string): Promise<ServarrMediaLink[]> {
    try {
      const mediaServer = await this.mediaServerFactory.getService();
      let item = await mediaServer.getMetadata(mediaServerId);

      if (item?.type === 'season' || item?.type === 'episode') {
        const showId =
          item.type === 'season' ? item.parentId : item.grandparentId;
        item = showId ? await mediaServer.getMetadata(showId) : undefined;
        if (item?.type !== 'show') {
          return [];
        }
      }

      if (item?.type !== 'movie' && item?.type !== 'show') {
        return [];
      }

      const service = item.type === 'movie' ? 'radarr' : 'sonarr';
      const instances =
        service === 'radarr'
          ? await this.settings.getRadarrSettings()
          : await this.settings.getSonarrSettings();

      if (!Array.isArray(instances)) {
        return [];
      }

      const links: ServarrMediaLink[] = [];
      for (const batch of chunk(instances, INSTANCE_LOOKUP_CONCURRENCY)) {
        const results = await Promise.all(
          batch.map((instance) =>
            this.getInstanceLink(item, service, instance),
          ),
        );
        links.push(...results.filter((link) => link !== undefined));
      }
      return links;
    } catch (error) {
      this.logger.debug(error);
      return [];
    }
  }

  private async getInstanceLink(
    item: MediaItem,
    service: ServarrMediaLink['service'],
    instance: RadarrSettings | SonarrSettings,
  ): Promise<ServarrMediaLink | undefined> {
    try {
      const baseUrl = new URL(instance.url);
      if (
        (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:') ||
        baseUrl.username ||
        baseUrl.password
      ) {
        return undefined;
      }
      baseUrl.search = '';
      baseUrl.hash = '';

      let route: string | undefined;
      if (service === 'radarr') {
        const client = await this.servarr.getRadarrApiClient(instance.id);
        const candidates =
          await this.metadataService.resolveLookupCandidatesFromMediaItemForService(
            item,
            service,
            {},
            () => client.getMovies(),
          );
        const match = await findMetadataLookupMatch(candidates, {
          tmdb: (id) => client.getMovieByTmdbId(id),
        });
        const movie = match?.result;
        if (
          movie?.id &&
          Number.isSafeInteger(movie.tmdbId) &&
          movie.tmdbId > 0
        ) {
          route = `movie/${movie.tmdbId}`;
        }
      } else {
        const client = await this.servarr.getSonarrApiClient(instance.id);
        const candidates =
          await this.metadataService.resolveLookupCandidatesFromMediaItemForService(
            item,
            service,
            {},
            () => client.getSeries(),
          );
        const match = await findMetadataLookupMatch(candidates, {
          tvdb: (id) => client.getSeriesByTvdbId(id),
        });
        const series = match?.result;
        if (
          series?.id &&
          series.titleSlug &&
          series.titleSlug !== '.' &&
          series.titleSlug !== '..'
        ) {
          // The slug-only route works on older Sonarr versions too. Its UI
          // redirects to the canonical slug/id route when one is required.
          route = `series/${encodeURIComponent(series.titleSlug)}`;
        }
      }

      return route
        ? {
            service,
            serverId: instance.id,
            serverName: instance.serverName,
            url: `${stripTrailingSlashes(baseUrl.href)}/${route}`,
          }
        : undefined;
    } catch (error) {
      this.logger.debug(error);
      return undefined;
    }
  }
}
