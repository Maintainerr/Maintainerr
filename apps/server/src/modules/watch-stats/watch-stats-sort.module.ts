import { Module } from '@nestjs/common';
import { MediaServerModule } from '../api/media-server/media-server.module';
import { TracearrApiModule } from '../api/tracearr-api/tracearr-api.module';
import { CollectionsModule } from '../collections/collections.module';
import { WatchStatsSortController } from './watch-stats-sort.controller';
import { WatchStatsSortService } from './watch-stats-sort.service';

@Module({
  imports: [MediaServerModule, CollectionsModule, TracearrApiModule],
  controllers: [WatchStatsSortController],
  providers: [WatchStatsSortService],
})
export class WatchStatsSortModule {}
