import {
  type MediaItem,
  type MediaItemType,
  type MediaServerCollectionSort,
  type OverlayScope,
} from '@maintainerr/contracts'

export interface ICollection {
  id?: number
  mediaServerId?: string
  libraryId: string
  title: string
  description?: string
  isActive: boolean
  visibleOnRecommended?: boolean
  visibleOnHome?: boolean
  overlayEnabled?: boolean
  overlayTemplateId?: number | null
  overlayScope?: OverlayScope
  deleteAfterDays?: number
  listExclusions?: boolean
  cleanupLeftoverFolders?: boolean
  forceSeerr?: boolean
  forceOmbi?: boolean
  type: MediaItemType
  arrAction: number
  media: ICollectionMedia[]
  manualCollection: boolean
  manualCollectionName: string
  addDate: Date
  handledMediaAmount: number
  lastDurationInSeconds: number
  keepLogsForMonths: number
  tautulliWatchedPercentOverride?: number
  radarrSettingsId?: number
  sonarrSettingsId?: number
  sportarrSettingsId?: number
  radarrQualityProfileId?: number
  sonarrQualityProfileId?: number
  sportarrQualityProfileId?: number
  tagInArr?: boolean
  keepInMaintainerrOnly?: boolean
  additionalArrSettingsIds?: number[] | null
  sortTitle?: string
  mediaServerSort?: MediaServerCollectionSort | null
  totalSizeBytes?: number | null
  mediaCount?: number
}

export interface ICollectionMedia {
  id: number
  collectionId: number
  mediaServerId: string
  tmdbId?: number
  tvdbId?: number
  addDate: Date
  image_path?: string
  isManual?: boolean
  includedByRule?: boolean | null
  manualMembershipSource?: 'legacy' | 'local' | 'shared' | 'automatic' | null
  collection: ICollection
  /** Server-agnostic media metadata */
  mediaData?: MediaItem
}
