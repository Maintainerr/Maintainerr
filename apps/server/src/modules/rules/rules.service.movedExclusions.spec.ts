import { MediaItem } from '@maintainerr/contracts';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Mocked } from '@suites/doubles.jest';
import { TestBed } from '@suites/unit';
import { Repository } from 'typeorm';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { IMediaServerService } from '../api/media-server/media-server.interface';
import { CollectionMedia } from '../collections/entities/collection_media.entities';
import { Exclusion } from './entities/exclusion.entities';
import { RulesService } from './rules.service';

// #4255: a movie whose file changes comes back under a new media server id.
const FOLDER = '/movies/Sample Movie (2020)';

const movie = (id: string, overrides: Partial<MediaItem> = {}): MediaItem =>
  ({
    id,
    type: 'movie',
    path: `${FOLDER}/${id}.mkv`,
    providerIds: { tmdb: ['100'] },
    ...overrides,
  }) as MediaItem;

const exclusion = (overrides: Partial<Exclusion> = {}): Exclusion =>
  ({
    id: 1,
    mediaServerId: 'old',
    ruleGroupId: null,
    parent: 'old',
    type: 'movie',
    tmdbId: 100,
    path: `${FOLDER}/old.mkv`,
    ...overrides,
  }) as Exclusion;

describe('RulesService - an excluded movie under a new id', () => {
  let service: RulesService;
  let exclusionRepo: Mocked<Repository<Exclusion>>;
  let collectionMediaRepo: Mocked<Repository<CollectionMedia>>;
  let mediaServer: Mocked<IMediaServerService>;

  beforeEach(async () => {
    const { unit, unitRef } = await TestBed.solitary(RulesService).compile();
    service = unit;
    exclusionRepo = unitRef.get(getRepositoryToken(Exclusion) as string);
    collectionMediaRepo = unitRef.get(
      getRepositoryToken(CollectionMedia) as string,
    );
    mediaServer = {
      getMetadata: jest.fn(),
      getAllIdsForContextAction: jest.fn(),
      getMetadataBatch: jest.fn().mockResolvedValue([]),
      itemExists: jest.fn().mockResolvedValue(false),
    } as unknown as Mocked<IMediaServerService>;
    unitRef.get(MediaServerFactory).getService.mockResolvedValue(mediaServer);
    exclusionRepo.find.mockResolvedValue([]);
    collectionMediaRepo.exists.mockResolvedValue(false);
  });

  it('records the movie on a new exclusion', async () => {
    mediaServer.getMetadata.mockResolvedValue(movie('old'));
    mediaServer.getAllIdsForContextAction.mockResolvedValue(['old']);

    await service.setExclusion({ mediaId: 'old' });

    expect(exclusionRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({
        mediaServerId: 'old',
        tmdbId: 100,
        path: `${FOLDER}/old.mkv`,
      }),
    ]);
  });

  it.each<{
    name: string;
    row?: Partial<Exclusion>;
    listed: MediaItem[];
    oldItem?: 'gone' | 'unreadable' | 'present';
    member?: boolean;
    named?: Partial<Exclusion>;
    update?: Partial<Exclusion>;
    held?: string[];
  }>([
    {
      name: 'records the identity and type of the movie listed under its id',
      row: { tmdbId: null, path: null, type: undefined },
      listed: [movie('old')],
      update: { tmdbId: 100, path: `${FOLDER}/old.mkv`, type: 'movie' },
    },
    {
      name: 'moves it to the one movie in its folder with its TMDB id once the old one is gone',
      listed: [movie('new')],
      update: {
        mediaServerId: 'new',
        parent: 'new',
        tmdbId: 100,
        path: `${FOLDER}/new.mkv`,
      },
    },
    {
      name: 'holds every match when two movies match',
      listed: [movie('new'), movie('copy')],
      held: ['new', 'copy'],
    },
    {
      name: 'holds the match while the old item cannot be read',
      listed: [movie('new')],
      oldItem: 'unreadable',
      held: ['new'],
    },
    {
      name: 'holds the match while a collection member still has the old id',
      listed: [movie('new')],
      member: true,
      held: ['new'],
    },
    {
      name: 'holds the match when a rule group exclusion names it and this one is global',
      listed: [movie('new')],
      named: { id: 2, mediaServerId: 'new', ruleGroupId: 7 },
      held: ['new'],
    },
    {
      name: 'holds the match when an exclusion of the same rule group names it',
      row: { ruleGroupId: 7 },
      listed: [movie('new')],
      named: { id: 2, mediaServerId: 'new', ruleGroupId: 7 },
      held: ['new'],
    },
    {
      name: 'holds the match when a global exclusion names it',
      row: { ruleGroupId: 7 },
      listed: [movie('new')],
      named: { id: 2, mediaServerId: 'new', ruleGroupId: null },
      held: ['new'],
    },
    {
      name: "moves it past another rule group's exclusion of the match",
      row: { ruleGroupId: 7 },
      listed: [movie('new')],
      named: { id: 2, mediaServerId: 'new', ruleGroupId: 8 },
      update: {
        mediaServerId: 'new',
        parent: 'new',
        tmdbId: 100,
        path: `${FOLDER}/new.mkv`,
      },
    },
    {
      name: 'leaves a movie in the folder that has another TMDB id',
      listed: [movie('new', { providerIds: { tmdb: ['200'] } })],
    },
    {
      name: 'leaves the same movie in another folder',
      listed: [movie('new', { path: '/4k/Sample Movie (2020)/new.mkv' })],
    },
    {
      name: 'leaves it while the old item is still there',
      listed: [movie('new')],
      oldItem: 'present',
    },
  ])(
    '$name',
    async ({ row, listed, oldItem = 'gone', member, named, update, held }) => {
      if (oldItem === 'unreadable') {
        mediaServer.getMetadataBatch.mockRejectedValue(new Error('timeout'));
        mediaServer.itemExists.mockRejectedValue(new Error('timeout'));
      } else if (oldItem === 'present') {
        mediaServer.getMetadataBatch.mockResolvedValue([movie('old')]);
      }
      collectionMediaRepo.exists.mockResolvedValue(Boolean(member));
      exclusionRepo.find.mockResolvedValue(named ? [exclusion(named)] : []);

      const result = await service.relinkMovedExclusions(
        [exclusion(row)],
        listed,
      );

      expect(exclusionRepo.update.mock.calls).toEqual(
        update ? [[1, update]] : [],
      );
      expect([...result]).toEqual(held ?? []);
    },
  );
});
