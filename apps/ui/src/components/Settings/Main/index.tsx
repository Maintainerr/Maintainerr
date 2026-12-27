import { DownloadIcon, RefreshIcon } from '@heroicons/react/solid'
import { Trans, useLingui } from '@lingui/react/macro'
import { use, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useSettingsOutletContext } from '..'
import { usePatchSettings } from '../../../api/settings'
import LocaleContext from '../../../contexts/locale-context'
import { isSupportedLocale, SOURCE_LOCALE } from '../../../i18n'
import GetApiHandler from '../../../utils/ApiHandler'
import Button from '../../Common/Button'
import DocsButton from '../../Common/DocsButton'
import PageControlRow from '../../Common/PageControlRow'
import SaveButton from '../../Common/SaveButton'
import { FieldJoin, Input } from '../../Forms/Input'
import {
  SettingsFeedbackAlert,
  useSettingsFeedback,
} from '../useSettingsFeedback'
import DatabaseBackupModal from './DatabaseBackupModal'
import LanguageSelector from './LanguageSelector'
import NotificationLanguageSelector from './NotificationLanguageSelector'

interface GeneralSettingsFormValues {
  applicationUrl: string
  apikey: string
  // Not part of the settings payload - applied on save, stored per browser.
  locale: string
  // Saved on the server: it decides the language of notification messages.
  notificationLocale: string
}

const MainSettings = () => {
  const { t } = useLingui()
  const [showDownloadModal, setShowDownloadModal] = useState(false)
  const { feedback, showUpdated, showUpdateError, showSuccess, clearError } =
    useSettingsFeedback({
      updated: t`General settings updated`,
      updateError: t`General settings could not be updated`,
    })
  const { settings } = useSettingsOutletContext()
  const { locale } = use(LocaleContext)

  const initialValues = useMemo<GeneralSettingsFormValues>(
    () => ({
      applicationUrl: settings.applicationUrl ?? '',
      apikey: settings.apikey ?? '',
      locale,
      // What the server falls back to as well.
      notificationLocale: isSupportedLocale(settings.locale)
        ? settings.locale
        : SOURCE_LOCALE,
    }),
    [settings.apikey, settings.applicationUrl, settings.locale, locale],
  )

  return (
    <>
      <title>{t`General settings - Maintainerr`}</title>
      <div className="h-full w-full">
        <div className="section mb-2 h-full w-full">
          <h3 className="heading">
            <Trans>General Settings</Trans>
          </h3>
          <p className="description">
            <Trans>Configure global settings</Trans>
          </p>
        </div>
        <SettingsFeedbackAlert feedback={feedback} />

        {showDownloadModal && (
          <DatabaseBackupModal
            onClose={() => setShowDownloadModal(false)}
            onDownloaded={() => showSuccess(t`Database backup downloaded`)}
          />
        )}

        <div className="section my-2">
          <MainSettingsForm
            initialValues={initialValues}
            onOpenBackup={() => setShowDownloadModal(true)}
            onClearError={clearError}
            onUpdated={showUpdated}
            onUpdateError={showUpdateError}
          />
        </div>
      </div>
    </>
  )
}

const MainSettingsForm = ({
  initialValues,
  onOpenBackup,
  onClearError,
  onUpdated,
  onUpdateError,
}: {
  initialValues: GeneralSettingsFormValues
  onOpenBackup: () => void
  onClearError: () => void
  onUpdated: () => void
  onUpdateError: () => void
}) => {
  const { t } = useLingui()
  const { mutateAsync: updateSettings, isPending } = usePatchSettings()
  const { setLocale } = use(LocaleContext)

  const {
    register,
    handleSubmit,
    reset,
    resetField,
    formState: { dirtyFields },
  } = useForm<GeneralSettingsFormValues>({
    // What is saved elsewhere shows up without losing what is entered here.
    values: initialValues,
    resetOptions: { keepDirtyValues: true },
  })

  // One save or new key at a time, to its very end: it puts the values it
  // started with back into the form.
  const [isBusy, setIsBusy] = useState(false)

  const submit = async (data: GeneralSettingsFormValues) => {
    onClearError()
    setIsBusy(true)

    // The locale rides along in the form so it follows the usual Save flow,
    // but it stays a browser preference: there are no user accounts, so a
    // server-wide value would let one person change what everyone else sees.
    const { locale, notificationLocale, ...settingsPayload } = data

    try {
      // Only when it was changed here: this form may have been open for a
      // while, and writing back an old value would undo a change made since.
      await updateSettings(
        dirtyFields.notificationLocale
          ? { ...settingsPayload, locale: notificationLocale }
          : settingsPayload,
      )
      await setLocale(locale)
      // Nothing is changed any more, so a later save sends no old language.
      reset(data, { keepDirtyValues: false })
      onUpdated()
    } catch {
      onUpdateError()
    } finally {
      setIsBusy(false)
    }
  }

  const regenerateApi = async () => {
    onClearError()
    setIsBusy(true)

    try {
      const key = await GetApiHandler<string>('/settings/api/generate')

      await updateSettings({
        apikey: key,
      })

      resetField('apikey', { defaultValue: key })

      onUpdated()
    } catch {
      onUpdateError()
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit(submit)}>
      <div className="form-row">
        <label htmlFor="hostname" className="text-label">
          <Trans>Hostname</Trans>
        </label>
        <div className="form-input">
          <div className="form-input-field">
            <Input
              id="hostname"
              type="text"
              {...register('applicationUrl', { onChange: onClearError })}
            />
          </div>
        </div>
      </div>

      <div className="form-row">
        <label htmlFor="api-key" className="text-label">
          <Trans>API key</Trans>
        </label>
        <div className="form-input">
          <div className="form-input-field">
            <FieldJoin>
              <Input
                id="api-key"
                type="text"
                join="left"
                {...register('apikey', { onChange: onClearError })}
              />
              <button
                type="button"
                aria-label={t`Regenerate API key`}
                disabled={isBusy}
                onClick={() => void regenerateApi()}
                className="input-action"
              >
                <RefreshIcon />
              </button>
            </FieldJoin>
          </div>
        </div>
      </div>

      <LanguageSelector field={register('locale')} />

      <NotificationLanguageSelector field={register('notificationLocale')} />

      <div className="actions mt-5 w-full">
        <PageControlRow
          className="mb-0"
          actions={
            <>
              <span className="flex rounded-md shadow-xs">
                <DocsButton />
              </span>
              <span className="flex rounded-md shadow-xs">
                <Button
                  buttonType="default"
                  type="button"
                  onClick={onOpenBackup}
                >
                  <DownloadIcon />
                  <span>
                    <Trans>Backup Database</Trans>
                  </span>
                </Button>
              </span>
            </>
          }
          controls={
            <span className="flex rounded-md shadow-xs sm:ml-auto">
              <SaveButton
                type="submit"
                disabled={isBusy}
                isPending={isPending}
              />
            </span>
          }
          controlsClassName="sm:w-auto"
        />
      </div>
    </form>
  )
}

export default MainSettings
