import { AsyncLocalStorage } from 'async_hooks';
import cacheManager from './cache';

type SnapshotCacheId = 'jellyfinplaylists' | 'embyplaylists' | 'plexplaylists';

interface SnapshotStore {
  get(key: string): unknown;
  set(key: string, value: unknown): unknown;
}

interface RunScope {
  /** Unset once the run has ended. */
  snapshots?: Map<string, Promise<unknown>>;
}

const runScope = new AsyncLocalStorage<RunScope>();

/**
 * Gives a rule run its own snapshots: the run reads each one itself on first
 * use and keeps it, a failed read included, until the run ends. Test Media's
 * reset, the shared cache expiring or a stopped run's late read can then never
 * hand the run a second one part-way through a show, which would count the
 * show against two different states.
 */
export async function withRunSnapshots<T>(run: () => Promise<T>): Promise<T> {
  const scope: RunScope = { snapshots: new Map() };
  try {
    return await runScope.run(scope, run);
  } finally {
    // Timers started during the run outlive it and keep this scope, and a
    // stopped run's getters may still be reading: neither keeps any data.
    scope.snapshots = undefined;
  }
}

/**
 * One read per key, shared by concurrent callers and kept if it fails: inside
 * a rule run the run's own, elsewhere (Test Media) the shared cache, which
 * holds the pending read itself so that a reset also drops a read under way.
 */
export function readSnapshot<T>(
  cacheId: SnapshotCacheId,
  key: string,
  read: () => Promise<T>,
): Promise<T> {
  const scope = runScope.getStore();
  if (scope && !scope.snapshots) {
    return Promise.reject(new Error('The rule run has ended'));
  }
  const store: SnapshotStore =
    scope?.snapshots ?? cacheManager.getCache(cacheId).data;
  const storeKey = scope ? `${cacheId}:${key}` : key;
  let snapshot = store.get(storeKey) as Promise<T> | undefined;
  if (snapshot === undefined) {
    snapshot = read();
    store.set(storeKey, snapshot);
  }
  return snapshot;
}
