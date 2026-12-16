import { fireEvent, render, screen, waitFor } from '../../../test-utils/render'
import { DownloadClientType } from '@maintainerr/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DownloadClientSettings from './index'

const saveSettingsMock = vi.fn()
const deleteSettingsMock = vi.fn()
const testMock = vi.fn()
const showUpdated = vi.fn()
const showError = vi.fn()
const clear = vi.fn()
const clearError = vi.fn()

let downloadClientData: {
  download_client_type: DownloadClientType | null
  download_client_url: string
  download_client_username: string
  download_client_password: string
  download_client_api_key: string
  download_client_delete_data: boolean
  download_client_fallback_ratio: number
}
let arrServers: { id: number }[]

vi.mock('..', () => ({
  useSettingsOutletContext: () => ({ settings: { id: 1 } }),
}))

vi.mock('react-router-dom', async () => {
  const actual =
    await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    Navigate: ({ to }: { to: string }) => (
      <div data-testid="navigate" data-to={to} />
    ),
  }
})

vi.mock('../../../api/settings', () => ({
  useServarrSettings: () => ({ isSuccess: true, data: arrServers }),
  useDownloadClientSettings: () => ({ data: downloadClientData }),
  useTestDownloadClient: () => ({ mutateAsync: testMock, isPending: false }),
  useSaveDownloadClientSettings: () => ({
    mutateAsync: saveSettingsMock,
    isPending: false,
  }),
  useDeleteDownloadClientSettings: () => ({
    mutateAsync: deleteSettingsMock,
    isPending: false,
  }),
}))

vi.mock('../useSettingsFeedback', () => ({
  useSettingsFeedback: () => ({
    feedback: null,
    showUpdated,
    showError,
    clear,
    clearError,
  }),
}))

describe('DownloadClientSettings', () => {
  beforeEach(() => {
    saveSettingsMock.mockReset()
    deleteSettingsMock.mockReset()
    testMock.mockReset()
    showUpdated.mockReset()
    showError.mockReset()
    clear.mockReset()
    clearError.mockReset()
    downloadClientData = {
      download_client_type: DownloadClientType.QBITTORRENT,
      download_client_url: 'http://localhost:8080',
      download_client_username: 'admin',
      download_client_password: 'secret',
      download_client_api_key: '',
      download_client_delete_data: true,
      download_client_fallback_ratio: 0.5,
    }
    arrServers = [{ id: 1 }]
  })

  it('sends the page to the services hub without a Radarr, Sonarr or Sportarr server', () => {
    arrServers = []

    render(<DownloadClientSettings />)

    expect(screen.getByTestId('navigate').getAttribute('data-to')).toBe(
      '/services',
    )
  })

  it('saves the connection settings as a contract payload', async () => {
    saveSettingsMock.mockResolvedValue({ status: 'OK', code: 1 })

    render(<DownloadClientSettings />)

    fireEvent.click(await screen.findByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(saveSettingsMock).toHaveBeenCalledWith({
        download_client_type: DownloadClientType.QBITTORRENT,
        download_client_url: 'http://localhost:8080',
        download_client_username: 'admin',
        download_client_password: 'secret',
        // Password mode mirrors the selector: the stored key is cleared.
        download_client_api_key: '',
        download_client_delete_data: true,
        download_client_fallback_ratio: 0.5,
      })
    })
    expect(showUpdated).toHaveBeenCalled()
  })

  it('surfaces backend save failures instead of showing success', async () => {
    saveSettingsMock.mockRejectedValue(
      new Error('Download client settings could not be updated'),
    )

    render(<DownloadClientSettings />)

    fireEvent.click(await screen.findByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(showError).toHaveBeenCalledWith(
        'Download client settings could not be updated',
      )
    })
    expect(showUpdated).not.toHaveBeenCalled()
  })

  it('deletes the integration when the URL is cleared', async () => {
    downloadClientData = {
      download_client_type: DownloadClientType.QBITTORRENT,
      download_client_url: '',
      download_client_username: '',
      download_client_password: '',
      download_client_api_key: '',
      download_client_delete_data: true,
      download_client_fallback_ratio: 0.5,
    }
    deleteSettingsMock.mockResolvedValue({ status: 'OK', code: 1 })

    render(<DownloadClientSettings />)

    fireEvent.click(await screen.findByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(deleteSettingsMock).toHaveBeenCalled()
    })
    expect(saveSettingsMock).not.toHaveBeenCalled()
  })

  it('tests the connection and keeps the success through an unchanged base path', async () => {
    testMock.mockResolvedValue({ status: 'OK', code: 1, message: 'v4.6.0' })

    render(<DownloadClientSettings />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Test Connection' }),
    )

    await waitFor(() => {
      expect(testMock).toHaveBeenCalledWith(
        expect.objectContaining({
          download_client_url: 'http://localhost:8080',
        }),
      )
    })
    expect(await screen.findByText(/Success!/)).toBeTruthy()

    fireEvent.blur(screen.getByLabelText('Base Path'))
    expect(screen.getByText(/Success!/)).toBeTruthy()
  })

  it('clears the URL when the client changes and restores it for the saved client', async () => {
    render(<DownloadClientSettings />)

    const clientSelect = await screen.findByLabelText('Client *')
    const urlInput = screen.getByLabelText(/^URL \*/) as HTMLInputElement
    expect(urlInput.value).toBe('http://localhost:8080')

    fireEvent.change(clientSelect, {
      target: { value: DownloadClientType.TRANSMISSION },
    })
    expect(urlInput.value).toBe('')
    expect(
      screen.getByRole('button', { name: 'Test Connection' }),
    ).toHaveProperty('disabled', true)

    fireEvent.change(clientSelect, {
      target: { value: DownloadClientType.QBITTORRENT },
    })
    expect(urlInput.value).toBe('http://localhost:8080')
  })

  it('saves Transmission as the selected client', async () => {
    saveSettingsMock.mockResolvedValue({ status: 'OK', code: 1 })

    render(<DownloadClientSettings />)

    fireEvent.change(await screen.findByLabelText('Client *'), {
      target: { value: DownloadClientType.TRANSMISSION },
    })
    fireEvent.change(screen.getByLabelText(/^URL \*/), {
      target: { value: 'http://localhost:9091/transmission/rpc' },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(saveSettingsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          download_client_type: DownloadClientType.TRANSMISSION,
          download_client_url: 'http://localhost:9091/transmission/rpc',
        }),
      )
    })
  })

  it('selects key auth for a saved API key, hides the credentials and saves the key back', async () => {
    downloadClientData = {
      download_client_type: DownloadClientType.QBITTORRENT,
      download_client_url: 'http://localhost:8080',
      download_client_username: 'admin',
      download_client_password: 'secret',
      download_client_api_key: 'qbt_savedkey',
      download_client_delete_data: true,
      download_client_fallback_ratio: 0.5,
    }
    saveSettingsMock.mockResolvedValue({ status: 'OK', code: 1 })

    render(<DownloadClientSettings />)

    const authSelect = (await screen.findByLabelText(
      'Authentication',
    )) as HTMLSelectElement
    expect(authSelect.value).toBe('apikey')
    expect(screen.queryByLabelText('Username')).toBeNull()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe(
      'qbt_savedkey',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(saveSettingsMock).toHaveBeenCalledWith({
        download_client_type: DownloadClientType.QBITTORRENT,
        download_client_url: 'http://localhost:8080',
        // Inert while key auth is selected, but preserved for switching back.
        download_client_username: 'admin',
        download_client_password: 'secret',
        download_client_api_key: 'qbt_savedkey',
        download_client_delete_data: true,
        download_client_fallback_ratio: 0.5,
      })
    })
  })

  it('clears the stored key when the method switches back to username and password', async () => {
    downloadClientData = {
      download_client_type: DownloadClientType.QBITTORRENT,
      download_client_url: 'http://localhost:8080',
      download_client_username: 'admin',
      download_client_password: 'secret',
      download_client_api_key: 'qbt_savedkey',
      download_client_delete_data: true,
      download_client_fallback_ratio: 0.5,
    }
    saveSettingsMock.mockResolvedValue({ status: 'OK', code: 1 })

    render(<DownloadClientSettings />)

    fireEvent.change(await screen.findByLabelText('Authentication'), {
      target: { value: 'password' },
    })
    expect(screen.getByLabelText('Username')).toBeTruthy()
    expect(screen.queryByLabelText('API key')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(saveSettingsMock).toHaveBeenCalledWith(
        expect.objectContaining({ download_client_api_key: '' }),
      )
    })
  })

  it('refuses to save key auth without a key', async () => {
    saveSettingsMock.mockResolvedValue({ status: 'OK', code: 1 })

    render(<DownloadClientSettings />)

    fireEvent.change(await screen.findByLabelText('Authentication'), {
      target: { value: 'apikey' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(screen.getByText('Enter an API key')).toBeTruthy()
    })
    expect(saveSettingsMock).not.toHaveBeenCalled()
  })

  it('hides the authentication selector and key field for Transmission', async () => {
    render(<DownloadClientSettings />)

    fireEvent.change(await screen.findByLabelText('Client *'), {
      target: { value: DownloadClientType.TRANSMISSION },
    })

    expect(screen.queryByLabelText('Authentication')).toBeNull()
    expect(screen.queryByLabelText('API key')).toBeNull()
    expect(screen.getByLabelText('Username')).toBeTruthy()
  })
  it('starts with no client selected, refuses to test without one and keeps the typed URL', async () => {
    downloadClientData = {
      download_client_type: null,
      download_client_url: '',
      download_client_username: '',
      download_client_password: '',
      download_client_api_key: '',
      download_client_delete_data: true,
      download_client_fallback_ratio: 0.5,
    }

    render(<DownloadClientSettings />)

    const clientSelect = (await screen.findByLabelText(
      'Client *',
    )) as HTMLSelectElement
    expect(clientSelect.value).toBe('')

    fireEvent.change(screen.getByLabelText(/^URL \*/), {
      target: { value: 'http://localhost:8080' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Test Connection' }))

    await waitFor(() => {
      expect(clientSelect.getAttribute('aria-invalid')).toBe('true')
    })
    expect(testMock).not.toHaveBeenCalled()

    // Arrow keys reach the second client through the first.
    for (const client of [
      DownloadClientType.QBITTORRENT,
      DownloadClientType.TRANSMISSION,
    ]) {
      fireEvent.change(clientSelect, { target: { value: client } })
    }
    expect(clientSelect.getAttribute('aria-invalid')).toBe('false')
    expect(screen.getByLabelText(/^URL \*/)).toHaveProperty(
      'value',
      'http://localhost:8080',
    )
  })
})
