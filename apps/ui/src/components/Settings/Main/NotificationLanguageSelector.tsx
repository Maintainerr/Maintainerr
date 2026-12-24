import { Trans } from '@lingui/react/macro'
import { UseFormRegisterReturn } from 'react-hook-form'
import { Select } from '../../Forms/Select'

// Languages the server has notification texts for. Keep in step with the
// catalogs in apps/server/src/modules/notifications/notification-messages.ts;
// any other value falls back to English there.
export const NOTIFICATION_LOCALES: Record<string, string> = {
  en: 'English',
  fr: 'Français',
}

export const toNotificationLocale = (value: string | undefined): string => {
  const base = value?.trim().toLowerCase().split('-')[0] ?? ''
  return Object.hasOwn(NOTIFICATION_LOCALES, base) ? base : 'en'
}

/**
 * Separate from the display language on purpose: that one is a per-browser
 * preference, while notifications are written once by the server for everyone.
 */
const NotificationLanguageSelector = ({
  field,
}: {
  field: UseFormRegisterReturn<'notificationLocale'>
}) => (
  <div className="form-row">
    <label htmlFor="notification-locale" className="text-label">
      <Trans>Notification language</Trans>
    </label>
    <div className="form-input">
      <div className="form-input-field">
        <Select id="notification-locale" {...field}>
          {Object.entries(NOTIFICATION_LOCALES).map(([code, name]) => (
            <option key={code} value={code} lang={code}>
              {name}
            </option>
          ))}
        </Select>
      </div>
      <p className="sm-description">
        <Trans>
          Language of the messages sent to your notification agents. Applies to
          every user.
        </Trans>
      </p>
    </div>
  </div>
)

export default NotificationLanguageSelector
