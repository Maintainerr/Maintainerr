import { MediaServerType } from '@maintainerr/contracts';
import { Mocked, TestBed } from '@suites/unit';
import { MediaServerFactory } from '../../api/media-server/media-server.factory';
import { EmbyOverlayProvider } from './emby-overlay.provider';
import { JellyfinOverlayProvider } from './jellyfin-overlay.provider';
import { OverlayProviderFactory } from './overlay-provider.factory';
import { PlexOverlayProvider } from './plex-overlay.provider';

describe('OverlayProviderFactory', () => {
  let factory: OverlayProviderFactory;
  let mediaServerFactory: Mocked<MediaServerFactory>;
  let plexProvider: Mocked<PlexOverlayProvider>;
  let jellyfinProvider: Mocked<JellyfinOverlayProvider>;
  let embyProvider: Mocked<EmbyOverlayProvider>;

  beforeEach(async () => {
    const { unit, unitRef } = await TestBed.solitary(
      OverlayProviderFactory,
    ).compile();

    factory = unit;
    mediaServerFactory = unitRef.get(MediaServerFactory);
    mediaServerFactory.getService.mockResolvedValue(undefined);
    plexProvider = unitRef.get(PlexOverlayProvider);
    jellyfinProvider = unitRef.get(JellyfinOverlayProvider);
    embyProvider = unitRef.get(EmbyOverlayProvider);
  });

  it.each([
    [MediaServerType.PLEX, () => plexProvider],
    [MediaServerType.JELLYFIN, () => jellyfinProvider],
    [MediaServerType.EMBY, () => embyProvider],
  ])('returns the %s provider', async (serverType, provider) => {
    mediaServerFactory.getConfiguredServerType.mockResolvedValue(serverType);

    await expect(factory.getProvider()).resolves.toBe(provider());
  });

  it('hands out its provider only once the adapter has been set up again', async () => {
    mediaServerFactory.getConfiguredServerType.mockResolvedValue(
      MediaServerType.JELLYFIN,
    );
    let failSetup: (error: Error) => void;
    mediaServerFactory.getService.mockReturnValue(
      new Promise((_, reject) => {
        failSetup = reject;
      }),
    );
    let handedOut = false;

    const provider = factory.getProvider().then((result) => {
      handedOut = true;
      return result;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(handedOut).toBe(false);

    failSetup(new Error('unreachable'));
    await expect(provider).resolves.toBe(jellyfinProvider);
  });

  // A late setup of the old Plex server stored its identity over the new
  // one's, and a late failed Emby setup took down a working one.
  it.each([MediaServerType.PLEX, MediaServerType.EMBY])(
    'does not set up %s itself',
    async (serverType) => {
      mediaServerFactory.getConfiguredServerType.mockResolvedValue(serverType);

      await factory.getProvider();

      expect(mediaServerFactory.getService).not.toHaveBeenCalled();
    },
  );

  it('returns null when no media server is configured', async () => {
    mediaServerFactory.getConfiguredServerType.mockResolvedValue(null);

    await expect(factory.getProvider()).resolves.toBeNull();
  });
});
