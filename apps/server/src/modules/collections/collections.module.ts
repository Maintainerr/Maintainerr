import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActionsModule } from '../actions/actions.module';
import { MediaServerModule } from '../api/media-server/media-server.module';
import { OmbiApiModule } from '../api/ombi-api/ombi-api.module';
import { SeerrApiModule } from '../api/seerr-api/seerr-api.module';
import { PlexApiModule } from '../api/plex-api/plex-api.module';
import { ServarrApiModule } from '../api/servarr-api/servarr-api.module';
import { TautulliApiModule } from '../api/tautulli-api/tautulli-api.module';
import { TracearrApiModule } from '../api/tracearr-api/tracearr-api.module';
import { CollectionLog } from '../collections/entities/collection_log.entities';
import { CollectionLogCleanerService } from '../collections/tasks/collection-log-cleaner.service';
import { MetadataModule } from '../metadata/metadata.module';
import { OverlaysModule } from '../overlays/overlays.module';
import { Exclusion } from '../rules/entities/exclusion.entities';
import { RuleGroup } from '../rules/entities/rule-group.entities';
import { SettingsModule } from '../settings/settings.module';
import { TasksModule } from '../tasks/tasks.module';
import { CollectionHandler } from './collection-handler';
import { CollectionPosterService } from './collection-poster.service';
import { CollectionWorkerService } from './collection-worker.service';
import { CollectionsController } from './collections.controller';
import { CollectionsService } from './collections.service';
import { Collection } from './entities/collection.entities';
import { CollectionMedia } from './entities/collection_media.entities';
import { CollectionMediaRuleRemoval } from './entities/collection_media_rule_removal.entities';
import { RecentlyHandledMediaService } from './recently-handled-media.service';

@Module({
  imports: [
    PlexApiModule,
    MediaServerModule,
    SettingsModule,
    TypeOrmModule.forFeature([
      Collection,
      CollectionMedia,
      CollectionMediaRuleRemoval,
      CollectionLog,
      RuleGroup,
      Exclusion,
    ]),
    SeerrApiModule,
    OmbiApiModule,
    TautulliApiModule,
    TracearrApiModule,
    MetadataModule,
    ServarrApiModule,
    TasksModule,
    ActionsModule,
    OverlaysModule,
  ],
  providers: [
    CollectionsService,
    CollectionWorkerService,
    CollectionLogCleanerService,
    CollectionHandler,
    CollectionPosterService,
    RecentlyHandledMediaService,
  ],
  controllers: [CollectionsController],
  exports: [
    CollectionsService,
    CollectionPosterService,
    RecentlyHandledMediaService,
  ],
})
export class CollectionsModule {}
