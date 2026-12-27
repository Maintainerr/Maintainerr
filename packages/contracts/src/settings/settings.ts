import z from 'zod'
import { MediaServerType } from '../media-server/enums'
import { DownloadClientType } from './download-client'
import { MetadataProviderPreference } from './metadata'
import { serviceUrlSchema } from './serviceUrl'

/**
 * Body schema for the bulk settings endpoints (`POST` / `PATCH /api/settings`).
 *
 * Both endpoints merge the body over the stored row, so every field is
 * optional and an absent key means "leave as-is". Service URLs reuse
 * `serviceUrlSchema`, the same refinement the per-service endpoints enforce, so
 * a URL cannot be smuggled past it through the bulk route.
 *
 * `id` is deliberately absent: letting it through made TypeORM write a second
 * settings row. `telemetryEnabled` is absent too, so a read-modify-write of
 * unrelated settings can never flip a privacy choice; it has its own
 * `POST /api/settings/telemetry`. Everything else `GET /api/settings` returns
 * is accepted, so a round trip does not silently drop fields. A nullable column
 * reads back as null when it is unset, so its field accepts null too, and the
 * server leaves the stored value as it is, as for an absent key; a null
 * `media_server_type` unselects a server only once its key is gone. GET also
 * returns a `revision` of the stored settings: a body that carries it, or a
 * null in any field but the two types, is refused if they changed after it
 * was read, so an old body cannot put back what changed since. A
 * masked secret, as GET shows it, never replaces the stored one; a secret
 * of that shape is set through its service's own route.
 */
export const settingsUpdateSchema = z.object({
  revision: z.string().optional(),
  clientId: z.string().trim().nullable().optional(),
  applicationTitle: z.string().trim().optional(),
  // Not a service URL: this defaults to the bare host 'localhost'.
  applicationUrl: z.string().trim().optional(),
  apikey: z.string().trim().nullable().optional(),
  locale: z.string().trim().optional(),

  media_server_type: z.enum(MediaServerType).nullable().optional(),

  plex_name: z.string().trim().nullable().optional(),
  // A host or host:port, optionally scheme-prefixed; the server normalises it.
  plex_hostname: z.string().trim().nullable().optional(),
  plex_port: z.number().int().min(1).max(65535).nullable().optional(),
  plex_ssl: z.number().int().min(0).max(1).nullable().optional(),
  plex_auth_token: z.string().trim().nullable().optional(),
  plex_machine_id: z.string().trim().nullable().optional(),
  plex_manual_mode: z.number().int().min(0).max(1).nullable().optional(),

  jellyfin_url: serviceUrlSchema.nullable().optional(),
  jellyfin_api_key: z.string().trim().nullable().optional(),
  jellyfin_user_id: z.string().trim().nullable().optional(),
  jellyfin_server_name: z.string().trim().nullable().optional(),

  emby_url: serviceUrlSchema.nullable().optional(),
  emby_api_key: z.string().trim().nullable().optional(),
  emby_user_id: z.string().trim().nullable().optional(),
  emby_server_name: z.string().trim().nullable().optional(),

  seerr_url: serviceUrlSchema.nullable().optional(),
  seerr_api_key: z.string().trim().nullable().optional(),

  ombi_url: serviceUrlSchema.nullable().optional(),
  ombi_api_key: z.string().trim().nullable().optional(),

  tmdb_api_key: z.string().trim().nullable().optional(),
  tvdb_api_key: z.string().trim().nullable().optional(),
  metadata_provider_preference: z.enum(MetadataProviderPreference).optional(),

  tautulli_url: serviceUrlSchema.nullable().optional(),
  tautulli_api_key: z.string().trim().nullable().optional(),

  streamystats_url: serviceUrlSchema.nullable().optional(),

  tracearr_url: serviceUrlSchema.nullable().optional(),
  tracearr_api_key: z.string().trim().nullable().optional(),
  tracearr_server_id: z.string().trim().nullable().optional(),

  download_client_type: z.enum(DownloadClientType).nullable().optional(),
  download_client_url: serviceUrlSchema.nullable().optional(),
  // Not trimmed: the download client compares credentials verbatim.
  download_client_username: z.string().nullable().optional(),
  download_client_password: z.string().nullable().optional(),
  download_client_delete_data: z.boolean().nullable().optional(),
  download_client_fallback_ratio: z.number().min(0.5).optional(),

  collection_handler_job_cron: z.string().trim().optional(),
  rules_handler_job_cron: z.string().trim().optional(),
})

export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>

export const cronScheduleSchema = z.object({
  schedule: z.string(),
})

export type CronSchedule = z.infer<typeof cronScheduleSchema>

export const plexAuthTokenSchema = z.object({
  plex_auth_token: z.string().trim().min(1, 'Plex auth token is required'),
})

export type PlexAuthToken = z.infer<typeof plexAuthTokenSchema>
