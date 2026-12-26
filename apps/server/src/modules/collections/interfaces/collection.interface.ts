import {
  MediaItem,
  MediaItemType,
  MediaServerCollectionSort,
  MediaServerType,
  type OverlayScope,
  ServarrAction,
} from '@maintainerr/contracts';
import { CollectionMedia } from '../entities/collection_media.entities';

export { ServarrAction };

/** What an action goes by once checked with the media server; gone: nothing. */
export interface CheckedItem {
  item?: MediaItem;
  /** The show of a season or episode, else the item itself. */
  show?: MediaItem;
}

export interface ICollection {
  id?: number;
  type: MediaItemType;
  mediaServerId?: string;
  mediaServerType?: MediaServerType;
  libraryId: string;
  title: string;
  description?: string;
  isActive: boolean;
  arrAction: ServarrAction;
  visibleOnRecommended?: boolean;
  visibleOnHome?: boolean;
  listExclusions?: boolean;
  keepInMaintainerrOnly?: boolean;
  cleanupLeftoverFolders?: boolean;
  forceSeerr?: boolean;
  forceOmbi?: boolean;
  deleteAfterDays?: number; // amount of days after add
  media?: CollectionMedia[];
  manualCollection?: boolean;
  manualCollectionName?: string;
  keepLogsForMonths?: number;
  tautulliWatchedPercentOverride?: number;
  radarrSettingsId?: number;
  sonarrSettingsId?: number;
  sportarrSettingsId?: number;
  radarrQualityProfileId?: number;
  sonarrQualityProfileId?: number;
  sportarrQualityProfileId?: number;
  tagInArr?: boolean;
  additionalArrSettingsIds?: number[] | null;
  sortTitle?: string;
  mediaServerSort?: MediaServerCollectionSort | null;
  overlayEnabled?: boolean;
  overlayTemplateId?: number | null;
  overlayScope?: OverlayScope;
}
