import { fireEvent, render, screen, waitFor } from '../../../test-utils/render'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LocaleContext from '../../../contexts/locale-context'
import GetApiHandler from '../../../utils/ApiHandler'
import MainSettings from './index'

const updateSettings = vi.fn()
const setLocale = vi.fn()

let updateSettingsPending = false
let currentSettings: Record<string, string> = {
  applicationUrl: 'http://maintainerr.local',
  apikey: 'saved-api-key',
  media_server_type: 'plex',
}

vi.mock('../../../api/settings', () => ({
  usePatchSettings: () => ({
    mutateAsync: updateSettings,
    isPending: updateSettingsPending,
  }),
}))

vi.mock('..', () => ({
  useSettingsOutletContext: () => ({
    settings: currentSettings,
  }),
}))

vi.mock('../../../utils/ApiHandler', () => ({
  default: vi.fn(),
}))

vi.mock('../../Common/DocsButton', () => ({
  default: () => <button type="button">Docs</button>,
}))

vi.mock('./DatabaseBackupModal', () => ({
  default: () => <div>Backup Modal</div>,
}))

describe('MainSettings', () => {
  const getApiHandlerMock = vi.mocked(GetApiHandler)

  beforeEach(() => {
    updateSettingsPending = false
    updateSettings.mockReset()
    setLocale.mockReset()
    getApiHandlerMock.mockReset()
    getApiHandlerMock.mockResolvedValue('generated-api-key' as never)
    currentSettings = {
      applicationUrl: 'http://maintainerr.local',
      apikey: 'saved-api-key',
      media_server_type: 'plex',
    }
  })

  it('saves cleared general settings values as a reset', () => {
    render(<MainSettings />)

    fireEvent.change(screen.getByLabelText('Hostname'), {
      target: { value: '' },
    })
    fireEvent.change(screen.getByLabelText('API key'), {
      target: { value: '' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    return waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({
        applicationUrl: '',
        apikey: '',
      })
    })
  })

  it('saves the notification language only when it was changed', async () => {
    render(<MainSettings />)

    fireEvent.change(screen.getByLabelText('Notification language'), {
      target: { value: 'fr' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({
        applicationUrl: 'http://maintainerr.local',
        apikey: 'saved-api-key',
        locale: 'fr',
      })
    })

    // Not again with the next change: it may be another one by then.
    await screen.findByText('General settings updated')
    updateSettings.mockClear()
    fireEvent.change(screen.getByLabelText('Hostname'), {
      target: { value: 'http://changed' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({
        applicationUrl: 'http://changed',
        apikey: 'saved-api-key',
      })
    })
  })

  it.each([
    ['fr', 'fr'],
    ['fr_FR', 'en'],
  ])(
    'shows the notification language %s, saved elsewhere, as %s',
    (locale, shown) => {
      const { rerender } = render(<MainSettings />)
      const hostname = screen.getByLabelText('Hostname') as HTMLInputElement
      fireEvent.change(hostname, { target: { value: 'http://typed' } })

      currentSettings = { ...currentSettings, locale }
      rerender(<MainSettings />)

      expect(hostname.value).toBe('http://typed')
      expect(hostname.isConnected).toBe(true)

      expect(
        (screen.getByLabelText('Notification language') as HTMLSelectElement)
          .value,
      ).toBe(shown)
    },
  )

  it('keeps the display language when the settings are back before it is loaded', async () => {
    const { rerender } = render(<MainSettings />)
    updateSettings.mockImplementation(async () => {
      currentSettings = { ...currentSettings, locale: 'fr' }
      rerender(<MainSettings />)
    })

    for (const language of ['Display language', 'Notification language']) {
      fireEvent.change(screen.getByLabelText(language), {
        target: { value: 'fr' },
      })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await screen.findByText('General settings updated')
    expect(
      (screen.getByLabelText('Display language') as HTMLSelectElement).value,
    ).toBe('fr')
  })

  // Each puts the values it started with back into the form at its end.
  it.each<[string, string, () => ReturnType<typeof vi.fn>]>([
    ['the save', 'Save Changes', () => updateSettings],
    ['the display language after it', 'Save Changes', () => setLocale],
    ['a new API key', 'Regenerate API key', () => getApiHandlerMock],
  ])('takes no other change while waiting for %s', async (_, pressed, held) => {
    let finish: () => void
    held().mockReturnValue(new Promise<never>((_, reject) => (finish = reject)))
    render(
      <LocaleContext
        value={{ locale: 'en', setLocale, available: { en: 'English' } }}
      >
        <MainSettings />
      </LocaleContext>,
    )
    const disabled = () =>
      ['Save Changes', 'Regenerate API key'].map(
        (name) =>
          screen.getByRole<HTMLButtonElement>('button', { name }).disabled,
      )

    fireEvent.click(screen.getByRole('button', { name: pressed }))
    await waitFor(() => expect(held()).toHaveBeenCalled())
    expect(disabled()).toEqual([true, true])

    finish!()
    await waitFor(() => expect(disabled()).toEqual([false, false]))
  })

  it('keeps unsaved changes after regenerating the API key', async () => {
    const { rerender } = render(<MainSettings />)
    updateSettings.mockImplementation(async (saved: object) => {
      currentSettings = { ...currentSettings, ...saved }
    })
    fireEvent.change(screen.getByLabelText('Hostname'), {
      target: { value: 'http://maintainerr.internal' },
    })
    fireEvent.change(screen.getByLabelText('Notification language'), {
      target: { value: 'fr' },
    })
    fireEvent.change(screen.getByLabelText('API key'), {
      target: { value: 'typed-api-key' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate API key' }))
    await screen.findByText('General settings updated')
    expect(updateSettings).toHaveBeenLastCalledWith({
      apikey: 'generated-api-key',
    })
    rerender(<MainSettings />)
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(updateSettings).toHaveBeenLastCalledWith({
        applicationUrl: 'http://maintainerr.internal',
        apikey: 'generated-api-key',
        locale: 'fr',
      })
    })
  })
})
