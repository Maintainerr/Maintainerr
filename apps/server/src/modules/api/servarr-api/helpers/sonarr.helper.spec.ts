import type { AxiosInstance } from 'axios';
import {
  createMediaItem,
  createSonarrEpisode,
  createSonarrEpisodeFile,
  createSonarrSeries,
} from '../../../../../test/utils/data';
import { MaintainerrLogger } from '../../../logging/logs.service';
import { findEpisodeForMediaItem, SonarrApi } from './sonarr.helper';

describe('SonarrApi', () => {
  let sonarrApi: SonarrApi;
  let logger: jest.Mocked<MaintainerrLogger>;

  beforeEach(() => {
    logger = {
      setContext: jest.fn(),
      log: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    } as unknown as jest.Mocked<MaintainerrLogger>;

    sonarrApi = new SonarrApi(
      { url: 'http://localhost:8989', apiKey: 'test' },
      logger,
    );
  });

  it.each(['all', 3] as const)(
    'does not mutate seasons when the fresh episode read fails (%s)',
    async (scope) => {
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue(undefined);
      jest.spyOn((sonarrApi as any).axios, 'get').mockResolvedValue({
        data: createSonarrSeries({
          seasons: [{ seasonNumber: 3, monitored: true }],
        }),
      });
      const runPutSpy = jest.spyOn(sonarrApi as any, 'runPut');
      const runDeleteSpy = jest.spyOn(sonarrApi as any, 'runDelete');

      await expect(
        sonarrApi.unmonitorSeasons(1, scope),
      ).resolves.toBeUndefined();

      expect(runPutSpy).not.toHaveBeenCalled();
      expect(runDeleteSpy).not.toHaveBeenCalled();
    },
  );

  it('should match episodes by air date when episode numbers are empty', async () => {
    const matchingEpisode = createSonarrEpisode({
      id: 101,
      seasonNumber: 2026,
      episodeNumber: 5,
      airDate: '2026-01-05',
      episodeFileId: 501,
    });
    const otherEpisode = createSonarrEpisode({
      id: 102,
      seasonNumber: 2026,
      episodeNumber: 6,
      airDate: '2026-01-06',
      episodeFileId: 502,
    });

    jest
      .spyOn(sonarrApi, 'getEpisodes')
      .mockResolvedValue([matchingEpisode, otherEpisode]);
    const runPutSpy = jest
      .spyOn(sonarrApi as any, 'runPut')
      .mockResolvedValue(true);
    const runDeleteSpy = jest
      .spyOn(sonarrApi as any, 'runDelete')
      .mockResolvedValue(true);

    await sonarrApi.UnmonitorDeleteEpisodes(
      1,
      2026,
      [],
      true,
      new Date('2026-01-05T00:00:00.000Z'),
    );

    expect(runPutSpy).toHaveBeenCalledTimes(1);
    expect(runPutSpy).toHaveBeenCalledWith(
      `episode/${matchingEpisode.id}`,
      JSON.stringify({ ...matchingEpisode, monitored: false }),
    );
    expect(runDeleteSpy).toHaveBeenCalledTimes(1);
    expect(runDeleteSpy).toHaveBeenCalledWith(
      `episodefile/${matchingEpisode.episodeFileId}`,
    );
    expect(logger.log).toHaveBeenCalledWith(
      'Deleting 1 episode(s) from show with ID 1 from Sonarr.',
    );
  });

  it('should return no matches when explicit episode numbers are all undefined', async () => {
    jest
      .spyOn(sonarrApi as any, 'get')
      .mockResolvedValue([
        createSonarrEpisode({ episodeNumber: 1 }),
        createSonarrEpisode({ episodeNumber: 2 }),
      ]);

    await expect(
      sonarrApi.getEpisodes(1, 1, [undefined as unknown as number]),
    ).resolves.toEqual([]);
  });

  it('should include season 0 when fetching specials', async () => {
    const getSpy = jest.spyOn(sonarrApi as any, 'get').mockResolvedValue([]);

    await expect(sonarrApi.getEpisodes(1, 0)).resolves.toEqual([]);

    expect(getSpy).toHaveBeenCalledWith('/episode?seriesId=1&seasonNumber=0');
  });

  it('should rethrow when episode lookup fails', async () => {
    jest.spyOn(sonarrApi as any, 'get').mockRejectedValue(new Error('boom'));

    await expect(sonarrApi.getEpisodes(1, 1, [1])).rejects.toThrow('boom');
  });

  it('should unmonitor each existing episode from the one episode read, then delete its file', async () => {
    const episode = createSonarrEpisode({
      id: 99,
      seasonNumber: 3,
      episodeNumber: 7,
      episodeFileId: 700,
    });
    const series = createSonarrSeries({
      id: 1,
      seasons: [{ seasonNumber: 3, monitored: true }],
    });

    const getEpisodesSpy = jest
      .spyOn(sonarrApi, 'getEpisodes')
      .mockResolvedValue([episode]);
    const runPutSpy = jest
      .spyOn(sonarrApi as any, 'runPut')
      .mockResolvedValue(true);
    const runDeleteSpy = jest
      .spyOn(sonarrApi as any, 'runDelete')
      .mockResolvedValue(true);
    jest.spyOn((sonarrApi as any).axios, 'get').mockResolvedValue({
      data: series,
    });

    await expect(sonarrApi.unmonitorSeasons(1, 'existing')).resolves.toEqual(
      expect.objectContaining({ id: 1 }),
    );

    expect(getEpisodesSpy).toHaveBeenCalledTimes(1);
    expect(runPutSpy).toHaveBeenCalledWith(
      'episode/99',
      JSON.stringify({ ...episode, monitored: false }),
    );
    expect(runDeleteSpy).toHaveBeenCalledWith('episodefile/700');
  });

  it.each([
    ['all', false, 2],
    ['all', false, 4],
    ['existing', false, 2],
    [3, false, 2],
    [0, false, 2],
    [3, true, 4],
  ] as const)(
    'deletes each shared file once within scope %s (existing: %s, episodes: %s)',
    async (scope, forceExisting, episodeCount) => {
      const seasonNumber = typeof scope === 'number' ? scope : 3;
      const series = createSonarrSeries({
        id: 1,
        monitored: true,
        seasons: [
          { seasonNumber, monitored: true },
          { seasonNumber: 4, monitored: true },
        ],
      });
      const episodes = Array.from({ length: episodeCount }, (_, index) =>
        createSonarrEpisode({
          id: index + 1,
          seasonNumber,
          episodeNumber: index + 1,
          monitored: true,
          episodeFileId: 700,
        }),
      );
      episodes.push(
        createSonarrEpisode({
          id: 10,
          seasonNumber: 4,
          episodeFileId: 800,
        }),
        createSonarrEpisode({
          id: 11,
          seasonNumber,
          episodeFileId: 0,
        }),
      );
      jest.spyOn(sonarrApi, 'getEpisodes').mockResolvedValue(episodes);
      const client = sonarrApi as unknown as { axios: AxiosInstance };
      jest.spyOn(client.axios, 'get').mockResolvedValue({ data: series });
      jest.spyOn(sonarrApi, 'put').mockResolvedValue({});
      const files = new Set(['/episodefile/700', '/episodefile/800']);
      // Once Sonarr removes a file, another DELETE of its id fails.
      const deletes = jest
        .spyOn(sonarrApi, 'delete')
        .mockImplementation(async (path) =>
          files.delete(path) ? {} : undefined,
        );

      await expect(
        sonarrApi.unmonitorSeasons(1, scope, true, forceExisting),
      ).resolves.toEqual(expect.objectContaining({ id: 1 }));

      const expected =
        typeof scope === 'number'
          ? ['/episodefile/700']
          : ['/episodefile/700', '/episodefile/800'];
      expect(deletes.mock.calls.map(([path]) => path)).toEqual(expected);
      expect([...files]).toEqual(
        typeof scope === 'number' ? ['/episodefile/800'] : [],
      );
    },
  );

  it('reports a real shared-file delete failure without retrying its duplicate references', async () => {
    const series = createSonarrSeries({
      id: 1,
      seasons: [{ seasonNumber: 3, monitored: true }],
    });
    jest
      .spyOn(sonarrApi, 'getEpisodes')
      .mockResolvedValue([
        createSonarrEpisode({ id: 1, seasonNumber: 3, episodeFileId: 700 }),
        createSonarrEpisode({ id: 2, seasonNumber: 3, episodeFileId: 700 }),
        createSonarrEpisode({ id: 3, seasonNumber: 3, episodeFileId: 800 }),
      ]);
    const client = sonarrApi as unknown as { axios: AxiosInstance };
    jest.spyOn(client.axios, 'get').mockResolvedValue({ data: series });
    jest.spyOn(sonarrApi, 'put').mockResolvedValue({});
    const deletes = jest
      .spyOn(sonarrApi, 'delete')
      .mockImplementation(async (path) =>
        path === '/episodefile/700' ? undefined : {},
      );

    await expect(sonarrApi.unmonitorSeasons(1, 'all')).resolves.toBeUndefined();
    expect(deletes.mock.calls.map(([path]) => path)).toEqual([
      '/episodefile/700',
      '/episodefile/800',
    ]);
  });

  it('should skip file deletes when the season unmonitor fails (#3228)', async () => {
    const episode = createSonarrEpisode({
      id: 99,
      seasonNumber: 3,
      episodeNumber: 7,
      episodeFileId: 700,
    });
    const series = createSonarrSeries({
      id: 1,
      seasons: [{ seasonNumber: 3, monitored: true }],
    });

    jest.spyOn(sonarrApi, 'getEpisodes').mockResolvedValue([episode]);
    jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(false);
    const runDeleteSpy = jest
      .spyOn(sonarrApi as any, 'runDelete')
      .mockResolvedValue(true);
    jest.spyOn((sonarrApi as any).axios, 'get').mockResolvedValue({
      data: series,
    });

    await expect(sonarrApi.unmonitorSeasons(1, 3)).resolves.toBeUndefined();

    expect(runDeleteSpy).not.toHaveBeenCalled();
  });

  it('should refuse an episode action without a season number (#3415)', async () => {
    // An unfiltered episode read returns every season, so episode 1 would match
    // - and be deleted - in each of them.
    const getSpy = jest.spyOn(sonarrApi, 'getEpisodes');
    const runPutSpy = jest.spyOn(sonarrApi as any, 'runPut');
    const runDeleteSpy = jest.spyOn(sonarrApi as any, 'runDelete');

    await expect(
      sonarrApi.UnmonitorDeleteEpisodes(1, undefined as unknown as number, [1]),
    ).resolves.toBe(false);

    expect(getSpy).not.toHaveBeenCalled();
    expect(runPutSpy).not.toHaveBeenCalled();
    expect(runDeleteSpy).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "Couldn't remove/unmonitor episodes for series ID 1: no valid season number was provided.",
    );
  });

  it('unmonitors every episode a deleted file holds and deletes the file once', async () => {
    jest
      .spyOn(sonarrApi, 'getEpisodes')
      .mockResolvedValue([
        createSonarrEpisode({ id: 1, episodeNumber: 1, episodeFileId: 9 }),
        createSonarrEpisode({ id: 2, episodeNumber: 2, episodeFileId: 9 }),
        createSonarrEpisode({ id: 3, episodeNumber: 3, episodeFileId: 10 }),
      ]);
    const runPutSpy = jest
      .spyOn(sonarrApi as any, 'runPut')
      .mockResolvedValue(true);
    const runDeleteSpy = jest
      .spyOn(sonarrApi as any, 'runDelete')
      .mockResolvedValue(true);

    await expect(sonarrApi.UnmonitorDeleteEpisodes(1, 1, [1])).resolves.toBe(
      true,
    );

    expect(runPutSpy.mock.calls.map(([path]) => path)).toEqual([
      'episode/1',
      'episode/2',
    ]);
    expect(runDeleteSpy.mock.calls).toEqual([['episodefile/9']]);
  });

  it('keeps a shared file while an episode on it may still be monitored', async () => {
    jest
      .spyOn(sonarrApi, 'getEpisodes')
      .mockResolvedValue([
        createSonarrEpisode({ id: 1, episodeNumber: 1, episodeFileId: 9 }),
        createSonarrEpisode({ id: 2, episodeNumber: 2, episodeFileId: 9 }),
      ]);
    jest
      .spyOn(sonarrApi as any, 'runPut')
      .mockImplementation(async (path) => path !== 'episode/2');
    jest
      .spyOn(sonarrApi as any, 'getWithoutCache')
      .mockResolvedValue(createSonarrEpisode({ id: 2, monitored: true }));
    const runDeleteSpy = jest.spyOn(sonarrApi as any, 'runDelete');

    await expect(sonarrApi.UnmonitorDeleteEpisodes(1, 1, [2])).resolves.toBe(
      false,
    );

    expect(runDeleteSpy).not.toHaveBeenCalled();
  });

  it('should refuse a season scope that is not "all", "existing" or a number (#3415)', async () => {
    const axiosGetSpy = jest.spyOn((sonarrApi as any).axios, 'get');
    const runPutSpy = jest.spyOn(sonarrApi as any, 'runPut');
    const runDeleteSpy = jest.spyOn(sonarrApi as any, 'runDelete');

    await expect(
      sonarrApi.unmonitorSeasons(1, undefined as unknown as number),
    ).resolves.toBeUndefined();

    expect(axiosGetSpy).not.toHaveBeenCalled();
    expect(runPutSpy).not.toHaveBeenCalled();
    expect(runDeleteSpy).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "Couldn't unmonitor/delete seasons for series ID 1: 'undefined' is not a valid season scope. No action was taken.",
    );
  });

  describe('cache coherency (issue #2757 / #2891)', () => {
    it('getSeriesByTvdbId reads uncached so post-mutation state is never stale', async () => {
      const series = createSonarrSeries({ id: 1, tvdbId: 555 });
      const getSpy = jest
        .spyOn(sonarrApi as any, 'get')
        .mockResolvedValue([series]);
      const getWithoutCacheSpy = jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue([series]);

      await sonarrApi.getSeriesByTvdbId(555);

      expect(getWithoutCacheSpy).toHaveBeenCalledWith('/series?tvdbId=555', {
        timeout: 20000,
      });
      expect(getSpy).not.toHaveBeenCalled();
    });
  });

  // The transient-failure protection in rule evaluation depends on this
  // contract: `undefined` = the lookup itself failed (fail closed), `null` =
  // Sonarr confirmed the series isn't tracked. getWithoutCache swallows HTTP
  // errors to `undefined` without throwing, so the failure must be detected
  // from that value - the catch path never sees it. (#3125)
  describe('getSeriesByTvdbId null/undefined contract (#3125)', () => {
    it('returns undefined when the lookup fails transiently (getWithoutCache → undefined)', async () => {
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue(undefined);

      await expect(sonarrApi.getSeriesByTvdbId(555)).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledWith(
        'Error retrieving show by tvdb ID 555',
      );
    });

    it('returns null when Sonarr confirms the series is not tracked (empty array)', async () => {
      jest.spyOn(sonarrApi as any, 'getWithoutCache').mockResolvedValue([]);

      await expect(sonarrApi.getSeriesByTvdbId(555)).resolves.toBeNull();
      expect(logger.debug).toHaveBeenCalledWith(
        'Could not retrieve show by tvdb ID 555',
      );
    });

    it('returns the series when Sonarr has it', async () => {
      const series = createSonarrSeries({ id: 1, tvdbId: 555 });
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue([series]);

      await expect(sonarrApi.getSeriesByTvdbId(555)).resolves.toEqual(
        expect.objectContaining({ id: 1 }),
      );
    });
  });

  describe('runPut / runDelete failure contract', () => {
    it('should return false when PUT returns undefined (API failure)', async () => {
      jest.spyOn(sonarrApi as any, 'put').mockResolvedValue(undefined);

      const result = await (sonarrApi as any).runPut(
        'episode/1',
        JSON.stringify({ monitored: false }),
      );

      expect(result).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith('Failed to run PUT: /episode/1');
    });

    it('should return true when PUT returns data (API success)', async () => {
      jest.spyOn(sonarrApi as any, 'put').mockResolvedValue({ id: 1 });

      const result = await (sonarrApi as any).runPut(
        'episode/1',
        JSON.stringify({ monitored: false }),
      );

      expect(result).toBe(true);
    });

    it('should return false when DELETE returns undefined (API failure)', async () => {
      jest.spyOn(sonarrApi as any, 'delete').mockResolvedValue(undefined);

      const result = await (sonarrApi as any).runDelete('episodefile/1');

      expect(result).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(
        'Failed to run DELETE: /episodefile/1',
      );
    });
  });

  describe('getSeriesDownloadHistory', () => {
    it('keeps only grabbed/import events, lowercases the hash, and carries the episodeId', async () => {
      jest.spyOn(sonarrApi as any, 'getWithoutCache').mockResolvedValue([
        { id: 1, eventType: 'grabbed', downloadId: 'ABCDEF', episodeId: 10 },
        {
          id: 2,
          eventType: 'downloadFolderImported',
          downloadId: 'abcdef',
          episodeId: 10,
        },
        // non-file events must be ignored: they don't establish that the torrent
        // backs a wanted file.
        {
          id: 3,
          eventType: 'downloadFailed',
          downloadId: 'failed',
          episodeId: 11,
        },
        {
          id: 4,
          eventType: 'episodeFileDeleted',
          downloadId: 'gone',
          episodeId: 12,
        },
        {
          id: 5,
          eventType: 'downloadIgnored',
          downloadId: 'ignored',
          episodeId: 13,
        },
      ]);

      const result = await sonarrApi.getSeriesDownloadHistory(1);

      expect(result).toEqual([
        { hash: 'abcdef', episodeId: 10 },
        { hash: 'abcdef', episodeId: 10 },
      ]);
    });

    it('returns [] when the history response is not an array', async () => {
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue(undefined);

      const result = await sonarrApi.getSeriesDownloadHistory(1);

      expect(result).toEqual([]);
    });
  });

  describe('getDownloadIdsForSeries', () => {
    it('returns deduped, lowercased ids from grab/import events only', async () => {
      jest.spyOn(sonarrApi as any, 'getWithoutCache').mockResolvedValue([
        { id: 1, eventType: 'grabbed', downloadId: 'ABCDEF', episodeId: 1 },
        {
          id: 2,
          eventType: 'downloadFolderImported',
          downloadId: '  abcdef  ',
          episodeId: 1,
        },
        { id: 3, eventType: 'grabbed', downloadId: 'ghijkl', episodeId: 2 },
        { id: 4, eventType: 'grabbed', episodeId: 3 }, // no hash -> dropped
        // failed grab: a torrent that never produced a file -> not removed
        {
          id: 5,
          eventType: 'downloadFailed',
          downloadId: 'failed',
          episodeId: 4,
        },
      ]);

      const result = await sonarrApi.getDownloadIdsForSeries(1);

      expect(result).toEqual(['abcdef', 'ghijkl']);
    });
  });

  describe('setSeriesTags', () => {
    it('adds a tag to a batch of series via the series editor', async () => {
      const runPut = jest
        .spyOn(sonarrApi as any, 'runPut')
        .mockResolvedValue(true);

      await expect(sonarrApi.setSeriesTags([1, 2], 7, 'add')).resolves.toBe(
        true,
      );

      expect(runPut).toHaveBeenCalledWith(
        'series/editor',
        JSON.stringify({ seriesIds: [1, 2], tags: [7], applyTags: 'add' }),
      );
    });

    it('removes a tag via the series editor', async () => {
      const runPut = jest
        .spyOn(sonarrApi as any, 'runPut')
        .mockResolvedValue(true);

      await sonarrApi.setSeriesTags([3], 7, 'remove');

      expect(runPut).toHaveBeenCalledWith(
        'series/editor',
        JSON.stringify({ seriesIds: [3], tags: [7], applyTags: 'remove' }),
      );
    });
  });

  describe('UnmonitorDeleteEpisodes slow-PUT race condition (#3228)', () => {
    it('deletes the episode file when PUT timed out but Sonarr confirms unmonitored (timeout race)', async () => {
      const episode = createSonarrEpisode({
        id: 101,
        seasonNumber: 2026,
        episodeNumber: 5,
        airDate: '2026-01-05',
        episodeFileId: 501,
        monitored: true,
      });
      jest.spyOn(sonarrApi, 'getEpisodes').mockResolvedValue([episode]);
      jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(false);
      const getWithoutCacheSpy = jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue({
          ...episode,
          monitored: false,
          episodeFileId: 601,
        });
      const runDeleteSpy = jest
        .spyOn(sonarrApi as any, 'runDelete')
        .mockResolvedValue(true);

      const result = await sonarrApi.UnmonitorDeleteEpisodes(
        1,
        2026,
        [],
        true,
        new Date('2026-01-05T00:00:00.000Z'),
      );

      // Same slow-Sonarr headroom as getSeriesByTvdbId (#3181), and the delete
      // uses the live file id, not the possibly stale cached one.
      expect(getWithoutCacheSpy).toHaveBeenCalledWith('/episode/101', {
        timeout: 20000,
      });
      expect(runDeleteSpy).toHaveBeenCalledWith('episodefile/601');
      expect(result).toBe(true);
    });

    it('skips the file delete and warns when PUT failed and Sonarr confirms still monitored (genuine failure)', async () => {
      const episode = createSonarrEpisode({
        id: 101,
        seasonNumber: 2026,
        episodeNumber: 5,
        airDate: '2026-01-05',
        episodeFileId: 501,
        monitored: true,
      });
      jest.spyOn(sonarrApi, 'getEpisodes').mockResolvedValue([episode]);
      jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(false);
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue({ ...episode, monitored: true });
      const runDeleteSpy = jest
        .spyOn(sonarrApi as any, 'runDelete')
        .mockResolvedValue(true);

      const result = await sonarrApi.UnmonitorDeleteEpisodes(
        1,
        2026,
        [],
        true,
        new Date('2026-01-05T00:00:00.000Z'),
      );

      expect(runDeleteSpy).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledWith(
        'Could not confirm episode 101 was unmonitored; leaving its file in place.',
      );
      expect(result).toBe(false);
    });

    it('skips the file delete when PUT failed and the verification lookup returns undefined (fail closed)', async () => {
      const episode = createSonarrEpisode({
        id: 101,
        seasonNumber: 2026,
        episodeNumber: 5,
        airDate: '2026-01-05',
        episodeFileId: 501,
        monitored: true,
      });
      jest.spyOn(sonarrApi, 'getEpisodes').mockResolvedValue([episode]);
      jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(false);
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue(undefined);
      const runDeleteSpy = jest
        .spyOn(sonarrApi as any, 'runDelete')
        .mockResolvedValue(true);

      const result = await sonarrApi.UnmonitorDeleteEpisodes(
        1,
        2026,
        [],
        true,
        new Date('2026-01-05T00:00:00.000Z'),
      );

      expect(runDeleteSpy).not.toHaveBeenCalled();
      expect(result).toBe(false);
    });

    it('processes remaining episodes after a single failure (batch no longer aborts)', async () => {
      const firstEpisode = createSonarrEpisode({
        id: 101,
        seasonNumber: 2026,
        episodeNumber: 5,
        airDate: '2026-07-01',
        episodeFileId: 501,
        monitored: true,
      });
      const secondEpisode = createSonarrEpisode({
        id: 102,
        seasonNumber: 2026,
        episodeNumber: 6,
        airDate: '2026-07-01',
        episodeFileId: 502,
        monitored: true,
      });

      jest
        .spyOn(sonarrApi, 'getEpisodes')
        .mockResolvedValue([firstEpisode, secondEpisode]);
      jest
        .spyOn(sonarrApi as any, 'runPut')
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue({ ...firstEpisode, monitored: true });
      const runDeleteSpy = jest
        .spyOn(sonarrApi as any, 'runDelete')
        .mockResolvedValue(true);

      const result = await sonarrApi.UnmonitorDeleteEpisodes(
        1,
        2026,
        [],
        true,
        new Date('2026-07-01T00:00:00.000Z'),
      );

      expect(runDeleteSpy).toHaveBeenCalledWith('episodefile/502');
      expect(runDeleteSpy).not.toHaveBeenCalledWith('episodefile/501');
      expect(result).toBe(false);
    });

    it('continues deleting remaining files after one file delete fails (delete failure no longer aborts)', async () => {
      const firstEpisode = createSonarrEpisode({
        id: 101,
        seasonNumber: 2026,
        episodeNumber: 5,
        airDate: '2026-07-01',
        episodeFileId: 501,
        monitored: true,
      });
      const secondEpisode = createSonarrEpisode({
        id: 102,
        seasonNumber: 2026,
        episodeNumber: 6,
        airDate: '2026-07-01',
        episodeFileId: 502,
        monitored: true,
      });

      jest
        .spyOn(sonarrApi, 'getEpisodes')
        .mockResolvedValue([firstEpisode, secondEpisode]);
      jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(true);
      const runDeleteSpy = jest
        .spyOn(sonarrApi as any, 'runDelete')
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);

      const result = await sonarrApi.UnmonitorDeleteEpisodes(
        1,
        2026,
        [],
        true,
        new Date('2026-07-01T00:00:00.000Z'),
      );

      expect(runDeleteSpy).toHaveBeenCalledWith('episodefile/501');
      expect(runDeleteSpy).toHaveBeenCalledWith('episodefile/502');
      expect(runDeleteSpy).toHaveBeenCalledTimes(2);
      expect(result).toBe(false);
    });
  });

  // The leftover-folder cleanup fences a filesystem delete on these reads. A
  // cached snapshot predating a newly added series - or a file Sonarr has since
  // moved - would leave the fence blind to it, so both must bypass the cache.
  describe('reads that fence a destructive operation', () => {
    it('lists every series uncached', async () => {
      const cached = jest.spyOn(sonarrApi as any, 'get');
      const uncached = jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue([createSonarrSeries({ id: 1 })]);

      await sonarrApi.getSeries();

      expect(uncached).toHaveBeenCalledWith('/series', expect.any(Object));
      expect(cached).not.toHaveBeenCalled();
    });

    it('lists the series episode files uncached, with their season and path', async () => {
      const cached = jest.spyOn(sonarrApi as any, 'get');
      const uncached = jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue([
          { id: 7, seasonNumber: 1, path: '/tv/Sample Series/Season 01/a.mkv' },
        ]);

      const files = await sonarrApi.getEpisodeFiles(42);

      expect(uncached).toHaveBeenCalledWith(
        '/episodefile?seriesId=42',
        expect.any(Object),
      );
      expect(cached).not.toHaveBeenCalled();
      expect(files?.[0]).toMatchObject({ seasonNumber: 1 });
    });

    // undefined must survive to the caller: "the listing failed" is not "no
    // files", and collapsing the two would fence on an empty deleted-file list.
    it('passes a failed episode-file listing through as undefined', async () => {
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue(undefined);

      await expect(sonarrApi.getEpisodeFiles(42)).resolves.toBeUndefined();
    });

    it('reads the episode list uncached and deletes only that season (#3415)', async () => {
      const cached = jest.spyOn(sonarrApi as any, 'get');
      // The read returns the whole show, so another season's file must survive.
      const uncached = jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue([
          createSonarrEpisode({ seasonNumber: 2, episodeFileId: 600 }),
          createSonarrEpisode({ seasonNumber: 3, episodeFileId: 700 }),
        ]);
      jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(true);
      const runDeleteSpy = jest
        .spyOn(sonarrApi as any, 'runDelete')
        .mockResolvedValue(true);
      jest.spyOn((sonarrApi as any).axios, 'get').mockResolvedValue({
        data: createSonarrSeries({
          id: 1,
          seasons: [{ seasonNumber: 3, monitored: true }],
        }),
      });

      await sonarrApi.unmonitorSeasons(1, 3);

      expect(uncached).toHaveBeenCalledWith('/episode?seriesId=1', {
        timeout: 20000,
      });
      expect(cached).not.toHaveBeenCalled();
      expect(runDeleteSpy.mock.calls).toEqual([['episodefile/700']]);
      expect(logger.log).toHaveBeenCalledWith(
        'Unmonitored season 3 from Sonarr show with ID 1 and removed 1 episode file(s)',
      );
    });

    it('says so when a season delete found no files to remove', async () => {
      jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue([
          createSonarrEpisode({ seasonNumber: 3, episodeFileId: 0 }),
        ]);
      jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(true);
      const runDeleteSpy = jest.spyOn(sonarrApi as any, 'runDelete');
      jest.spyOn((sonarrApi as any).axios, 'get').mockResolvedValue({
        data: createSonarrSeries({
          id: 1,
          seasons: [{ seasonNumber: 3, monitored: true }],
        }),
      });

      await sonarrApi.unmonitorSeasons(1, 3);

      expect(runDeleteSpy).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalledWith(
        'Unmonitored season 3 from Sonarr show with ID 1; it had no episode files to remove',
      );
    });

    it('reads the season episodes uncached before an episode delete', async () => {
      const cached = jest.spyOn(sonarrApi as any, 'get');
      const uncached = jest
        .spyOn(sonarrApi as any, 'getWithoutCache')
        .mockResolvedValue([
          createSonarrEpisode({
            seasonNumber: 3,
            episodeNumber: 7,
            episodeFileId: 700,
          }),
        ]);
      jest.spyOn(sonarrApi as any, 'runPut').mockResolvedValue(true);
      const runDeleteSpy = jest
        .spyOn(sonarrApi as any, 'runDelete')
        .mockResolvedValue(true);

      await sonarrApi.UnmonitorDeleteEpisodes(1, 3, [7]);

      expect(uncached).toHaveBeenCalledWith(
        '/episode?seriesId=1&seasonNumber=3',
        { timeout: 20000 },
      );
      expect(cached).not.toHaveBeenCalled();
      expect(runDeleteSpy).toHaveBeenCalledWith('episodefile/700');
    });
  });

  // #3896: the media server and Sonarr mount the library at different roots,
  // so the item's path is matched on the end Sonarr's relative path covers.
  describe('findEpisodeForMediaItem', () => {
    const matchByFile = (itemPath: string, relativePath: string) =>
      findEpisodeForMediaItem(
        [createSonarrEpisode({ episodeNumber: 5, episodeFileId: 9 })],
        [createSonarrEpisodeFile({ id: 9, relativePath })],
        createMediaItem({
          type: 'episode',
          index: undefined,
          providerIds: {},
          path: itemPath,
        }),
        1,
      )?.episodeNumber;

    it.each([
      [
        'a Windows path',
        'D:\\TV\\Sample Series\\Season 1\\Sample Series - S01E05.mkv',
        'Season 1/Sample Series - S01E05.mkv',
      ],
      [
        'a decomposed Unicode file name',
        '/media/tv/Sample Series/Season 1/Sample Series - Cafe\u0301.mkv',
        'Season 1/Sample Series - Caf\u00e9.mkv',
      ],
    ])('matches the file from %s', (_name, itemPath, relativePath) => {
      expect(matchByFile(itemPath, relativePath)).toBe(5);
    });

    it("matches no file whose folder only ends the item's folder name", () => {
      expect(
        matchByFile(
          '/media/tv/Sample Series/Extras Season 1/Sample Series - S01E05.mkv',
          'Season 1/Sample Series - S01E05.mkv',
        ),
      ).toBeUndefined();
    });
  });
});
