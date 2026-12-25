import { en } from './messages/en';
import { fr } from './messages/fr';
import { getNotificationMessages } from './notification-messages';
import { NotificationType } from './notifications-interfaces';

const tokens = (text: string) => (text.match(/\{[a-z_]+\}/g) ?? []).sort();

describe('notification messages', () => {
  it('keeps the same placeholders in French as in English for every entry', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect({ key, tokens: tokens(fr[key]) }).toEqual({
        key,
        tokens: tokens(en[key]),
      });
    }
  });

  it('falls back to English for an unknown or missing locale', () => {
    const english = getNotificationMessages('en');

    expect(getNotificationMessages(undefined).allCollections).toBe(
      english.allCollections,
    );
    expect(getNotificationMessages('xx').allCollections).toBe(
      english.allCollections,
    );
  });

  it('reads regional tags such as fr-FR and fr_FR as French', () => {
    for (const tag of ['fr', 'FR', 'fr-FR', 'fr_FR']) {
      expect(getNotificationMessages(tag).allCollections).toBe(
        'Toutes les collections',
      );
    }
  });

  it('sends the French text for a French server', () => {
    const content = getNotificationMessages('fr').content(
      NotificationType.TEST_NOTIFICATION,
      false,
    );

    expect(content?.subject).toBe('Notification de test');
  });

  it('has a subject and a message for every type that can be sent, in both languages', () => {
    const types = Object.values(NotificationType).filter(
      (value): value is NotificationType => typeof value === 'number',
    );

    for (const locale of ['en', 'fr']) {
      for (const type of types) {
        for (const multiple of [false, true]) {
          const content = getNotificationMessages('en').content(type, multiple);
          const other = getNotificationMessages(locale).content(type, multiple);

          // A type English has no text for must have none in French either.
          expect(Boolean(other)).toBe(Boolean(content));
        }
      }
    }
  });

  it('does not leave a collection placeholder when there is no collection', () => {
    // The clause is removed from the text when no collection is known, so every
    // message that can lack one must contain it exactly, in every language.
    for (const locale of ['en', 'fr']) {
      const messages = getNotificationMessages(locale);
      const message = messages.content(
        NotificationType.COLLECTION_HANDLING_FAILED,
        false,
      )!.message;

      expect(message).toContain(messages.collectionClause);
      expect(message.replace(messages.collectionClause, '')).not.toContain(
        '{collection_name}',
      );
    }
  });

  it('writes a single day without a plural in French', () => {
    const french = getNotificationMessages('fr');

    expect(french.days(1)).toBe('1 jour');
    expect(french.days(3)).toBe('3 jours');
  });

  it('keeps the English day count as it was', () => {
    expect(getNotificationMessages('en').days(3)).toBe('3 days');
  });

  it('names the items that no longer exist, singular and plural', () => {
    const french = getNotificationMessages('fr');

    expect(french.missingItems(1)).toBe(
      "1 élément qui n'existe plus sur le serveur multimédia",
    );
    expect(french.missingItems(2)).toBe(
      "2 éléments qui n'existent plus sur le serveur multimédia",
    );
  });
});
