import {
  BasicResponseDto,
  CronSchedule,
  cronScheduleSchema,
  DownloadClientSetting,
  DownloadClientSettingResponse,
  downloadClientSettingSchema,
  EmbyLoginRequest,
  embyLoginRequestSchema,
  EmbySetting,
  embySettingSchema,
  JellyfinSetting,
  jellyfinSettingSchema,
  MediaServerSwitchPreview,
  MediaServerType,
  MetadataProviderPreference,
  MetadataProviderSetting,
  metadataProviderSettingSchema,
  OmbiSetting,
  ombiSettingSchema,
  PlexAuthToken,
  plexAuthTokenSchema,
  RadarrSetting,
  radarrSettingSchema,
  SeerrSetting,
  seerrSettingSchema,
  SettingsUpdate,
  settingsUpdateSchema,
  SonarrSetting,
  sonarrSettingSchema,
  SportarrSetting,
  sportarrSettingSchema,
  StreamystatsSetting,
  streamystatsSettingSchema,
  TracearrConnection,
  TracearrSetting,
  TracearrSettingForm,
  tracearrConnectionSchema,
  tracearrSettingSchema,
  SwitchMediaServerRequest,
  SwitchMediaServerResponse,
  switchMediaServerSchema,
  TautulliSetting,
  tautulliSettingSchema,
  TelemetryPing,
  TelemetrySetting,
  telemetrySettingSchema,
  TelemetryStatus,
  TmdbSetting,
  TmdbSettingForm,
  tmdbSettingSchema,
  TvdbSetting,
  TvdbSettingForm,
  tvdbSettingSchema,
} from '@maintainerr/contracts';
import {
  Body,
  Controller,
  Delete,
  BadGatewayException,
  ForbiddenException,
  Get,
  Header,
  InternalServerErrorException,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';
import { DatabaseDownloadService } from './database-download.service';
import { Settings } from './entities/settings.entities';
import { MediaServerSwitchService } from './media-server-switch.service';
import { MetadataProvider } from './metadata-provider';
import { MetadataSettingsService } from './metadata-settings.service';
import { SettingsDataService } from './settings-data.service';
import { TelemetryService } from '../telemetry/telemetry.service';
import { SettingsOperationsService } from './settings-operations.service';

@ApiTags('settings')
@Controller('/api/settings')
export class SettingsController {
  constructor(
    private readonly settingsOperationsService: SettingsOperationsService,
    private readonly settingsDataService: SettingsDataService,
    private readonly metadataSettingsService: MetadataSettingsService,
    private readonly mediaServerSwitchService: MediaServerSwitchService,
    private readonly databaseDownloadService: DatabaseDownloadService,
    private readonly telemetryService: TelemetryService,
  ) {}

  @Get()
  async getSettings() {
    const settings = await this.settingsOperationsService.getPublicSettings();
    // Read as settings, the error object looks like an unconfigured install
    // and sends the UI to setup.
    if (settings && 'status' in settings) {
      throw new InternalServerErrorException('The settings could not be read');
    }
    return settings;
  }
  @Get('/radarr')
  async getRadarrSettings() {
    return this.serverList(
      await this.settingsOperationsService.getRadarrSettings(),
    );
  }
  @Get('/sonarr')
  async getSonarrSettings() {
    return this.serverList(
      await this.settingsOperationsService.getSonarrSettings(),
    );
  }

  @Get('/sportarr')
  async getSportarrSettings() {
    return this.serverList(
      await this.settingsOperationsService.getSportarrSettings(),
    );
  }

  // A list that could not be read comes back as an error object, which a
  // client would take for the list itself.
  private serverList<T>(list: T[] | BasicResponseDto): T[] {
    if (!Array.isArray(list)) {
      throw new InternalServerErrorException(
        'The server list could not be read',
      );
    }
    return list;
  }
  @Get('/version')
  getVersion() {
    return this.settingsOperationsService.appVersion();
  }

  @Get('/database/download')
  @Header('Content-Type', 'application/x-sqlite3')
  @Header('X-Content-Type-Options', 'nosniff')
  async downloadDatabase(
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { fileStream, fileName, fileSize } =
      await this.databaseDownloadService.getDatabaseDownload();

    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', fileSize.toString());
    res.setHeader('Cache-Control', 'no-store');

    return new StreamableFile(fileStream);
  }

  @Get('/api/generate')
  generateApiKey() {
    return this.settingsOperationsService.generateApiKey();
  }

  @Delete('/plex/auth')
  deletePlexApiAuth() {
    return this.settingsOperationsService.deletePlexApiAuth();
  }
  // The body as sent, before the schema tidies it, tells a value echoed from
  // GET apart from a correction to it.
  @Post()
  updateSettings(
    @Body(new ZodValidationPipe(settingsUpdateSchema))
    payload: SettingsUpdate,
    @Body() sent: Record<string, unknown>,
  ) {
    return this.settingsOperationsService.updateSettings(payload, sent);
  }
  @Patch()
  patchSettings(
    @Body(new ZodValidationPipe(settingsUpdateSchema))
    payload: SettingsUpdate,
    @Body() sent: Record<string, unknown>,
  ) {
    return this.settingsOperationsService.patchSettings(payload, sent);
  }
  @Post('/plex/token')
  updateAuthToken(
    @Body(new ZodValidationPipe(plexAuthTokenSchema))
    payload: PlexAuthToken,
  ) {
    return this.settingsOperationsService.savePlexApiAuthToken(
      payload.plex_auth_token,
    );
  }
  @Get('/test/setup')
  testSetup() {
    return this.settingsOperationsService.testSetup();
  }
  @Post('/test/radarr')
  testRadarr(
    @Body(new ZodValidationPipe(radarrSettingSchema))
    payload: RadarrSetting,
  ) {
    return this.settingsOperationsService.testRadarr(payload);
  }

  @Post('/radarr')
  async addRadarrSetting(
    @Body(new ZodValidationPipe(radarrSettingSchema))
    payload: RadarrSetting,
  ) {
    return await this.settingsOperationsService.addRadarrSetting(payload);
  }

  @Put('/radarr/:id')
  async updateRadarrSetting(
    @Param('id', new ParseIntPipe()) id: number,
    @Body(new ZodValidationPipe(radarrSettingSchema))
    payload: RadarrSetting,
  ) {
    return await this.settingsOperationsService.updateRadarrSetting({
      id,
      ...payload,
    });
  }

  @Delete('/radarr/:id')
  async deleteRadarrSetting(@Param('id', new ParseIntPipe()) id: number) {
    return await this.settingsOperationsService.deleteRadarrSetting(id);
  }

  @Post('/test/sonarr')
  testSonarr(
    @Body(new ZodValidationPipe(sonarrSettingSchema))
    payload: SonarrSetting,
  ) {
    return this.settingsOperationsService.testSonarr(payload);
  }

  @Post('/sonarr')
  async addSonarrSetting(
    @Body(new ZodValidationPipe(sonarrSettingSchema))
    payload: SonarrSetting,
  ) {
    return await this.settingsOperationsService.addSonarrSetting(payload);
  }

  @Put('/sonarr/:id')
  async updateSonarrSetting(
    @Param('id', new ParseIntPipe()) id: number,
    @Body(new ZodValidationPipe(sonarrSettingSchema))
    payload: SonarrSetting,
  ) {
    return await this.settingsOperationsService.updateSonarrSetting({
      id,
      ...payload,
    });
  }

  @Post('/test/sportarr')
  testSportarr(
    @Body(new ZodValidationPipe(sportarrSettingSchema))
    payload: SportarrSetting,
  ) {
    return this.settingsOperationsService.testSportarr(payload);
  }

  @Post('/sportarr')
  async addSportarrSetting(
    @Body(new ZodValidationPipe(sportarrSettingSchema))
    payload: SportarrSetting,
  ) {
    return await this.settingsOperationsService.addSportarrSetting(payload);
  }

  @Put('/sportarr/:id')
  async updateSportarrSetting(
    @Param('id', new ParseIntPipe()) id: number,
    @Body(new ZodValidationPipe(sportarrSettingSchema))
    payload: SportarrSetting,
  ) {
    return await this.settingsOperationsService.updateSportarrSetting({
      id,
      ...payload,
    });
  }

  @Get('/tautulli')
  async getTautulliSetting(): Promise<TautulliSetting | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      api_key: settings.tautulli_api_key,
      url: settings.tautulli_url,
    };
  }

  @Post('/tautulli')
  async updateTautlliSetting(
    @Body(new ZodValidationPipe(tautulliSettingSchema))
    payload: TautulliSetting,
  ) {
    return await this.settingsOperationsService.updateTautulliSetting(payload);
  }

  @Delete('/tautulli')
  async removeTautlliSetting() {
    return await this.settingsOperationsService.removeTautulliSetting();
  }

  @Post('/test/tautulli')
  testTautulli(
    @Body(new ZodValidationPipe(tautulliSettingSchema))
    payload: TautulliSetting,
  ): Promise<BasicResponseDto> {
    return this.settingsOperationsService.testTautulli(payload);
  }

  @Get('/streamystats')
  async getStreamystatsSetting(): Promise<
    StreamystatsSetting | BasicResponseDto
  > {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    this.assertJellyfinActive();

    return {
      url: settings.streamystats_url,
    };
  }

  @Post('/streamystats')
  async updateStreamystatsSetting(
    @Body(new ZodValidationPipe(streamystatsSettingSchema))
    payload: StreamystatsSetting,
  ) {
    this.assertJellyfinActive();
    return await this.settingsOperationsService.updateStreamystatsSetting(
      payload,
    );
  }

  @Delete('/streamystats')
  async removeStreamystatsSetting() {
    this.assertJellyfinActive();
    return await this.settingsOperationsService.removeStreamystatsSetting();
  }

  @Post('/test/streamystats')
  testStreamystats(
    @Body(new ZodValidationPipe(streamystatsSettingSchema))
    payload: StreamystatsSetting,
  ): Promise<BasicResponseDto> {
    this.assertJellyfinActive();
    return this.settingsOperationsService.testStreamystats(payload);
  }

  @Get('/tracearr')
  async getTracearrSetting(): Promise<TracearrSettingForm | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      url: settings.tracearr_url,
      api_key: settings.tracearr_api_key,
      server_id: settings.tracearr_server_id,
    };
  }

  @Post('/tracearr')
  async updateTracearrSetting(
    @Body(new ZodValidationPipe(tracearrSettingSchema))
    payload: TracearrSetting,
  ) {
    return await this.settingsOperationsService.updateTracearrSetting(payload);
  }

  @Delete('/tracearr')
  async removeTracearrSetting() {
    return await this.settingsOperationsService.removeTracearrSetting();
  }

  @Post('/tracearr/servers')
  async getTracearrServers(
    @Body(new ZodValidationPipe(tracearrConnectionSchema))
    payload: TracearrConnection,
  ) {
    const servers =
      await this.settingsOperationsService.getTracearrServers(payload);

    if (!servers) {
      throw new BadGatewayException(
        'Could not load Tracearr servers. Verify URL and API key.',
      );
    }

    return servers;
  }

  @Post('/test/tracearr')
  testTracearr(
    @Body(new ZodValidationPipe(tracearrSettingSchema))
    payload: TracearrSetting,
  ): Promise<BasicResponseDto> {
    return this.settingsOperationsService.testTracearr(payload);
  }

  @Get('/download-client')
  async getDownloadClientSetting(): Promise<
    DownloadClientSettingResponse | BasicResponseDto
  > {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      download_client_type: settings.download_client_type,
      download_client_url: settings.download_client_url ?? '',
      download_client_username: settings.download_client_username ?? '',
      download_client_password: settings.download_client_password ?? '',
      download_client_delete_data: settings.download_client_delete_data ?? true,
      download_client_fallback_ratio:
        settings.download_client_fallback_ratio ?? 0.5,
    };
  }

  @Post('/download-client')
  async updateDownloadClientSetting(
    @Body(new ZodValidationPipe(downloadClientSettingSchema))
    payload: DownloadClientSetting,
  ) {
    return await this.settingsOperationsService.updateDownloadClientSetting(
      payload,
    );
  }

  @Delete('/download-client')
  async removeDownloadClientSetting() {
    return await this.settingsOperationsService.removeDownloadClientSetting();
  }

  @Post('/test/download-client')
  testDownloadClient(
    @Body(new ZodValidationPipe(downloadClientSettingSchema))
    payload: DownloadClientSetting,
  ): Promise<BasicResponseDto> {
    return this.settingsOperationsService.testDownloadClient(payload);
  }

  private assertJellyfinActive(): void {
    if (
      this.settingsDataService.media_server_type !== MediaServerType.JELLYFIN
    ) {
      throw new ForbiddenException(
        'Streamystats is only available when Jellyfin is the active media server.',
      );
    }
  }

  @Get('/tmdb')
  async getTmdbSetting(): Promise<TmdbSettingForm | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      api_key: settings.tmdb_api_key ?? '',
    };
  }

  @Post('/tmdb')
  async updateTmdbSetting(
    @Body(new ZodValidationPipe(tmdbSettingSchema))
    payload: TmdbSetting,
  ) {
    return await this.metadataSettingsService.updateTmdbSetting(payload);
  }

  @Delete('/tmdb')
  async removeTmdbSetting() {
    return await this.metadataSettingsService.removeTmdbSetting();
  }

  @Post('/test/tmdb')
  testTmdb(
    @Body(new ZodValidationPipe(tmdbSettingSchema))
    payload: TmdbSetting,
  ): Promise<BasicResponseDto> {
    return this.metadataSettingsService.testTmdb(payload);
  }

  @Get('/tvdb')
  async getTvdbSetting(): Promise<TvdbSettingForm | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      api_key: settings.tvdb_api_key ?? '',
    };
  }

  @Post('/tvdb')
  async updateTvdbSetting(
    @Body(new ZodValidationPipe(tvdbSettingSchema))
    payload: TvdbSetting,
  ) {
    return await this.metadataSettingsService.updateTvdbSetting(payload);
  }

  @Delete('/tvdb')
  async removeTvdbSetting() {
    return await this.metadataSettingsService.removeTvdbSetting();
  }

  @Post('/test/tvdb')
  testTvdb(
    @Body(new ZodValidationPipe(tvdbSettingSchema))
    payload: TvdbSetting,
  ): Promise<BasicResponseDto> {
    return this.metadataSettingsService.testTvdb(payload);
  }

  @Get('/metadata-provider')
  async getMetadataProviderPreference(): Promise<{
    preference: MetadataProviderPreference;
  }> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return { preference: MetadataProviderPreference.TMDB_PRIMARY };
    }

    return {
      preference:
        settings.metadata_provider_preference ??
        MetadataProviderPreference.TMDB_PRIMARY,
    };
  }

  @Post('/metadata-provider')
  async updateMetadataProviderPreference(
    @Body(new ZodValidationPipe(metadataProviderSettingSchema))
    payload: MetadataProviderSetting,
  ): Promise<BasicResponseDto> {
    return this.metadataSettingsService.updateMetadataProviderPreference(
      payload.preference,
    );
  }

  /**
   * The full ping, sample block included, so the user reviews everything that
   * could ever be sent rather than whatever this week happens to carry.
   */
  @Get('/telemetry/preview')
  async previewTelemetry(): Promise<TelemetryPing> {
    return this.telemetryService.buildPayload(true);
  }

  @Get('/telemetry/status')
  telemetryStatus(): TelemetryStatus {
    return this.telemetryService.status();
  }

  // There is deliberately no send-now endpoint: every real POST increments the
  // exact census, so a test button would let an instance inflate the count.
  // The preview above is the verification mechanism.
  @Post('/telemetry')
  async updateTelemetrySetting(
    @Body(new ZodValidationPipe(telemetrySettingSchema))
    payload: TelemetrySetting,
  ): Promise<BasicResponseDto> {
    // Refused rather than stored: TELEMETRY=off already decides the outcome, so
    // accepting a value here would confirm a save that changes nothing.
    if (this.telemetryService.forcedOff()) {
      return {
        status: 'NOK',
        code: 0,
        message: 'TELEMETRY=off is set in the environment',
      };
    }

    return this.settingsOperationsService.updateTelemetrySetting(
      payload.enabled,
    );
  }

  @Post('/metadata/refresh/:provider')
  async refreshMetadataCache(
    @Param('provider', new ParseEnumPipe(MetadataProvider))
    provider: MetadataProvider,
  ): Promise<BasicResponseDto> {
    return this.metadataSettingsService.refreshMetadataCache(provider);
  }

  // Unified Seerr settings endpoints (legacy aliases kept for backward compatibility)
  @Get(['/seerr', '/overseerr', '/jellyseerr'])
  async getSeerrSetting(): Promise<SeerrSetting | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      api_key: settings.seerr_api_key,
      url: settings.seerr_url,
    };
  }

  @Post(['/seerr', '/overseerr', '/jellyseerr'])
  async updateSeerrSetting(
    @Body(new ZodValidationPipe(seerrSettingSchema))
    payload: SeerrSetting,
  ) {
    return await this.settingsOperationsService.updateSeerrSetting(payload);
  }

  @Delete(['/seerr', '/overseerr', '/jellyseerr'])
  async removeSeerrSetting() {
    return await this.settingsOperationsService.removeSeerrSetting();
  }

  @Post(['/test/seerr', '/test/overseerr', '/test/jellyseerr'])
  testSeerr(
    @Body(new ZodValidationPipe(seerrSettingSchema))
    payload: SeerrSetting,
  ): Promise<BasicResponseDto> {
    return this.settingsOperationsService.testSeerr(payload);
  }

  @Get('/ombi')
  async getOmbiSetting(): Promise<OmbiSetting | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      api_key: settings.ombi_api_key,
      url: settings.ombi_url,
    };
  }

  @Post('/ombi')
  async updateOmbiSetting(
    @Body(new ZodValidationPipe(ombiSettingSchema))
    payload: OmbiSetting,
  ) {
    return await this.settingsOperationsService.updateOmbiSetting(payload);
  }

  @Delete('/ombi')
  async removeOmbiSetting() {
    return await this.settingsOperationsService.removeOmbiSetting();
  }

  @Post('/test/ombi')
  testOmbi(
    @Body(new ZodValidationPipe(ombiSettingSchema))
    payload: OmbiSetting,
  ): Promise<BasicResponseDto> {
    return this.settingsOperationsService.testOmbi(payload);
  }

  @Get('/jellyfin')
  async getJellyfinSetting(): Promise<JellyfinSetting | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      jellyfin_url: settings.jellyfin_url,
      jellyfin_api_key: settings.jellyfin_api_key,
      jellyfin_user_id: settings.jellyfin_user_id,
    };
  }

  @Post('/jellyfin/test')
  testJellyfin(
    @Body(new ZodValidationPipe(jellyfinSettingSchema))
    payload: JellyfinSetting,
  ): Promise<BasicResponseDto> {
    return this.settingsOperationsService.testJellyfin(payload);
  }

  @Post('/jellyfin')
  async saveJellyfinSettings(
    @Body(new ZodValidationPipe(jellyfinSettingSchema))
    payload: JellyfinSetting,
  ): Promise<BasicResponseDto> {
    return await this.settingsOperationsService.saveJellyfinSettings(payload);
  }

  @Delete('/jellyfin')
  async removeJellyfinSettings(): Promise<BasicResponseDto> {
    return await this.settingsOperationsService.removeJellyfinSettings();
  }

  // --------------------------------------------------------------------------
  // Emby
  // --------------------------------------------------------------------------

  @Get('/emby')
  async getEmbySetting(): Promise<EmbySetting | BasicResponseDto> {
    const settings = await this.settingsOperationsService.getSettings();

    if (!(settings instanceof Settings)) {
      return settings;
    }

    return {
      emby_url: settings.emby_url,
      emby_api_key: settings.emby_api_key,
      emby_user_id: settings.emby_user_id,
    };
  }

  @Post('/emby/test')
  testEmby(
    @Body(new ZodValidationPipe(embySettingSchema))
    payload: EmbySetting,
  ): Promise<BasicResponseDto> {
    return this.settingsOperationsService.testEmby(payload);
  }

  @Post('/emby')
  async saveEmbySettings(
    @Body(new ZodValidationPipe(embySettingSchema))
    payload: EmbySetting,
  ): Promise<BasicResponseDto> {
    return await this.settingsOperationsService.saveEmbySettings(payload);
  }

  @Delete('/emby')
  async removeEmbySettings(): Promise<BasicResponseDto> {
    return await this.settingsOperationsService.removeEmbySettings();
  }

  /**
   * Authenticate against an Emby server with username/password (Plex-style
   * login UX). Returns library/user lists for confirmation before save.
   */
  @Post('/emby/login')
  async loginEmby(
    @Body(new ZodValidationPipe(embyLoginRequestSchema))
    payload: EmbyLoginRequest,
  ) {
    return this.settingsOperationsService.loginEmby(
      payload.emby_url,
      payload.username,
      payload.password,
    );
  }

  @Delete('/sonarr/:id')
  async deleteSonarrSetting(@Param('id', new ParseIntPipe()) id: number) {
    return await this.settingsOperationsService.deleteSonarrSetting(id);
  }

  @Delete('/sportarr/:id')
  async deleteSportarrSetting(@Param('id', new ParseIntPipe()) id: number) {
    return await this.settingsOperationsService.deleteSportarrSetting(id);
  }

  @Get('/test/plex')
  @ApiOperation({ summary: 'Test Plex server connectivity' })
  @ApiResponse({ status: 200, description: 'Plex connectivity test result' })
  testPlex() {
    return this.settingsOperationsService.testPlex();
  }

  @Get('/test/plex/auth')
  @ApiOperation({ summary: 'Validate stored Plex authentication token' })
  @ApiResponse({
    status: 200,
    description: 'Plex auth token validation result',
  })
  testPlexAuth() {
    return this.settingsOperationsService.testPlexAuthToken();
  }

  @Get('/plex/devices/servers')
  async getPlexServers() {
    return await this.settingsOperationsService.getPlexServers();
  }

  @Post('/cron/validate')
  validateSingleCron(
    @Body(new ZodValidationPipe(cronScheduleSchema)) payload: CronSchedule,
  ) {
    return this.settingsOperationsService.cronIsValid(payload.schedule)
      ? { status: 'OK', code: 1, message: 'Success' }
      : { status: 'NOK', code: 0, message: 'Failure' };
  }

  /**
   * Preview what data will be cleared when switching media servers
   */
  @Get('/media-server/switch/preview/:targetServerType')
  async previewMediaServerSwitch(
    @Param('targetServerType', new ParseEnumPipe(MediaServerType))
    targetServerType: MediaServerType,
  ): Promise<MediaServerSwitchPreview> {
    return this.mediaServerSwitchService.previewSwitch(targetServerType);
  }

  /**
   * Switch media server type and clear media server-specific data
   * Keeps: general settings, *arr settings, notification settings
   * Clears: collections, collection media, exclusions, collection logs
   */
  @Post('/media-server/switch')
  async switchMediaServer(
    @Body(new ZodValidationPipe(switchMediaServerSchema))
    payload: SwitchMediaServerRequest,
  ): Promise<SwitchMediaServerResponse> {
    return this.mediaServerSwitchService.executeSwitch(payload);
  }
}
