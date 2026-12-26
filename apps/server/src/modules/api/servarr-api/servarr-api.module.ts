import { Module } from '@nestjs/common';
import { ExternalApiModule } from '../external-api/external-api.module';
import { MediaServerModule } from '../media-server/media-server.module';
import { MetadataModule } from '../../metadata/metadata.module';
import { ServarrService } from './servarr.service';
import { ServarrApiController } from './servarr-api.controller';
import { ServarrMediaLinksService } from './servarr-media-links.service';

@Module({
  imports: [ExternalApiModule, MediaServerModule, MetadataModule],
  controllers: [ServarrApiController],
  providers: [ServarrService, ServarrMediaLinksService],
  exports: [ServarrService],
})
export class ServarrApiModule {}
