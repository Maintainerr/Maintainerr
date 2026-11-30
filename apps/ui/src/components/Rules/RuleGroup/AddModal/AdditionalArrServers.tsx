import { Trans } from '@lingui/react/macro'
import { useServarrSettings } from '../../../../api/settings'
import { CheckboxGroup } from '../../../Forms/CheckboxGroup'

interface AdditionalArrServersProps {
  type: 'Radarr' | 'Sonarr'
  primarySettingId: number
  selectedIds: number[]
  onChange: (ids: number[]) => void
}

const AdditionalArrServers = (props: AdditionalArrServersProps) => {
  // Named so the message carries {serviceName} rather than an opaque {0}.
  const serviceName = props.type
  const { data: settings } = useServarrSettings(
    props.type === 'Radarr' ? 'radarr' : 'sonarr',
  )
  const otherServers = (settings ?? []).filter(
    (setting) => setting.id !== props.primarySettingId,
  )

  if (otherServers.length === 0) {
    return null
  }

  const toggle = (id: number, checked: boolean) =>
    props.onChange(
      checked
        ? [...props.selectedIds, id]
        : props.selectedIds.filter((selected) => selected !== id),
    )

  return (
    <div className="form-row">
      <label className="text-label">
        <Trans>Also delete from other {serviceName} servers</Trans>
        <p className="text-xs font-normal">
          {props.type === 'Radarr' ? (
            <Trans>
              Also deletes the movie from these servers, for example one that
              holds a 4K copy
            </Trans>
          ) : (
            <Trans>
              Also deletes the show from these servers, for example one that
              holds a 4K copy
            </Trans>
          )}
        </p>
      </label>
      <div className="form-input">
        <div className="flex flex-col gap-2 pt-2">
          {otherServers.map((setting) => (
            <CheckboxGroup
              key={setting.id}
              id={`additional-${props.type}-server-${setting.id}`}
              label={setting.serverName}
              checked={props.selectedIds.includes(setting.id)}
              onChange={(e) => toggle(setting.id, e.target.checked)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export default AdditionalArrServers
