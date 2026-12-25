import {
  MediaItemType,
  MediaSortOrder,
  mediaSortOrders,
  WatchStatsSortField,
  watchStatsSortFields,
} from '@maintainerr/contracts';
import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { z } from 'zod';
import { MediaServerSetupGuard } from '../api/media-server/guards';
import { WatchStatsSortService } from './watch-stats-sort.service';

const sortSchema = z.enum(watchStatsSortFields);
const sortOrderSchema = z.enum(mediaSortOrders).default('desc');

/**
 * A library's content, with the same paging as
 * /media-server/library/:id/content, ranked by Tracearr's totals instead.
 */
@Controller('api/watch-stats')
@UseGuards(MediaServerSetupGuard)
export class WatchStatsSortController {
  constructor(private readonly watchStatsSort: WatchStatsSortService) {}

  @Get('library/:id/content')
  getLibraryContent(
    @Param('id') id: string,
    @Query('sort', new ZodValidationPipe(sortSchema)) sort: WatchStatsSortField,
    @Query('sortOrder', new ZodValidationPipe(sortOrderSchema))
    sortOrder: MediaSortOrder,
    @Query('page', new ParseIntPipe({ optional: true })) page?: number,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
    @Query('type') type?: MediaItemType,
  ) {
    return this.watchStatsSort.getLibraryPage(
      id,
      type,
      this.toQuery(page ?? 1, limit ?? 50, sort, sortOrder),
    );
  }

  private toQuery(
    page: number,
    limit: number,
    sort: WatchStatsSortField,
    sortOrder: MediaSortOrder,
  ) {
    return { sort, sortOrder, offset: (Math.max(page, 1) - 1) * limit, limit };
  }
}
