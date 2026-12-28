import { QualityProfile, type ServarrMediaLink } from '@maintainerr/contracts'
import { useQuery, UseQueryOptions } from '@tanstack/react-query'
import GetApiHandler from '../utils/ApiHandler'

type UseQualityProfilesQueryKey = [
  'servarr',
  'qualityProfiles',
  'radarr' | 'sonarr' | 'sportarr',
  number,
]

type UseQualityProfilesOptions = Omit<
  UseQueryOptions<
    QualityProfile[],
    Error,
    QualityProfile[],
    UseQualityProfilesQueryKey
  >,
  'queryKey' | 'queryFn'
>

export const useQualityProfiles = (
  type: 'radarr' | 'sonarr' | 'sportarr',
  settingId?: number | null,
  options?: UseQualityProfilesOptions,
) => {
  const normalizedId = settingId ?? 0
  const queryEnabled =
    settingId != null && settingId > 0 && (options?.enabled ?? true)

  return useQuery<
    QualityProfile[],
    Error,
    QualityProfile[],
    UseQualityProfilesQueryKey
  >({
    queryKey: ['servarr', 'qualityProfiles', type, normalizedId],
    queryFn: async () => {
      if (!normalizedId) {
        return []
      }

      return await GetApiHandler<QualityProfile[]>(
        `/servarr/${type}/${normalizedId}/profiles`,
      )
    },
    staleTime: 300000, // 5 minutes
    ...options,
    enabled: queryEnabled,
  })
}

export type UseQualityProfilesResult = ReturnType<typeof useQualityProfiles>

/** Hook to fetch the pages an item has in the Radarr or Sonarr servers. */
export const useServarrLinks = (type: 'radarr' | 'sonarr', mediaId?: string) =>
  useQuery({
    queryKey: ['servarr', 'links', type, mediaId],
    // The signal cancels the read when the modal closes, as in useWatchStats.
    queryFn: ({ signal }) =>
      GetApiHandler<ServarrMediaLink[]>(
        `/servarr/${type}/links/${mediaId}`,
        signal,
      ),
    retry: false,
    // Not kept for the next opening: a server can be edited or gone by then.
    gcTime: 0,
    enabled: !!mediaId,
  })
