import { MediaServerType } from '@maintainerr/contracts'
import { describe, expect, it, vi } from 'vitest'
import { type ISettings, useSettings } from '../api/settings'
import { buildQuerySuccessResult } from '../test-utils/queryResults'
import { renderHook } from '../test-utils/render'
import { useWatchStatsSortSources } from './useWatchStatsSortSources'

vi.mock('../api/settings', () => ({
  useSettings: vi.fn(),
}))

describe('useWatchStatsSortSources', () => {
  // Streamystats reads Jellyfin items, so on any other server its sorts would
  // only ever fail.
  it.each([
    [MediaServerType.JELLYFIN, ['tracearr', 'streamystats']],
    [MediaServerType.EMBY, ['tracearr']],
  ])('offers Streamystats only on Jellyfin (%s)', (type, expected) => {
    vi.mocked(useSettings).mockReturnValue(
      buildQuerySuccessResult({
        media_server_type: type,
        tracearr_url: 'http://tracearr:3000',
        streamystats_url: 'http://streamystats:3000',
      } as ISettings),
    )

    const { result } = renderHook(() => useWatchStatsSortSources())

    expect(result.current).toEqual(expected)
  })
})
