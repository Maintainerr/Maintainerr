// The types are split up so future additions to specific events will be easier

import { MediaItem, ServarrAction } from '@maintainerr/contracts';

// Collection name the overlay jobs report when a run covered every collection.
export const ALL_COLLECTIONS = 'All Collections';

export interface NotificationMediaItem {
  mediaServerId: string;
  // Snapshot taken before the item was handled: a delete removes it from the
  // media server, so the notification can't look its title up afterwards (#3249).
  metadata?: MediaItem;
  // Seerr users who requested this item; absent if unconfigured or unrequested.
  requestedBy?: string[];
}

export class RuleHandlerFailedDto {
  constructor(
    public collectionName?: string,
    public identifier?: { type: string; value: number },
  ) {}
}

/** What one rule group's run did, reported once per queue run. */
export class RuleGroupExecutedDto {
  constructor(
    public name: string,
    public status: 'success' | 'failed' | 'aborted',
    // Agents connected to the rule group; only these hear about it.
    public notificationIds: number[],
    public collectionName?: string,
    public action?: ServarrAction,
    // Absent when the members could not be read.
    public members?: { added: number; removed: number; total: number },
  ) {}
}

export class CollectionMediaHandledDto {
  constructor(
    public mediaItems: NotificationMediaItem[],
    public collectionName: string,
    public identifier?: { type: string; value: number },
  ) {}
}

export class CollectionMediaRemovedDto {
  constructor(
    public mediaItems: { mediaServerId: string }[],
    public collectionName: string,
    public identifier: { type: string; value: number },
    public collectionId: number,
    public dayAmount?: number,
  ) {}
}

export class CollectionMediaAddedDto {
  constructor(
    public mediaItems: { mediaServerId: string }[],
    public collectionName: string,
    public identifier: { type: string; value: number },
    public collectionId: number,
    public dayAmount?: number,
  ) {}
}

export class CollectionHandlerFailedDto {
  constructor(
    public mediaItems: { mediaServerId: string }[],
    public collectionName?: string,
    public dayAmount?: number,
    public identifier?: { type: string; value: number },
  ) {}
}

export class OverlayAppliedDto {
  constructor(
    public mediaItems: { mediaServerId: string }[],
    public collectionName: string,
    public identifier?: { type: string; value: number },
  ) {}
}

export class OverlayRevertedDto {
  constructor(
    public mediaItems: { mediaServerId: string }[],
    public collectionName: string,
    public identifier?: { type: string; value: number },
  ) {}
}
