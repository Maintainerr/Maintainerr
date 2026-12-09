import cacheManager from './cache';
import { readSnapshot, withRunSnapshots } from './runSnapshots';

describe('run snapshots', () => {
  const shared = cacheManager.getCache('plexplaylists').data;
  const failed = () => Promise.reject(new Error('unreachable'));

  beforeEach(() => shared.flushAll());
  afterAll(() => shared.flushAll());

  // Test Media reads through the shared cache while a run is under way. A read
  // either of them fails must not stop the other, and work a stopped run left
  // behind must neither reuse nor refill the run's snapshots.
  it("keeps a rule run's snapshots to that run", async () => {
    await expect(readSnapshot('plexplaylists', 'a', failed)).rejects.toThrow();

    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let leftover!: Promise<string>;
    const runRead = await withRunSnapshots(async () => {
      const own = await readSnapshot('plexplaylists', 'a', async () => 'run');
      await expect(
        readSnapshot('plexplaylists', 'b', failed),
      ).rejects.toThrow();
      leftover = released.then(() =>
        readSnapshot('plexplaylists', 'a', async () => 'late'),
      );
      return own;
    });
    release();

    await expect(leftover).rejects.toThrow('The rule run has ended');
    expect(runRead).toBe('run');
    await expect(
      readSnapshot('plexplaylists', 'b', async () => 'test media'),
    ).resolves.toBe('test media');
  });
});
