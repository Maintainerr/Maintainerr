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

  // The item's own provider ids and path, as the media server reported them.
  // They find a movie again when the server gives it a new id (#4255).
  @Column({ type: 'integer', nullable: true })
  tmdbId: number | null;

  @Column({ type: 'integer', nullable: true })
  tvdbId: number | null;

  @Column({ type: 'varchar', nullable: true })
  path: string | null;

  // The library the item is in: as the media server names it when that is
  // known, else as a rule run last listed it. A copy in another library can
  // share its folder, so only this library's run may move the row.
  @Column({ type: 'varchar', nullable: true })
  libraryId: string | null;

  mediaData: MediaItemWithParent;
}
