import {
  ArrDiskspaceResource,
  QualityProfile,
  ServarrMediaLink,
} from '@maintainerr/contracts';
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ServarrMediaLinksService } from './servarr-media-links.service';
import { ServarrService } from './servarr.service';

@Controller('api/servarr')
export class ServarrApiController {
  constructor(
    private readonly servarrService: ServarrService,
    private readonly mediaLinks: ServarrMediaLinksService,
  ) {}

  @Get('sonarr/:id/diskspace')
  async getSonarrDiskspace(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ArrDiskspaceResource[]> {
    const client = await this.servarrService.getSonarrApiClient(id);
    return await client.getDiskspaceWithRootFolders();
  }

  @Get('radarr/:id/diskspace')
  async getRadarrDiskspace(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ArrDiskspaceResource[]> {
    const client = await this.servarrService.getRadarrApiClient(id);
    return await client.getDiskspaceWithRootFolders();
  }

  @Get('radarr/:id/profiles')
  async getRadarrProfiles(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<QualityProfile[]> {
    const client = await this.servarrService.getRadarrApiClient(id);
    return (await client.getProfiles()) ?? [];
  }

  @Get('sonarr/:id/profiles')
  async getSonarrProfiles(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<QualityProfile[]> {
    const client = await this.servarrService.getSonarrApiClient(id);
    return (await client.getProfiles()) ?? [];
  }

  @Get('sportarr/:id/profiles')
  async getSportarrProfiles(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<QualityProfile[]> {
    const client = await this.servarrService.getSportarrApiClient(id);
    return (await client.getQualityProfiles()) ?? [];
  }

  @Get('radarr/links/:mediaServerId')
  getRadarrLinks(
    @Param('mediaServerId') mediaServerId: string,
  ): Promise<ServarrMediaLink[]> {
    return this.mediaLinks.getLinks('radarr', mediaServerId);
  }

  @Get('sonarr/links/:mediaServerId')
  getSonarrLinks(
    @Param('mediaServerId') mediaServerId: string,
  ): Promise<ServarrMediaLink[]> {
    return this.mediaLinks.getLinks('sonarr', mediaServerId);
  }
}
