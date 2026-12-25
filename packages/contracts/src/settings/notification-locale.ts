/**
 * Languages the server can write notifications in, with the name each one is
 * shown under. Any other stored `locale` falls back to English. The server
 * keeps one text catalog per entry (apps/server/.../notifications/messages).
 */
export const NOTIFICATION_LOCALES = {
  en: 'English',
  fr: 'Français',
} as const

export type NotificationLocale = keyof typeof NOTIFICATION_LOCALES

/** `fr`, `fr-FR`, `fr_FR` and `FR` all resolve to `fr`; unknown values to `en`. */
export const toNotificationLocale = (
  value: string | null | undefined,
): NotificationLocale => {
  const trimmed = value?.trim().toLowerCase() ?? ''
  const separator = Math.max(trimmed.indexOf('-'), trimmed.indexOf('_'))
  const base = separator === -1 ? trimmed : trimmed.slice(0, separator)
  return Object.hasOwn(NOTIFICATION_LOCALES, base)
    ? (base as NotificationLocale)
    : 'en'
}
