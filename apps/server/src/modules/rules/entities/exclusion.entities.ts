import { MediaItemType, MediaItemWithParent } from '@maintainerr/contracts';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class Exclusion {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ nullable: true })
  mediaServerId: string;

  @Column({ nullable: true })
  ruleGroupId: number;

  @Column({ nullable: true })
  parent: string;

  @Column({ type: 'varchar', nullable: true }) // nullable because old exclusions don't have the type. They'll be added by a maintenance task
  type: MediaItemType | undefined;

  // A movie's TMDB id and file, as its media server reports them, so the
  // exclusion can follow the movie to a new item id (#4255).
  @Column({ type: 'integer', nullable: true })
  tmdbId: number | null;

  @Column({ type: 'varchar', nullable: true })
  path: string | null;

  mediaData: MediaItemWithParent;
}
