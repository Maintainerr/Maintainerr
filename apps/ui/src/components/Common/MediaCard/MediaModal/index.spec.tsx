import {
  MediaServerType,
  type MediaItem,
  type MediaItemType,
  type ServarrMediaLink,
} from '@maintainerr/contracts'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  act,
  render as renderComponent,
  screen,
  waitFor,
} from '../../../../test-utils/render'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useMediaServerType } from '../../../../hooks/useMediaServerType'
import { createDeferred } from '../../../../test-utils/createDeferred'
import { createTestQueryClient } from '../../../../test-utils/queryClient'
import GetApiHandler from '../../../../utils/ApiHandler'
import { clearMaintainerrStatusDetailsCache } from '../maintainerrStatus'
import MediaModal from './index'

// The modal reads a metadata-provider description through TanStack Query, so
// every render (including rerenders) needs a client in context.
const render = (ui: ReactNode) => {
  const queryClient = createTestQueryClient()
  const withClient = (node: ReactNode) => (
    <QueryClientProvider client={queryClient}>{node}</QueryClientProvider>
  )
  const result = renderComponent(withClient(ui))

  return {
    ...result,
    queryClient,
    rerender: (node: ReactNode) => result.rerender(withClient(node)),
  }
}

vi.mock('../../../Collection/CollectionDetail/TriggerRuleActionButton', () => ({
  default: () => <div>trigger-rule-action</div>,
}))

vi.mock('../../../../hooks/useMediaServerType', () => ({
  useMediaServerType: vi.fn(),
}))

vi.mock('../../../../utils/ApiHandler', () => ({
  default: vi.fn(),
}))

vi.mock('../../../../utils/ClientLogger', () => ({
  logClientError: vi.fn(),
}))

describe('MediaModal', () => {
  const useMediaServerTypeMock = vi.mocked(useMediaServerType)
  const getApiHandlerMock = vi.mocked(GetApiHandler)

  beforeEach(() => {
    useMediaServerTypeMock.mockReset()
    getApiHandlerMock.mockReset()
    clearMaintainerrStatusDetailsCache()

    useMediaServerTypeMock.mockReturnValue({
      mediaServerType: null,
      isLoading: false,
      isPlex: false,
      isJellyfin: false,
      isEmby: false,
      isMediaServerTypeSelected: false,
      isSetupComplete: false,
      isNotConfigured: true,
    })
  })

  it.each([
    {
      mediaType: 'movie' as MediaItemType,
      service: 'radarr' as const,
      provider: 'Radarr',
      route: 'movie/123',
    },
    {
      mediaType: 'show' as MediaItemType,
      service: 'sonarr' as const,
      provider: 'Sonarr',
      route: 'series/sample-series',
    },
  ])(
    'links the $mediaType to each matching $provider instance',
    async ({ mediaType, service, provider, route }) => {
      const links: ServarrMediaLink[] = [
        {
          service,
          serverId: 1,
          serverName: 'HD',
          url: `https://${service}.example/${service}/${route}`,
        },
        {
          service,
          serverId: 2,
          serverName: 'UHD',
          url: `https://${service}-uhd.example/${route}`,
        },
      ]
      getApiHandlerMock.mockImplementation((path: string) =>
        Promise.resolve(path === '/servarr/media/93/links' ? links : {}),
      )

      render(
        <MediaModal
          onClose={() => {}}
          id={93}
          mediaType={mediaType}
          title="Sample title"
          summary="Sample description"
        />,
      )

      for (const matched of links) {
        const link = await screen.findByRole('link', {
          name: `Open on ${provider}: ${matched.serverName}`,
        })
        expect(link.getAttribute('href')).toBe(matched.url)
        expect(link.getAttribute('target')).toBe('_blank')
        expect(link.getAttribute('rel')).toBe('noopener noreferrer')
        expect(screen.getByText(matched.serverName)).toBeTruthy()
      }
      expect(getApiHandlerMock).toHaveBeenCalledWith(
        '/servarr/media/93/links',
        expect.any(AbortSignal),
      )
    },
  )

  it.each(['missing', 'unavailable'] as const)(
    'removes a service link when its record becomes %s without blocking the popup',
    async (outcome) => {
      const links: ServarrMediaLink[] = [
        {
          service: 'radarr',
          serverId: 1,
          serverName: 'HD',
          url: 'https://radarr.example/movie/123',
        },
      ]
      let current = true
      getApiHandlerMock.mockImplementation((path: string) => {
        if (path !== '/servarr/media/93/links') {
          return Promise.resolve({})
        }
        return current
          ? Promise.resolve(links)
          : outcome === 'missing'
            ? Promise.resolve([])
            : Promise.reject(new Error('Service unavailable'))
      })
      const { queryClient } = render(
        <MediaModal
          onClose={() => {}}
          id={93}
          mediaType="movie"
          title="Sample title"
          summary="Sample description"
        />,
      )
      await screen.findAllByRole('link', { name: 'Open on Radarr: HD' })

      current = false
      await act(async () => {
        await queryClient.invalidateQueries({
          queryKey: ['servarr', 'mediaLinks'],
        })
      })

      await waitFor(() => {
        expect(
          screen.queryByRole('link', { name: 'Open on Radarr: HD' }),
        ).toBeNull()
      })
      expect(screen.getByText('Sample description')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    },
  )

  it('hides the previous item link while resolving a different item', async () => {
    const nextLinks = createDeferred<ServarrMediaLink[]>()
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/servarr/media/93/links') {
        return Promise.resolve([
          {
            service: 'radarr',
            serverId: 1,
            serverName: 'HD',
            url: 'https://radarr.example/movie/123',
          },
        ])
      }
      if (path === '/servarr/media/94/links') {
        return nextLinks.promise
      }
      return Promise.resolve({})
    })
    const { rerender } = render(
      <MediaModal
        onClose={() => {}}
        id={93}
        mediaType="movie"
        title="Sample movie"
        summary="Sample description"
      />,
    )
    await screen.findAllByRole('link', { name: 'Open on Radarr: HD' })

    rerender(
      <MediaModal
        onClose={() => {}}
        id={94}
        mediaType="show"
        title="Sample series"
        summary="Sample description"
      />,
    )

    await waitFor(() => {
      expect(
        screen.queryByRole('link', { name: 'Open on Radarr: HD' }),
      ).toBeNull()
    })
    nextLinks.resolve([
      {
        service: 'sonarr',
        serverId: 2,
        serverName: 'TV',
        url: 'https://sonarr.example/series/sample-series',
      },
    ])
    const currentLinks = await screen.findAllByRole('link', {
      name: 'Open on Sonarr: TV',
    })
    expect(
      currentLinks.every(
        (link) =>
          link.getAttribute('href') ===
          'https://sonarr.example/series/sample-series',
      ),
    ).toBe(true)
    expect(
      screen.queryByRole('link', { name: 'Open on Radarr: HD' }),
    ).toBeNull()
  })

  it('clears the previous provider badge until the current backdrop request resolves', async () => {
    const firstBackdrop = createDeferred<{
      url: string
      provider: string
      id: number
    }>()
    const secondBackdrop = createDeferred<{
      url: string
      provider: string
      id: number
    }>()

    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/1' || path === '/media-server/meta/2') {
        return Promise.resolve({} as MediaItem)
      }

      if (path.startsWith('/metadata/backdrop/movie?')) {
        return firstBackdrop.promise
      }

      if (path.startsWith('/metadata/backdrop/show?')) {
        return secondBackdrop.promise
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    const { rerender } = render(
      <MediaModal
        onClose={() => {}}
        id={1}
        mediaType="movie"
        title="Movie"
        summary="Movie summary"
        providerIds={{ tmdb: ['101'] }}
      />,
    )

    firstBackdrop.resolve({
      url: 'https://image.example/movie.jpg',
      provider: 'TMDB',
      id: 101,
    })

    const tmdbLogo = await screen.findByRole('img', { name: 'TMDB Logo' })
    expect(tmdbLogo.closest('a')?.getAttribute('href')).toBe(
      'https://themoviedb.org/movie/101',
    )

    rerender(
      <MediaModal
        onClose={() => {}}
        id={2}
        mediaType="show"
        title="Show"
        summary="Show summary"
        providerIds={{ tvdb: ['202'] }}
      />,
    )

    await waitFor(() => {
      expect(screen.queryByRole('img', { name: 'TMDB Logo' })).toBeNull()
      expect(screen.queryByRole('img', { name: 'TheTVDB Logo' })).toBeNull()
    })

    secondBackdrop.resolve({
      url: 'https://image.example/show.jpg',
      provider: 'TVDB',
      id: 202,
    })

    const tvdbLogo = await screen.findByRole('img', { name: 'TheTVDB Logo' })
    expect(tvdbLogo.closest('a')?.getAttribute('href')).toBe(
      'https://thetvdb.com/dereferrer/series/202',
    )
  })

  it('merges fetched provider ids with incoming ids so a TVDB primary backdrop can resolve later', async () => {
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/2') {
        return Promise.resolve({
          providerIds: {
            tmdb: ['101'],
            tvdb: ['202'],
          },
        } as MediaItem)
      }

      if (path.startsWith('/metadata/backdrop/show?')) {
        return Promise.resolve({
          url: 'https://image.example/show.jpg',
          provider: 'TVDB',
          id: 202,
        })
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={2}
        mediaType="show"
        title="Show"
        summary="Show summary"
        providerIds={{ tmdb: ['101'] }}
      />,
    )

    const tvdbLogo = await screen.findByRole('img', { name: 'TheTVDB Logo' })

    expect(tvdbLogo.closest('a')?.getAttribute('href')).toBe(
      'https://thetvdb.com/dereferrer/series/202',
    )
    expect(await screen.findByText('tvdb://202')).toBeTruthy()
  })

  it('links a sportarr id to its league on sportarr.net', async () => {
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/3') {
        return Promise.resolve({
          providerIds: {
            sportarr: ['lg-000278'],
            tvdb: ['900000278'],
          },
        } as MediaItem)
      }

      if (path.startsWith('/metadata/backdrop/show?')) {
        return Promise.resolve(undefined)
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={3}
        mediaType="show"
        title="Show"
        summary="Show summary"
        providerIds={{ sportarr: ['lg-000278'] }}
      />,
    )

    const badge = await screen.findByText('sportarr://lg-000278')

    expect(badge.closest('a')?.getAttribute('href')).toBe(
      'https://sportarr.net/browse/leagues/lg-000278',
    )
    expect(screen.queryByText('tvdb://900000278')).toBeNull()
  })

  it('names the league when the backdrop provider answers with its number', async () => {
    // The metadata layer keys a league by its number alone, so the badge and
    // the logo link both have to read it back as the canonical league id.
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server' || path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/4') {
        return Promise.resolve({
          providerIds: { sportarr: ['lg-000278'] },
        } as MediaItem)
      }

      if (path.startsWith('/metadata/backdrop/show?')) {
        return Promise.resolve({
          url: 'https://image.example/league.jpg',
          provider: 'Sportarr',
          id: 278,
        })
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={4}
        mediaType="show"
        title="League"
        summary="League summary"
        providerIds={{ sportarr: ['lg-000278'] }}
      />,
    )

    const logo = await screen.findByRole('img', { name: 'Sportarr Logo' })
    expect(logo.closest('a')?.getAttribute('href')).toBe(
      'https://sportarr.net/browse/leagues/lg-000278',
    )
    // The league number is the same id the media server already carries, so it
    // does not earn a badge of its own.
    expect(screen.queryByText('sportarr://278')).toBeNull()
    expect(screen.getAllByText('sportarr://lg-000278')).toHaveLength(1)
  })

  it('shows only the relevant status card while manual details are loading', async () => {
    const maintainerrStatus = createDeferred<{
      excludedFrom: Array<{ label: string; targetPath?: string }>
      manuallyAddedTo: Array<{ label: string; targetPath?: string }>
    }>()

    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/9') {
        return Promise.resolve({} as MediaItem)
      }

      if (path === '/media-server/meta/9/maintainerr-status') {
        return maintainerrStatus.promise
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={9}
        mediaType="movie"
        title="Movie"
        summary="Movie summary"
        isManual={true}
      />,
    )

    expect(await screen.findByText('Manually Added To')).toBeTruthy()
    expect(screen.queryByText('Excluded From')).toBeNull()

    maintainerrStatus.resolve({
      excludedFrom: [],
      manuallyAddedTo: [
        {
          label: 'Testing (5d left)',
          targetPath: '/collections/7',
        },
      ],
    })

    await screen.findByRole('link', { name: 'Testing (5d left)' })
  })

  it('renders exclusion list entries and follows status links', async () => {
    const onStatusLink = vi.fn()

    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/1') {
        return Promise.resolve({} as MediaItem)
      }

      if (path === '/media-server/meta/1/maintainerr-status') {
        return Promise.resolve({
          excludedFrom: [
            { label: 'Global' },
            {
              label: 'Testing1',
              targetPath: '/collections/42/exclusions',
            },
            {
              label: 'Another episode',
              targetPath: '/collections/43/exclusions',
              onOtherItem: true,
            },
          ],
          manuallyAddedTo: [],
        })
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={1}
        mediaType="movie"
        title="Movie"
        summary="Movie summary"
        exclusionType="specific"
        onStatusLink={onStatusLink}
      />,
    )

    const testingCollectionEntry = await screen.findByRole('button', {
      name: 'Testing1',
    })

    expect(screen.getByText('Global')).toBeTruthy()
    expect(screen.queryByText('Another episode')).toBeNull()
    const excludedHeading = screen.getByText('Excluded From')
    expect(excludedHeading.className).toContain('text-white')
    expect(excludedHeading.parentElement?.className).toContain('bg-zinc-900/70')
    expect(testingCollectionEntry.className).toContain('text-maintainerr')
    expect(testingCollectionEntry.className).toContain('underline')
    expect(testingCollectionEntry.className).toContain(
      'hover:text-maintainerr-400',
    )

    fireEvent.click(testingCollectionEntry)

    expect(onStatusLink).toHaveBeenCalledWith('/collections/42/exclusions')
  })

  it('fetches and shows status when forceStatusLoad is true even for items with no exclusionType or isManual', async () => {
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/77') {
        return Promise.resolve({} as MediaItem)
      }

      if (path === '/media-server/meta/77/maintainerr-status') {
        return Promise.resolve({
          excludedFrom: [],
          manuallyAddedTo: [
            {
              label: 'Fresh Collection',
              targetPath: '/collections/20',
            },
          ],
        })
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={77}
        mediaType="movie"
        title="Movie"
        summary="Movie summary"
        forceStatusLoad={true}
      />,
    )

    const manualHeading = await screen.findByText('Manually Added To')
    expect(manualHeading).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Fresh Collection' })
    expect(link.getAttribute('href')).toBe('/collections/20')
  })

  it('shows the trigger rule action control for actionable collection items', async () => {
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/91') {
        return Promise.resolve({} as MediaItem)
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={91}
        mediaType="movie"
        title="Movie"
        summary="Movie summary"
        collection={{
          id: 8,
          title: 'Collection',
          libraryId: '1',
          type: 'movie',
          isActive: true,
          arrAction: 0,
          media: [],
          manualCollection: false,
          manualCollectionName: '',
          addDate: new Date(),
          handledMediaAmount: 0,
          lastDurationInSeconds: 0,
          keepLogsForMonths: 6,
        }}
      />,
    )

    expect(await screen.findByText('trigger-rule-action')).toBeTruthy()
  })

  it('renders the Emby badge with the shared external-logo footprint', async () => {
    useMediaServerTypeMock.mockReturnValue({
      mediaServerType: MediaServerType.EMBY,
      isLoading: false,
      isPlex: false,
      isJellyfin: false,
      isEmby: true,
      isMediaServerTypeSelected: true,
      isSetupComplete: true,
      isNotConfigured: false,
    })

    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({
          machineId: 'emby-server-1',
          url: 'https://emby.local',
        })
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/88') {
        return Promise.resolve({} as MediaItem)
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={88}
        mediaType="movie"
        title="Movie"
        summary="Movie summary"
      />,
    )

    const embyLogo = await screen.findByRole('img', { name: 'Emby Logo' })

    expect(embyLogo.closest('a')?.getAttribute('href')).toBe(
      'https://emby.local/web/index.html#!/item?id=88&serverId=emby-server-1',
    )
    expect(embyLogo.getAttribute('class')).toContain('h-8 w-32')
    expect(embyLogo.getAttribute('class')).toContain('object-contain')
  })

  // Tautulli only knows Plex rating keys, while Tracearr follows whichever
  // media server is active.
  it('asks Tautulli for watch statistics on Plex only, and Tracearr wherever it is configured', async () => {
    const stats = {
      url: 'http://t/media/1',
      plays: 1,
      watchTime: 60,
      lastWatched: null,
      users: [],
    }
    getApiHandlerMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/settings'
          ? { tautulli_url: 'http://tautulli.local', tracearr_url: 'http://t' }
          : path.includes('/items/')
            ? stats
            : {},
      ),
    )

    render(
      <MediaModal onClose={() => {}} id={93} mediaType="movie" title="Movie" />,
    )

    await waitFor(() =>
      expect(getApiHandlerMock).toHaveBeenCalledWith(
        '/tracearr/items/93',
        expect.any(AbortSignal),
      ),
    )
    expect(getApiHandlerMock).not.toHaveBeenCalledWith(
      '/tautulli/items/93',
      expect.any(AbortSignal),
    )
    // The badge opens the item's own page, which it learns from the panel's
    // query rather than a request of its own.
    await waitFor(() =>
      expect(
        screen.getByAltText('Tracearr').closest('a')?.getAttribute('href'),
      ).toBe(stats.url),
    )
    expect(
      getApiHandlerMock.mock.calls.filter(
        ([path]) => path === '/tracearr/items/93',
      ),
    ).toHaveLength(1)

    useMediaServerTypeMock.mockReturnValue({
      ...useMediaServerTypeMock(),
      isPlex: true,
    })
    render(
      <MediaModal onClose={() => {}} id={93} mediaType="movie" title="Movie" />,
    )

    await waitFor(() =>
      expect(getApiHandlerMock).toHaveBeenCalledWith(
        '/tautulli/items/93',
        expect.any(AbortSignal),
      ),
    )
  })

  it('links each watch statistics panel to its service with no plays to show', async () => {
    useMediaServerTypeMock.mockReturnValue({
      ...useMediaServerTypeMock(),
      isPlex: true,
    })
    getApiHandlerMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/settings'
          ? { tautulli_url: 'http://tautulli.local', tracearr_url: 'http://t' }
          : path.includes('/items/')
            ? null
            : {},
      ),
    )

    render(
      <MediaModal onClose={() => {}} id={93} mediaType="movie" title="Movie" />,
    )

    expect(
      (
        await screen.findByRole('link', { name: /Open on Tautulli/ })
      ).getAttribute('href'),
    ).toBe('http://tautulli.local/info?rating_key=93&source=history')
    expect(
      screen
        .getByRole('link', { name: /Open on Tracearr/ })
        .getAttribute('href'),
    ).toBe('http://t')
  })

  it('names the season and falls back to the provider description when the media server has none', async () => {
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/55') {
        return Promise.resolve({ summary: '' } as MediaItem)
      }

      if (path.startsWith('/metadata/backdrop/show?')) {
        return Promise.resolve(undefined)
      }

      if (path === '/metadata/overview/show?tmdbId=101&itemId=55') {
        return Promise.resolve({ overview: 'What happens in season two.' })
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={55}
        mediaType="season"
        seasonNumber={2}
        title="Sample Series"
        providerIds={{ tmdb: ['101'] }}
      />,
    )

    expect(await screen.findByText('season 2')).toBeTruthy()
    expect(await screen.findByText('What happens in season two.')).toBeTruthy()
    expect(screen.queryByText('No summary available.')).toBeNull()
  })

  it('hides the trigger rule action control for excluded collection items', async () => {
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }

      if (path === '/settings') {
        return Promise.resolve({})
      }

      if (path === '/media-server/meta/92') {
        return Promise.resolve({} as MediaItem)
      }

      if (path === '/media-server/meta/92/maintainerr-status') {
        return Promise.resolve({
          excludedFrom: [],
          manuallyAddedTo: [],
        })
      }

      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }

      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={92}
        mediaType="movie"
        title="Movie"
        summary="Movie summary"
        exclusionType="specific"
        collection={{
          id: 8,
          title: 'Collection',
          libraryId: '1',
          type: 'movie',
          isActive: true,
          arrAction: 0,
          media: [],
          manualCollection: false,
          manualCollectionName: '',
          addDate: new Date(),
          handledMediaAmount: 0,
          lastDurationInSeconds: 0,
          keepLogsForMonths: 6,
        }}
      />,
    )

    await screen.findByText('Excluded From')
    expect(screen.queryByText('trigger-rule-action')).toBeNull()
  })

  it('asks both request services for a season by its show, not by the season itself', async () => {
    getApiHandlerMock.mockImplementation((path: string) => {
      if (path === '/media-server') {
        return Promise.resolve({})
      }
      if (path === '/settings') {
        return Promise.resolve({
          seerr_url: 'http://seerr.local',
          ombi_url: 'http://ombi.local',
        })
      }
      if (path === '/media-server/meta/8') {
        return Promise.resolve({
          id: '8',
          type: 'season',
          parentId: '7',
          index: 1,
          providerIds: { tmdb: ['13993'] },
        } as MediaItem)
      }
      if (path === '/media-server/meta/7') {
        return Promise.resolve({
          id: '7',
          type: 'show',
          providerIds: { tmdb: ['4600'] },
        } as MediaItem)
      }
      if (
        path.startsWith('/seerr/requests/') ||
        path.startsWith('/ombi/requests/')
      ) {
        return Promise.resolve(['alice'])
      }
      if (path.startsWith('/metadata/backdrop/')) {
        return Promise.resolve(undefined)
      }
      if (path === '/streamystats/info') {
        return Promise.reject(new Error('404 Streamystats not configured'))
      }
      throw new Error(`Unexpected request: ${path}`)
    })

    render(
      <MediaModal
        onClose={() => {}}
        id={8}
        mediaType="season"
        title="Season 1"
        summary="Season summary"
        providerIds={{ tmdb: ['13993'] }}
      />,
    )

    await waitFor(() => {
      expect(getApiHandlerMock).toHaveBeenCalledWith(
        '/ombi/requests/4600/users?type=tv&season=1',
        expect.any(AbortSignal),
      )
    })
    expect(getApiHandlerMock).toHaveBeenCalledWith(
      '/seerr/requests/4600/users?type=tv&season=1',
      expect.any(AbortSignal),
    )
    expect(getApiHandlerMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/requests/13993/'),
      expect.any(AbortSignal),
    )
    expect(await screen.findByText('alice')).toBeTruthy()
  })

  it('shows the size and the file of the opened item', async () => {
    const files = [{ path: '/movies/Sample.mkv', sizeBytes: 1024 ** 3 }]
    getApiHandlerMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/media-server/meta/94'
          ? { type: 'movie', mediaSources: [{ id: 'a', duration: 0, files }] }
          : {},
      ),
    )

    render(
      <MediaModal onClose={() => {}} id={94} mediaType="movie" title="Movie" />,
    )

    expect(await screen.findByText('/movies/Sample.mkv')).toBeTruthy()
    expect(screen.getByText('1.00 GB')).toBeTruthy()
  })

  it('cancels its pending reads when it closes', async () => {
    const pending = (path: string) =>
      path.startsWith('/seerr/') || path.startsWith('/tracearr/')
    getApiHandlerMock.mockImplementation((path: string) =>
      path === '/settings'
        ? Promise.resolve({
            seerr_url: 'http://seerr.local',
            tracearr_url: 'http://t',
          })
        : pending(path)
          ? new Promise(() => {})
          : Promise.resolve({}),
    )

    const { unmount } = render(
      <MediaModal
        onClose={() => {}}
        id={93}
        mediaType="movie"
        title="Movie"
        providerIds={{ tmdb: ['500'] }}
      />,
    )
    const pendingCalls = () =>
      getApiHandlerMock.mock.calls.filter(([path]) => pending(path))
    await waitFor(() => expect(pendingCalls()).toHaveLength(2))
    unmount()

    expect(pendingCalls().every(([, signal]) => signal?.aborted)).toBe(true)
  })
})
