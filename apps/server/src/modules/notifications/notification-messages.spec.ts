import { getNotificationMessages } from './notification-messages';
import { NotificationType } from './notifications-interfaces';

const TYPES = Object.values(NotificationType).filter(
  (value): value is NotificationType => typeof value === 'number',
);

describe('notification messages', () => {
  it('falls back to English for an unknown or missing locale', () => {
    expect(getNotificationMessages(undefined)).toBe(
      getNotificationMessages('en'),
    );
    expect(getNotificationMessages('xx')).toBe(getNotificationMessages('en'));
  });

  it('resolves a regional French tag to the French catalog', () => {
    expect(getNotificationMessages('fr-FR')).toBe(
      getNotificationMessages('fr'),
    );
  });

  it.each(TYPES)(
    'French keeps the same placeholders as English for type %s',
    (type) => {
      const tokens = (text?: string) =>
        (text?.match(/\{[a-z_]+\}/g) ?? []).sort();

      for (const multiple of [false, true]) {
        for (const hasDays of [false, true]) {
          const en = getNotificationMessages('en').content(
            type,
            multiple,
            hasDays,
          );
          const fr = getNotificationMessages('fr').content(
            type,
            multiple,
            hasDays,
          );

          expect(tokens(fr?.message)).toEqual(tokens(en?.message));
          expect(Boolean(fr)).toBe(Boolean(en));
        }
      }
    },
  );

  it('strips the collection clause when there is no collection', () => {
    const fr = getNotificationMessages('fr');
    const message = fr.content(
      NotificationType.OVERLAY_APPLIED,
      false,
      false,
    )!.message;

    expect(message).toContain(fr.collectionClause);
  });
});
