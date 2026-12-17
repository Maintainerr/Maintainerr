import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '../../../../test-utils/render'
import type { KeyboardEvent, ReactNode } from 'react'
import { toast } from 'react-toastify'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useMediaServerType } from '../../../../hooks/useMediaServerType'
import GetApiHandler from '../../../../utils/ApiHandler'
import type { ICollection } from '../..'
import type { MediaActionOutcome } from '../../../Common/MediaActionModal'
import CollectionExclusions from './index'

vi.mock('../../../../utils/ApiHandler', () => ({
  default: vi.fn(),
}))

// The shared modal has its own spec; this only hands back an outcome.
let submittedOutcome: MediaActionOutcome = {
  action: 'exclusion-remove',
  succeededIds: [],
  failedIds: [],
}

vi.mock('../../../Common/MediaActionModal', () => ({
  default: ({
    onSubmitted,
  }: {
    onSubmitted: (outcome: MediaActionOutcome) => void
  }) => (
    <button
      data-testid="media-action-submit"
      onClick={() => onSubmitted(submittedOutcome)}
    >
      Submit
    </button>
  ),
}))

vi.mock('../../../../hooks/useMediaServerType', () => ({
  useMediaServerType: vi.fn(),
}))

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

// The bulk tests select through this stand-in for the list. The missing card
// renders the real list and card, so the badge is the one a user sees.
let renderRealList = false

vi.mock('../../../Overview/Content', async (importOriginal) => {
  const { default: OverviewContent } =
    await importOriginal<typeof import('../../../Overview/Content')>()
  return {
    default: (props: Parameters<typeof OverviewContent>[0]) =>
      renderRealList ? (
        <OverviewContent {...props} />
      ) : (
        <div data-testid="exclusion-items">
          {props.data.map((item) => (
            <span key={item.id}>
              {item.title}
              {props.selectionMode ? (
                <button
                  data-testid={`select-${item.id}`}
                  onClick={() =>
                    props.onToggleSelection?.(
                      item.id,
                      !props.selectedMediaIds?.has(item.id),
                    )
                  }
                >
                  Select
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ),
  }
})

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
}))

vi.mock('../RemoveFromCollectionButton', () => ({
  default: () => null,
}))

vi.mock('../../../Common/MediaCard/MediaModal', () => ({
  default: () => null,
}))

vi.mock('../../../Common/Poster/PosterCard', () => ({
  default: ({
    children,
    onClick,
    onKeyDown,
    role,
    'aria-pressed': ariaPressed,
    'aria-label': ariaLabel,
  }: {
    children: (image?: string) => ReactNode
    onClick?: () => void
    onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
    role?: string
    'aria-pressed'?: boolean
    'aria-label'?: string
  }) => (
    <div
      onClick={onClick}
      onKeyDown={onKeyDown}
      role={role}
      aria-pressed={ariaPressed}
      aria-label={ariaLabel}
      tabIndex={0}
    >
      {children(undefined)}
    </div>
  ),
}))

const collection = {
  id: 42,
  libraryId: 'library-1',
  title: 'Test Collection',
  type: 'movie',
} as ICollection

const buildExclusion = (
  id: number,
  mediaServerId: string,
  ruleGroupId: number | null,
) => ({
  id,
  mediaServerId,
  ruleGroupId,
  parent: 0,
  type: 0,
  mediaData: {
    id: mediaServerId,
    title: `Item ${mediaServerId}`,
    type: 'movie' as const,
    guid: `guid-${mediaServerId}`,
    addedAt: new Date('2026-04-20T00:00:00.000Z'),
    providerIds: {},
    mediaSources: [],
    library: { id: 'library-1', title: 'Test Library' },
  },
})

describe('CollectionExclusions bulk removal', () => {
  const getApiHandlerMock = vi.mocked(GetApiHandler)

  beforeEach(() => {
    renderRealList = false
    getApiHandlerMock.mockReset()
    submittedOutcome = {
      action: 'exclusion-remove',
      succeededIds: [],
      failedIds: [],
    }
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
    vi.mocked(useMediaServerType).mockReturnValue({
      mediaServerType: undefined,
    } as unknown as ReturnType<typeof useMediaServerType>)
    // The paginated list probes one page past the last, so only page 1
    // carries items.
    getApiHandlerMock.mockImplementation(async (path: string) => ({
      totalSize: 2,
      items: path.includes('/content/1?')
        ? [
            buildExclusion(11, 'movie-1', 5),
            buildExclusion(12, 'movie-2', null),
          ]
        : [],
    }))
  })

  const renderAndSelect = async (mediaServerIds: string[]) => {
    render(<CollectionExclusions collection={collection} />)

    await waitFor(() => expect(screen.getByText('Item movie-1')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    for (const mediaServerId of mediaServerIds) {
      fireEvent.click(screen.getByTestId(`select-${mediaServerId}`))
    }
    fireEvent.click(
      screen.getByRole('button', {
        name: `Add/Exclude selected (${mediaServerIds.length})`,
      }),
    )
  }

  it('keeps the cards an un-exclude aimed at another collection left alone', async () => {
    submittedOutcome = {
      action: 'exclusion-remove',
      collectionId: 7,
      succeededIds: ['movie-1'],
      failedIds: [],
    }

    await renderAndSelect(['movie-1'])
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('1 item un-excluded.'),
    )
    expect(screen.getByText('Item movie-1')).toBeTruthy()
  })

  it('keeps the cards an action left excluded', async () => {
    submittedOutcome = {
      action: 'collection-add',
      succeededIds: ['movie-1'],
      failedIds: [],
    }

    await renderAndSelect(['movie-1'])
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('1 item added.'),
    )
    expect(screen.getByText('Item movie-1')).toBeTruthy()
  })

  it('keeps a failed removal on screen and selected', async () => {
    submittedOutcome = {
      action: 'exclusion-remove',
      succeededIds: ['movie-1'],
      failedIds: ['movie-2'],
    }

    await renderAndSelect(['movie-1', 'movie-2'])
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() => expect(screen.queryByText('Item movie-1')).toBeNull())
    expect(screen.getByText('Item movie-2')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Done selecting' })).toBeTruthy()
    expect(toast.error).toHaveBeenCalledWith(
      '1 item un-excluded. 1 item could not be un-excluded; the failed items stay selected.',
    )
  })
  // #4255: an exclusion whose item is gone comes without media data. It is
  // still listed, by the file it recorded and marked missing, so it can be
  // removed.
  it('lists an exclusion whose item is gone as missing, so it can be removed', async () => {
    renderRealList = true
    getApiHandlerMock.mockImplementation(async (path: string) => ({
      totalSize: 1,
      items: path.includes('/content/1?')
        ? [
            {
              id: 13,
              mediaServerId: 'gone-1',
              ruleGroupId: 5,
              parent: 0,
              type: 'movie',
              path: '/media/movies/Sample Movie (2019)/Sample Movie (2019).mp4',
            },
          ]
        : [],
    }))
    submittedOutcome = {
      action: 'exclusion-remove',
      succeededIds: ['gone-1'],
      failedIds: [],
    }

    render(<CollectionExclusions collection={collection} />)

    const title = 'Sample Movie (2019).mp4'
    await waitFor(() => expect(screen.getByText(title)).toBeTruthy())
    expect(screen.getByText('Missing')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    fireEvent.click(screen.getByRole('button', { name: `Select ${title}` }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
    )
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() => expect(screen.queryByText(title)).toBeNull())
  })
})
