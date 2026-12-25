import type { Type } from '@nestjs/common';
import { TestBed } from '@suites/unit';
import axios from 'axios';
import { EmbyAdapterService } from '../media-server/emby/emby-adapter.service';
import { JellyfinAdapterService } from '../media-server/jellyfin/jellyfin-adapter.service';
import { PlexApiService } from '../plex-api/plex-api.service';
import PlexApi from './plexApi';

describe('a media server call that a web page answers', () => {
  const { adapter } = axios.defaults;
  const answerWith = (html: string) => {
    axios.defaults.adapter = (config) =>
      Promise.resolve({
        status: 200,
        statusText: 'OK',
        // A media type is case-insensitive.
        headers: { 'content-type': 'Text/HTML; charset=UTF-8' },
        data: html,
        config,
      });
  };
  const plex = () =>
    new PlexApi({ hostname: 'plex.test', port: 32400, token: 'token' });
  const connectionTest =
    (server: Type<EmbyAdapterService | JellyfinAdapterService>) => async () => {
      const { unit } = await TestBed.solitary(server).compile();
      const result = await unit.testConnection('http://server.test', 'key');
      throw new Error(result.error);
    };

  afterEach(() => {
    axios.defaults.adapter = adapter;
    // Jest gives the Jellyfin SDK this same axios, so its guard would answer
    // for the next test's upload.
    axios.interceptors.response.clear();
  });

  // Behind a proxy that starts asking for a login every request gets 200 and
  // the sign-in page: a due member read as gone, an overlay restore as done.
  it.each<[string, () => Promise<unknown>]>([
    ['Plex', () => plex().query('/library/metadata/1')],
    [
      'a Plex poster upload',
      async () => {
        const { unit } = await TestBed.solitary(PlexApiService).compile();
        return unit.uploadPoster('1', Buffer.from('poster'), 'image/jpeg');
      },
    ],
    ['Emby', connectionTest(EmbyAdapterService)],
    ['Jellyfin', connectionTest(JellyfinAdapterService)],
  ])('fails for %s', async (_server, call) => {
    answerWith('<!DOCTYPE html><title>Sign in</title>');

    await expect(call()).rejects.toThrow('answered with a web page');
  });

  it("takes Plex's own empty text/html answer to a write", async () => {
    answerWith('');

    await expect(
      plex().deleteQuery({ uri: '/library/collections/1' }),
    ).resolves.toBe('');
  });
});
