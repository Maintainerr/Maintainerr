import { useLingui } from '@lingui/react/macro'
import type { MediaItem } from '@maintainerr/contracts'
import { useServarrLinks } from '../../../../api/servarr'
import BrandLink from '../../BrandLink'

/** Links to the item's page in each Radarr or Sonarr server that has it. */
const ServarrLinks = ({ item }: { item: MediaItem }) => {
  const { t } = useLingui()
  // Sonarr has a page for the show only.
  const mediaId =
    item.type === 'season'
      ? item.parentId
      : item.type === 'episode'
        ? item.grandparentId
        : item.id
  const { data: links } = useServarrLinks(
    item.type === 'movie' ? 'radarr' : 'sonarr',
    mediaId,
  )

  return links?.map(({ serverId, serverName, url }) => {
    const label = t`Open on ${{ provider: serverName }}`
    return (
      <BrandLink
        key={serverId}
        external
        href={url}
        title={label}
        className="shrink-0 text-xs whitespace-nowrap no-underline"
      >
        {links.length === 1 ? label : serverName} &rarr;
      </BrandLink>
    )
  })
}

export default ServarrLinks
