import { useSettings } from '../api/settings'

export const useTracearrConfigured = (): boolean => {
  const { data } = useSettings()
  return !!data?.tracearr_url && !!data.tracearr_api_key
}
