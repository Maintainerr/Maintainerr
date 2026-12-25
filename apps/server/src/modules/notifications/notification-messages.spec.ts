import { en } from './messages/en';
import { fr } from './messages/fr';
import { getNotificationMessages } from './notification-messages';

const tokens = (text: string) => (text.match(/\{[a-z_]+\}/g) ?? []).sort();

describe('notification messages', () => {
  it('keeps the same placeholders in French as in English', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect({ key, tokens: tokens(fr[key]) }).toEqual({
        key,
        tokens: tokens(en[key]),
      });
    }
  });

  it.each([
    ['fr', fr],
    ['FR', fr],
    ['fr-FR', fr],
    ['fr_FR', fr],
    ['xx', en],
    [undefined, en],
  ])('reads the stored language %s', (locale, catalog) => {
    expect(getNotificationMessages(locale).allCollections).toBe(
      catalog.allCollections,
    );
  });
});
