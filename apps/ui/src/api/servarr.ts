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

export const useServarrMediaLinks = (mediaId: number | string) => {
  const normalizedId = String(mediaId)

  return useQuery<ServarrMediaLink[]>({
    queryKey: ['servarr', 'mediaLinks', normalizedId],
    queryFn: async ({ signal }) => {
      const links = await GetApiHandler<ServarrMediaLink[]>(
        `/servarr/media/${encodeURIComponent(normalizedId)}/links`,
        signal,
      )

      return Array.isArray(links) ? links : []
    },
    enabled: normalizedId.length > 0,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60000,
  })
}
