import { PlexActor, PlexGenre, PlexRating } from './library.interfaces';

export interface PlexMetadata {
  ratingKey: string;
  parentRatingKey?: string;
  guid: string;
  type: 'movie' | 'show' | 'season' | 'episode' | 'collection';
  title: string;
  summary?: string;
  year?: number;
  studio?: string;
  Guid: {
    id: string;
  }[];
  Children?: {
    size: 12;
    Metadata: PlexMetadata[];
  };
  index: number;
  parentIndex?: number;
  Collection?: { tag: string }[];
  leafCount: number;
  grandparentRatingKey?: string;
  viewedLeafCount: number;
  addedAt: number;
  updatedAt: number;
  viewCount?: number;
  lastViewedAt?: number;
  media: Media[];
  parentData?: PlexMetadata;
  Label?: { tag: string }[];
  rating?: number;
  audienceRating?: number;
  userRating?: number;
  Role?: PlexActor[];
  originallyAvailableAt: string;
  Media: Media[];
  // A show's folder(s); only the single-item read carries it.
  Location?: { path: string }[];
  Genre?: PlexGenre[];
  parentTitle?: string;
  grandparentTitle?: string;
  Rating?: PlexRating[];
  contentRating?: string;
  // /library/metadata/{id} and /search carry these; a child listing does not.
  librarySectionID?: number;
  librarySectionTitle?: string;
  deletedAt?: number;
}

export interface PlexMediaPart {
  id: number;
  size: number;
  container: string;
  file?: string;
}

export interface Media {
  id: number;
  duration: number;
  bitrate: number;
  width: number;
  height: number;
  aspectRatio: number;
  audioChannels: number;
  audioCodec: string;
  videoCodec: string;
  videoResolution: string;
  container: string;
  videoFrameRate: string;
  videoProfile: string;
  Part?: PlexMediaPart[];
}
export interface PlexMetadataResponse {
  MediaContainer: {
    Metadata: PlexMetadata[];
    size?: number;
    totalSize?: number;
  };
}
