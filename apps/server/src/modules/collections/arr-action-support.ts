import {
  MediaItemType,
  savedArrAction,
  ServarrAction,
  ServarrActionManager,
  servarrActionManager,
  supportedServarrActions,
} from '@maintainerr/contracts';
import { BadRequestException } from '@nestjs/common';

const MANAGER_NAMES: Record<ServarrActionManager, string> = {
  radarr: 'Radarr',
  sonarr: 'Sonarr',
  sportarr: 'Sportarr',
};

interface ArrActionCollection {
  type: MediaItemType;
  arrAction: ServarrAction;
  radarrSettingsId?: number | null;
  sonarrSettingsId?: number | null;
  sportarrSettingsId?: number | null;
  additionalArrSettingsIds?: number[] | null;
}

/**
 * The collection as it is saved (`savedArrAction`): Radarr's "unmonitor and
 * delete existing" as the Delete it runs on Radarr's own server, so without
 * the additional servers only a Delete names.
 */
export const withSavedArrAction = <T extends ArrActionCollection>(
  collection: T,
): T =>
  savedArrAction(collection) === collection.arrAction
    ? collection
    : {
        ...collection,
        arrAction: ServarrAction.DELETE,
        additionalArrSettingsIds: null,
      };

/**
 * Rejects an action the collection's *arr, or the media server without one,
 * cannot take for its media type. Saved, it would be refused on every run and
 * the collection's items never handled (#4137).
 */
export const assertSupportedArrAction = (
  collection: ArrActionCollection,
): void => {
  const manager = servarrActionManager(collection.type, collection);
  const supported = supportedServarrActions(collection.type, manager);
  if (supported.includes(collection.arrAction)) {
    return;
  }

  const owner = manager
    ? `managed by ${MANAGER_NAMES[manager]}`
    : 'without an *arr server';
  throw new BadRequestException(
    `${ServarrAction[collection.arrAction] ?? collection.arrAction} is not supported for ${collection.type} collections ${owner}. Supported: ${supported.map((action) => ServarrAction[action]).join(', ') || 'none'}`,
  );
};
