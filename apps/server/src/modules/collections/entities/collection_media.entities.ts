import { MediaItemWithParent } from '@maintainerr/contracts';
import {
  BeforeInsert,
  BeforeUpdate,
  Column,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Collection } from './collection.entities';

export enum CollectionMediaManualMembershipSource {
  LEGACY = 'legacy',
  LOCAL = 'local',
  SHARED = 'shared',
  /** By nobody: an automatic group's rule put it into the shared collection. */
  AUTOMATIC = 'automatic',
}

@Entity()
@Index('idx_collection_media_collection_id', ['collectionId'])
export class CollectionMedia {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  collectionId: number;

  @Column()
  mediaServerId: string;

  @Column({ nullable: true })
  tmdbId?: number;

  @Column({ nullable: true })
  tvdbId?: number;

  @Column()
  addDate: Date;

  @Column({ nullable: true })
  image_path?: string;

  @Column({ default: false, nullable: true })
  isManual: boolean;

  @Column({ nullable: true, default: null })
  includedByRule: boolean | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  manualMembershipSource: CollectionMediaManualMembershipSource | null;

  @Column({ type: 'bigint', nullable: true, default: null })
  sizeBytes: number | null;

  @Column({ default: false })
  ruleEvaluationFailed: boolean;

  @BeforeInsert()
  @BeforeUpdate()
  syncLegacyManualFlag(): void {
    this.isManual = this.manualMembershipSource != null;
  }

  @ManyToOne(() => Collection, (collection) => collection.collectionMedia, {
    onDelete: 'CASCADE',
  })
  collection: Relation<Collection>;
}

export const hasCollectionMediaRuleMembership = (
  collectionMedia: Pick<
    CollectionMedia,
    'isManual' | 'includedByRule' | 'manualMembershipSource'
  >,
): boolean => collectionMedia.includedByRule ?? !collectionMedia.isManual;

export const hasCollectionMediaManualMembership = (
  collectionMedia: Pick<CollectionMedia, 'isManual' | 'manualMembershipSource'>,
): boolean =>
  collectionMedia.manualMembershipSource != null || collectionMedia.isManual;

export const isCollectionMediaAutomatic = (
  collectionMedia: Pick<CollectionMedia, 'manualMembershipSource'>,
): boolean =>
  collectionMedia.manualMembershipSource ===
  CollectionMediaManualMembershipSource.AUTOMATIC;

export const isCollectionMediaAddedByHand = (
  collectionMedia: Pick<CollectionMedia, 'isManual' | 'manualMembershipSource'>,
): boolean =>
  hasCollectionMediaManualMembership(collectionMedia) &&
  !isCollectionMediaAutomatic(collectionMedia);

/** Whether the collection handles the item, and does not only list it. */
export const hasCollectionMediaOwnMembership = (
  collectionMedia: CollectionMedia,
): boolean =>
  hasCollectionMediaRuleMembership(collectionMedia) ||
  isCollectionMediaAddedByHand(collectionMedia);

/**
 * Collection media with server-agnostic metadata.
 */
export class CollectionMediaWithMetadata extends CollectionMedia {
  mediaData: MediaItemWithParent;
}
