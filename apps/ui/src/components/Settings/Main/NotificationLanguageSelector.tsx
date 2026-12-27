import { Trans } from '@lingui/react/macro'
import { use } from 'react'
import { UseFormRegisterReturn } from 'react-hook-form'
import LocaleContext from '../../../contexts/locale-context'
import { Select } from '../../Forms/Select'

/**
 * Separate from the display language on purpose: that one is a per-browser
 * preference, while notifications are written once by the server for everyone.
 */
const NotificationLanguageSelector = ({
  field,
}: {
  field: UseFormRegisterReturn<'notificationLocale'>
}) => {
  const { available } = use(LocaleContext)

  return (
    <div className="form-row">
      <label htmlFor="notification-locale" className="text-label">
        <Trans>Notification language</Trans>
      </label>
      <div className="form-input">
        <div className="form-input-field">
          <Select id="notification-locale" {...field}>
            {Object.entries(available).map(([code, name]) => (
              <option key={code} value={code} lang={code}>
                {name}
              </option>
            ))}
          </Select>
        </div>
        <p className="sm-description">
          <Trans>
            Language of the messages sent to your notification agents, for
            everyone who gets them. Untranslated text falls back to English.
          </Trans>
        </p>
      </div>
    </div>
  )
}

export default NotificationLanguageSelector
