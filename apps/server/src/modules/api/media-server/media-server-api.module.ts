import { Module } from '@nestjs/common';
import { TracearrApiModule } from '../tracearr-api/tracearr-api.module';
import { MediaServerController } from './media-server.controller';
import { MediaServerModule } from './media-server.module';

/**
 * The HTTP endpoints at /api/media-server, which route to the configured media
 * server. Apart from MediaServerModule because sorting by Tracearr's totals
 * needs TracearrApiModule, which imports that module itself.
 */
@Module({
  imports: [MediaServerModule, TracearrApiModule],
  controllers: [MediaServerController],
})
export class MediaServerApiModule {}
