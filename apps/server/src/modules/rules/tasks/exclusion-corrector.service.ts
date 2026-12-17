import { MediaItemType } from '@maintainerr/contracts';
import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { readItemPresence } from '../../api/media-server/item-presence.util';
import { MediaServerFactory } from '../../api/media-server/media-server.factory';
import { Collection } from '../../collections/entities/collection.entities';
import { MaintainerrLogger } from '../../logging/logs.service';
import { SettingsOperationsService } from '../../settings/settings-operations.service';
import { Exclusion } from '../entities/exclusion.entities';
import { RuleGroup } from '../entities/rule-group.entities';
import {
  libraryOfItem,
  mergeExclusionIdentity,
  sameIdentity,
} from '../helpers/exclusion-identity.helper';
import { RulesService } from '../rules.service';

/**
 * Map of legacy integer-as-string type values to MediaItemType strings.
 * Used during migration from Plex-only (integer enums) to multi-server (string types).
 */
const LEGACY_INT_TO_MEDIA_TYPE: Record<string, MediaItemType> = {
  '1': 'movie',
  '2': 'show',
  '3': 'season',
  '4': 'episode',
};

@Injectable()
export class ExclusionTypeCorrectorService
  implements OnModuleInit, OnApplicationBootstrap
{
  constructor(
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly settingsOperationsService: SettingsOperationsService,
    private readonly rulesService: RulesService,
    @InjectRepository(Exclusion)
    private readonly exclusionRepo: Repository<Exclusion>,
    @InjectRepository(Collection)
    private readonly collectionRepo: Repository<Collection>,
    @InjectRepository(RuleGroup)
    private readonly ruleGroupRepo: Repository<RuleGroup>,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(ExclusionTypeCorrectorService.name);
  }

  async onModuleInit() {
    try {
      // Convert integer-as-string types to MediaItemType strings.
      // This MUST complete before the app accepts requests to prevent
      // the collection-clearing race condition (Bug #2358).
      await this.convertLegacyIntegerTypes();
    } catch (error) {
      this.logger.warn('Exclusion type corrections failed');
      this.logger.debug(error);
    }
  }

  // Not in onModuleInit: AppModule loads the settings in its own init, which
  // runs after this module's, so setup read as incomplete and these reads
  // never ran.
  async onApplicationBootstrap() {
    try {
      // Backfill null exclusion types by fetching metadata from the media server.
      // Only runs work when there are exclusions with null types (typically once
      // after migration). Subsequent startups return immediately.
      const isSetup = await this.settingsOperationsService.testSetup();
      if (isSetup) {
        await this.correctExclusionTypes();
        await this.backfillExclusionIdentity();
      }
    } catch (error) {
      this.logger.warn('Exclusion type corrections failed');
      this.logger.debug(error);
    }
  }

  /**
   * Converts legacy integer-as-string type values to proper MediaItemType strings.
   * After SQLite migration, integer values (1,2,3,4) become strings ('1','2','3','4')
   * instead of the expected ('movie','show','season','episode').
   * This covers exclusion.type, collection.type, and rule_group.dataType.
   */
  private async convertLegacyIntegerTypes() {
    // Convert exclusion types
    const exclusionsWithLegacyType = await this.exclusionRepo
      .createQueryBuilder('exclusion')
      .where('exclusion.type IN (:...types)', {
        types: Object.keys(LEGACY_INT_TO_MEDIA_TYPE),
      })
      .getMany();

    if (exclusionsWithLegacyType.length > 0) {
      this.logger.log(
        `Converting ${exclusionsWithLegacyType.length} exclusion(s) from legacy integer types`,
      );
      for (const exclusion of exclusionsWithLegacyType) {
        const mapped =
          LEGACY_INT_TO_MEDIA_TYPE[exclusion.type as unknown as string];
        if (mapped) exclusion.type = mapped;
      }
      await this.exclusionRepo.save(exclusionsWithLegacyType);
    }

    // Convert collection types
    const collectionsWithLegacyType = await this.collectionRepo
      .createQueryBuilder('collection')
      .where('collection.type IN (:...types)', {
        types: Object.keys(LEGACY_INT_TO_MEDIA_TYPE),
      })
      .getMany();

    if (collectionsWithLegacyType.length > 0) {
      this.logger.log(
        `Converting ${collectionsWithLegacyType.length} collection(s) from legacy integer types`,
      );
      for (const collection of collectionsWithLegacyType) {
        const mapped =
          LEGACY_INT_TO_MEDIA_TYPE[collection.type as unknown as string];
        if (mapped) collection.type = mapped;
      }
      await this.collectionRepo.save(collectionsWithLegacyType);
    }

    // Convert rule_group dataType
    const ruleGroupsWithLegacyType = await this.ruleGroupRepo
      .createQueryBuilder('rule_group')
      .where('rule_group.dataType IN (:...types)', {
        types: Object.keys(LEGACY_INT_TO_MEDIA_TYPE),
      })
      .getMany();

    if (ruleGroupsWithLegacyType.length > 0) {
      this.logger.log(
        `Converting ${ruleGroupsWithLegacyType.length} rule group(s) from legacy integer dataType`,
      );
      for (const ruleGroup of ruleGroupsWithLegacyType) {
        const mapped =
          LEGACY_INT_TO_MEDIA_TYPE[ruleGroup.dataType as unknown as string];
        if (mapped) ruleGroup.dataType = mapped;
      }
      await this.ruleGroupRepo.save(ruleGroupsWithLegacyType);
    }
  }

  private async correctExclusionTypes() {
    // get all exclusions without a type
    const exclusionsWithoutType = await this.exclusionRepo
      .createQueryBuilder('exclusion')
      .where('type is null')
      .getMany();

    if (exclusionsWithoutType.length === 0) {
      return;
    }

    this.logger.log(
      `Backfilling type for ${exclusionsWithoutType.length} exclusion(s) from media server metadata - this may take a moment on first run`,
    );

    // A movie rule group's rows are movies, whether the server still has the
    // item or not: a gone one stays, listed as missing for the user to
    // remove, as a typed one does (#4255).
    const movieGroupIds = new Set(
      (await this.ruleGroupRepo.find({ where: { dataType: 'movie' } })).map(
        ({ id }) => id,
      ),
    );
    const corrected = exclusionsWithoutType.filter((el) =>
      movieGroupIds.has(el.ruleGroupId),
    );
    for (const el of corrected) {
      el.type = 'movie';
    }
    const others = exclusionsWithoutType.filter(
      (el) => !movieGroupIds.has(el.ruleGroupId),
    );

    const mediaServer = await this.mediaServerFactory.getService();

    // Neither typed nor confirmed gone: the row stays untyped and the next
    // startup retries it.
    const { found, missing } = await readItemPresence(
      mediaServer,
      others.map((el) => el.mediaServerId),
      (error) => this.logger.debug(error),
    );

    for (const el of others) {
      const metaData = found.get(el.mediaServerId);
      if (metaData) {
        el.type = metaData.type;
        corrected.push(el);
      } else if (missing.has(el.mediaServerId)) {
        await this.rulesService.removeExclusion(el.id);
      }
    }

    // Save only the rows that received a type: saving the full list would
    // re-insert the exclusions removed above.
    await this.exclusionRepo.save(corrected);

    this.logger.log('Exclusion type backfill complete');
  }

  /**
   * Completes what a movie exclusion records about its movie (#4255), so the
   * movie is found again under a new id: rows written before that, and rows
   * whose movie had no ids yet. Only a row whose item the server answers for
   * is filled, and none is removed: a gone one stays for the rule run.
   */
  private async backfillExclusionIdentity() {
    const exclusions = await this.exclusionRepo.find({
      where: [
        { type: 'movie', tmdbId: IsNull(), tvdbId: IsNull() },
        { type: 'movie', path: IsNull() },
      ],
    });
    if (exclusions.length === 0) {
      return;
    }

    const mediaServer = await this.mediaServerFactory.getService();
    const items = new Map(
      (
        await mediaServer.getMetadataBatch(
          exclusions.map((exclusion) => exclusion.mediaServerId),
        )
      ).map((item) => [item.id, item]),
    );

    // The library is optional, as the first rule run that lists the item
    // records it: an unread list must not keep the ids from being recorded.
    const libraries = await mediaServer
      .getLibraries()
      .catch((error: unknown) => {
        this.logger.debug(error);
        return [];
      });
    const filled: Exclusion[] = [];
    for (const exclusion of exclusions) {
      const item = items.get(exclusion.mediaServerId);
      if (!item) {
        continue;
      }
      const identity = mergeExclusionIdentity(exclusion, item);
      const libraryId =
        exclusion.libraryId == null && libraryOfItem(item, libraries);
      if (!sameIdentity(exclusion, identity) || libraryId) {
        filled.push(
          Object.assign(exclusion, identity, libraryId ? { libraryId } : {}),
        );
      }
    }
    if (filled.length > 0) {
      await this.exclusionRepo.save(filled);
      this.logger.log(
        `Recorded provider ids for ${filled.length} movie exclusion(s)`,
      );
    }
  }
}
