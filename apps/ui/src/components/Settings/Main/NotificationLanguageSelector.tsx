import { NOTIFICATION_LOCALES } from '@maintainerr/contracts'
import { Trans } from '@lingui/react/macro'
import { UseFormRegisterReturn } from 'react-hook-form'
import { Select } from '../../Forms/Select'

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
