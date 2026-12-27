import {
  ArrDiskspaceResource,
  DISKSPACE_REMAINING_PERCENT_PROPERTY,
  DISKSPACE_REMAINING_PROPERTY,
  hasReliableTotalSpace,
  normalizeDiskPath,
} from '@maintainerr/contracts';
import { RuleDto } from '../dtos/rule.dto';

interface ArrDiskspaceClient {
  getDiskspace(): Promise<ArrDiskspaceResource[] | undefined>;
  getDiskspaceWithRootFolders(): Promise<ArrDiskspaceResource[] | undefined>;
}

/**
 * Filters disk space entries to only those matching the configured target path.
 * Returns all entries when no target path is configured (aggregate mode).
 */
export function filterDiskspaceByTargetPath(
  allDiskspace: ArrDiskspaceResource[],
  rule: RuleDto | undefined,
): ArrDiskspaceResource[] | null {
  const targetPath = rule?.arrDiskPath?.trim();
  const normalizedTargetPath = targetPath
    ? normalizeDiskPath(targetPath)
    : undefined;

  if (!normalizedTargetPath) {
    return allDiskspace;
  }

  return allDiskspace.filter((entry) => {
    if (!entry.path) return false;
    return normalizeDiskPath(entry.path) === normalizedTargetPath;
  });
}

/**
 * Computes remaining or total disk space in GiB, or the remaining share of the
 * total as a percentage, from an array of disk space entries.
 */
export function computeDiskspaceGiB(
  diskspace: ArrDiskspaceResource[],
  propertyName: string,
): number | null {
  const GiB = 1073741824; // 1024^3

  if (propertyName === DISKSPACE_REMAINING_PROPERTY) {
    const totalFree = diskspace.reduce((acc, d) => acc + (d.freeSpace ?? 0), 0);
    return parseFloat((totalFree / GiB).toFixed(1));
  }

  // One entry without a total would add its free space to the percentage but
  // nothing to the total it is divided by (#4049).
  if (!diskspace.every(hasReliableTotalSpace)) {
    return null;
  }

  const totalSpace = diskspace.reduce((acc, d) => acc + (d.totalSpace ?? 0), 0);

  if (propertyName === DISKSPACE_REMAINING_PERCENT_PROPERTY) {
    if (totalSpace <= 0) {
      return null;
    }
    const totalFree = diskspace.reduce((acc, d) => acc + (d.freeSpace ?? 0), 0);
    return parseFloat(((totalFree / totalSpace) * 100).toFixed(1));
  }

  return parseFloat((totalSpace / GiB).toFixed(1));
}

function describeTargetPath(rule: RuleDto | undefined): string {
  const targetPath = rule?.arrDiskPath?.trim();
  return targetPath ? `configured path '${targetPath}'` : 'all paths';
}

/**
 * `null` means the instance answered but has no usable figure for the
 * configured path. `undefined` means the read failed, so the caller must treat
 * it as transient - a failed arr call read as "0 GiB free" removes the very
 * items the rule was protecting (#3307 family).
 */
export async function evaluateArrDiskspaceGiB(
  client: ArrDiskspaceClient,
  propertyName: string,
  rule: RuleDto | undefined,
  providerName: string,
  warn: (message: string) => void,
): Promise<number | null | undefined> {
  const allDiskspace =
    propertyName === DISKSPACE_REMAINING_PROPERTY
      ? await client.getDiskspaceWithRootFolders()
      : await client.getDiskspace();
  if (!allDiskspace) {
    warn(`[Diskspace] Could not read disk space from ${providerName}.`);
    return undefined;
  }
  if (allDiskspace.length === 0) {
    return null;
  }

  const diskspace = filterDiskspaceByTargetPath(allDiskspace, rule);
  if (!diskspace || diskspace.length === 0) {
    warn(
      `[Diskspace] No diskspace entry matched ${describeTargetPath(rule)} in ${providerName}.`,
    );
    return null;
  }

  const diskspaceGiB = computeDiskspaceGiB(diskspace, propertyName);
  if (diskspaceGiB == null) {
    warn(
      `[Diskspace] Total disk space is unavailable for ${describeTargetPath(rule)} in ${providerName}.`,
    );
    return null;
  }

  return diskspaceGiB;
}
