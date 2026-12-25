import {
  type NotificationLocale,
  toNotificationLocale,
} from '@maintainerr/contracts';
import { en, type NotificationMessageKey } from './messages/en';
import { fr } from './messages/fr';
import { NotificationType } from './notifications-interfaces';

/**
 * Notification texts follow the server-side `locale` setting, not the
 * per-browser UI language. The texts live in one catalog per language under
 * ./messages (English is the source); this file only decides which entry a
 * notification uses and fills in the fragments.
 */
const CATALOGS: Record<
  NotificationLocale,
  Record<NotificationMessageKey, string>
> = { en, fr };

type MessageName = {
  [Key in NotificationMessageKey]: Key extends `${infer Name}.subject`
    ? Name
    : never;
}[NotificationMessageKey];

// One place decides which message a notification uses, for every language.
const MESSAGE_KEYS: Partial<
  Record<NotificationType, { single: MessageName; multiple?: MessageName }>
> = {
  [NotificationType.TEST_NOTIFICATION]: { single: 'testNotification' },
  [NotificationType.COLLECTION_HANDLING_FAILED]: {
    single: 'collectionHandlingFailed',
  },
  [NotificationType.RULE_HANDLING_FAILED]: { single: 'ruleHandlingFailed' },
  [NotificationType.MEDIA_ABOUT_TO_BE_HANDLED]: {
    single: 'mediaAboutToBeHandled',
    multiple: 'mediaAboutToBeHandledMultiple',
  },
  [NotificationType.MEDIA_ADDED_TO_COLLECTION]: {
    single: 'mediaAddedToCollection',
    multiple: 'mediaAddedToCollectionMultiple',
  },
  [NotificationType.MEDIA_REMOVED_FROM_COLLECTION]: {
    single: 'mediaRemovedFromCollection',
    multiple: 'mediaRemovedFromCollectionMultiple',
  },
  [NotificationType.MEDIA_HANDLED]: {
    single: 'mediaHandled',
    multiple: 'mediaHandledMultiple',
  },
  [NotificationType.OVERLAY_APPLIED]: {
    single: 'overlayApplied',
    multiple: 'overlayAppliedMultiple',
  },
  [NotificationType.OVERLAY_REVERTED]: {
    single: 'overlayReverted',
    multiple: 'overlayRevertedMultiple',
  },
  [NotificationType.UPDATE_AVAILABLE]: { single: 'updateAvailable' },
};

const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : token,
  );

export class NotificationMessages {
  private readonly catalog: Record<NotificationMessageKey, string>;
  private readonly plural: Intl.PluralRules;

  constructor(locale?: string) {
    const code = toNotificationLocale(locale);
    this.catalog = CATALOGS[code];
    this.plural = new Intl.PluralRules(code);
  }

  /** Subject and body of a notification; undefined for a type with none. */
  content(
    type: NotificationType,
    multiple: boolean,
  ): { subject: string; message: string } | undefined {
    const keys = MESSAGE_KEYS[type];
    const key = multiple ? keys?.multiple : keys?.single;
    if (!key) {
      return undefined;
    }

    return {
      subject: this.catalog[`${key}.subject`],
      message: this.catalog[`${key}.message`],
    };
  }

  /** Removed from a message when there is no collection to name. */
  get collectionClause(): string {
    return this.catalog.collectionClause;
  }

  get allCollections(): string {
    return this.catalog.allCollections;
  }

  releaseNotes(url: string): string {
    return fill(this.catalog.releaseNotes, { url });
  }

  days(count: number): string {
    return this.pluralized('days', count);
  }

  missingItems(count: number): string {
    return this.pluralized('missingItems', count);
  }

  requestedBy(names: string[]): string {
    return fill(this.catalog.requestedBy, { names: names.join(', ') });
  }

  season(show: string, season: number): string {
    return fill(this.catalog.season, { show, season });
  }

  episode(show: string, season: number, episode: number): string {
    return fill(this.catalog.episode, { show, season, episode });
  }

  private pluralized(base: 'days' | 'missingItems', count: number): string {
    const form = this.plural.select(count) === 'one' ? 'one' : 'other';
    return fill(this.catalog[`${base}.${form}`], { count });
  }
}

export const getNotificationMessages = (
  locale?: string,
): NotificationMessages => new NotificationMessages(locale);
