import { NotificationType } from './notifications-interfaces';

/**
 * Notification texts are built on the server, so they follow the server-side
 * `locale` setting instead of the per-browser UI language. A locale without a
 * catalog here falls back to English.
 *
 * The `{...}` tokens are substituted by NotificationService and must be kept
 * as-is in every translation.
 */
export interface NotificationMessages {
  /** Subject and body for a single item or for a batch of items. */
  content(
    type: NotificationType,
    multiple: boolean,
    hasDayAmount: boolean,
  ): { subject: string; message: string } | undefined;
  /** Removed from a message when there is no collection context. */
  collectionClause: string;
  requestedBy(names: string[]): string;
  missingItems(count: number): string;
  season(show: string, season: number): string;
  episode(show: string, season: number, episode: number): string;
}

const en: NotificationMessages = {
  content(type, multiple, hasDayAmount) {
    if (!multiple) {
      switch (type) {
        case NotificationType.TEST_NOTIFICATION:
          return {
            subject: 'Test Notification',
            message:
              "🔍 Just checking if this thing works... if you're seeing this, success! If not, well... we have a problem!",
          };
        case NotificationType.COLLECTION_HANDLING_FAILED:
          return {
            subject: 'Collection Handling Failed',
            message:
              "⚠️ Couldn't finish handling one or more items in '{collection_name}'. Check the Maintainerr logs for details.",
          };
        case NotificationType.RULE_HANDLING_FAILED:
          return {
            subject: 'Rule Handling Failed',
            message:
              '⚠️ Oops! Something went wrong while processing your rules.',
          };
        case NotificationType.MEDIA_ABOUT_TO_BE_HANDLED:
          return {
            subject: 'Media About to be Handled',
            message:
              "⏰ Reminder: '{media_title}'{requested_by} will be handled in {days} days. If you want to keep it, make sure to take action before it's gone. Don’t miss out!",
          };
        case NotificationType.MEDIA_ADDED_TO_COLLECTION:
          return {
            subject: 'Media Added to Collection',
            message:
              `📂 '{media_title}' has been added to '{collection_name}'.` +
              (hasDayAmount ? ' The item will be handled in {days} days.' : ''),
          };
        case NotificationType.MEDIA_REMOVED_FROM_COLLECTION:
          return {
            subject: 'Media Removed from Collection',
            message:
              `📂 '{media_title}' has been removed from '{collection_name}'.` +
              (hasDayAmount ? " It won't be handled anymore." : ''),
          };
        case NotificationType.MEDIA_HANDLED:
          return {
            subject: 'Media Handled',
            message:
              "✅ '{media_title}' has been handled by '{collection_name}'.",
          };
        case NotificationType.OVERLAY_APPLIED:
          return {
            subject: 'Overlay Applied',
            message:
              "🖼️ Overlay has been applied to '{media_title}' in '{collection_name}'.",
          };
        case NotificationType.OVERLAY_REVERTED:
          return {
            subject: 'Overlay Reverted',
            message:
              "↩️ Overlay has been reverted for '{media_title}' in '{collection_name}'.",
          };
        case NotificationType.UPDATE_AVAILABLE:
          // {release_notes} carries its own separator so the single replace
          // always fires, collapsing to '' for a branch build that has no
          // release page. A raw token can never reach a user.
          return {
            subject: 'Update Available',
            message:
              "📦 Maintainerr {new_version} is available. You're running {current_version}.{release_notes}\n\nHow to update: https://docs.maintainerr.info/installation/#updating",
          };
      }
      return undefined;
    }

    switch (type) {
      case NotificationType.MEDIA_ABOUT_TO_BE_HANDLED:
        return {
          subject: 'Media About to be Handled',
          message:
            "⏰ Reminder: These media items will be handled in {days} days. If you want to keep them, make sure to take action before they're gone. Don’t miss out!\n\n{media_items}",
        };
      case NotificationType.MEDIA_ADDED_TO_COLLECTION:
        return {
          subject: 'Media Added to Collection',
          message:
            `📂 These media items have been added to '{collection_name}'.` +
            (hasDayAmount
              ? ' The items will be handled in {days} days.\n\n{media_items}'
              : '\n\n{media_items}'),
        };
      case NotificationType.MEDIA_REMOVED_FROM_COLLECTION:
        return {
          subject: 'Media Removed from Collection',
          message:
            `📂 These media items have been removed from '{collection_name}'.` +
            (hasDayAmount
              ? ' The items will not be handled anymore.\n\n{media_items}'
              : '\n\n{media_items}'),
        };
      case NotificationType.MEDIA_HANDLED:
        return {
          subject: 'Media Handled',
          message:
            "✅ These media items have been handled by '{collection_name}'.\n\n{media_items}",
        };
      case NotificationType.OVERLAY_APPLIED:
        return {
          subject: 'Overlay Applied',
          message:
            "🖼️ Overlays have been applied to these media items in '{collection_name}'.\n\n{media_items}",
        };
      case NotificationType.OVERLAY_REVERTED:
        return {
          subject: 'Overlay Reverted',
          message:
            "↩️ Overlays have been reverted for these media items in '{collection_name}'.\n\n{media_items}",
        };
    }
    return undefined;
  },
  collectionClause: " in '{collection_name}'",
  requestedBy: (names) => ` (requested by ${names.join(', ')})`,
  missingItems: (count) =>
    count > 1
      ? `${count} items that no longer exist in the media server`
      : `${count} item that no longer exists in the media server`,
  season: (show, season) => `${show} - season ${season}`,
  episode: (show, season, episode) =>
    `${show} - season ${season} - episode ${episode}`,
};

const fr: NotificationMessages = {
  content(type, multiple, hasDayAmount) {
    if (!multiple) {
      switch (type) {
        case NotificationType.TEST_NOTIFICATION:
          return {
            subject: 'Notification de test',
            message:
              '🔍 Petit test pour vérifier que tout fonctionne... si vous voyez ce message, c’est réussi ! Sinon, on a un problème !',
          };
        case NotificationType.COLLECTION_HANDLING_FAILED:
          return {
            subject: 'Échec du traitement de la collection',
            message:
              "⚠️ Impossible de terminer le traitement d'un ou plusieurs éléments de « {collection_name} ». Consultez les journaux de Maintainerr pour plus de détails.",
          };
        case NotificationType.RULE_HANDLING_FAILED:
          return {
            subject: 'Échec du traitement des règles',
            message:
              '⚠️ Oups ! Une erreur est survenue pendant le traitement de vos règles.',
          };
        case NotificationType.MEDIA_ABOUT_TO_BE_HANDLED:
          return {
            subject: 'Média bientôt traité',
            message:
              '⏰ Rappel : « {media_title} »{requested_by} sera traité dans {days} jours. Si vous voulez le conserver, agissez avant qu’il ne disparaisse. Ne le ratez pas !',
          };
        case NotificationType.MEDIA_ADDED_TO_COLLECTION:
          return {
            subject: 'Média ajouté à la collection',
            message:
              '📂 « {media_title} » a été ajouté à « {collection_name} ».' +
              (hasDayAmount ? " L'élément sera traité dans {days} jours." : ''),
          };
        case NotificationType.MEDIA_REMOVED_FROM_COLLECTION:
          return {
            subject: 'Média retiré de la collection',
            message:
              '📂 « {media_title} » a été retiré de « {collection_name} ».' +
              (hasDayAmount ? ' Il ne sera plus traité.' : ''),
          };
        case NotificationType.MEDIA_HANDLED:
          return {
            subject: 'Média traité',
            message:
              '✅ « {media_title} » a été traité par « {collection_name} ».',
          };
        case NotificationType.OVERLAY_APPLIED:
          return {
            subject: 'Incrustation appliquée',
            message:
              "🖼️ L'incrustation a été appliquée à « {media_title} » dans « {collection_name} ».",
          };
        case NotificationType.OVERLAY_REVERTED:
          return {
            subject: 'Incrustation retirée',
            message:
              "↩️ L'incrustation a été retirée de « {media_title} » dans « {collection_name} ».",
          };
        case NotificationType.UPDATE_AVAILABLE:
          return {
            subject: 'Mise à jour disponible',
            message:
              '📦 Maintainerr {new_version} est disponible. Vous utilisez la version {current_version}.{release_notes}\n\nComment mettre à jour : https://docs.maintainerr.info/installation/#updating',
          };
      }
      return undefined;
    }

    switch (type) {
      case NotificationType.MEDIA_ABOUT_TO_BE_HANDLED:
        return {
          subject: 'Médias bientôt traités',
          message:
            '⏰ Rappel : ces médias seront traités dans {days} jours. Si vous voulez les conserver, agissez avant qu’ils ne disparaissent. Ne les ratez pas !\n\n{media_items}',
        };
      case NotificationType.MEDIA_ADDED_TO_COLLECTION:
        return {
          subject: 'Médias ajoutés à la collection',
          message:
            '📂 Ces médias ont été ajoutés à « {collection_name} ».' +
            (hasDayAmount
              ? ' Les éléments seront traités dans {days} jours.\n\n{media_items}'
              : '\n\n{media_items}'),
        };
      case NotificationType.MEDIA_REMOVED_FROM_COLLECTION:
        return {
          subject: 'Médias retirés de la collection',
          message:
            '📂 Ces médias ont été retirés de « {collection_name} ».' +
            (hasDayAmount
              ? ' Les éléments ne seront plus traités.\n\n{media_items}'
              : '\n\n{media_items}'),
        };
      case NotificationType.MEDIA_HANDLED:
        return {
          subject: 'Médias traités',
          message:
            '✅ Ces médias ont été traités par « {collection_name} ».\n\n{media_items}',
        };
      case NotificationType.OVERLAY_APPLIED:
        return {
          subject: 'Incrustations appliquées',
          message:
            '🖼️ Des incrustations ont été appliquées à ces médias dans « {collection_name} ».\n\n{media_items}',
        };
      case NotificationType.OVERLAY_REVERTED:
        return {
          subject: 'Incrustations retirées',
          message:
            '↩️ Les incrustations ont été retirées de ces médias dans « {collection_name} ».\n\n{media_items}',
        };
    }
    return undefined;
  },
  collectionClause: ' dans « {collection_name} »',
  requestedBy: (names) => ` (demandé par ${names.join(', ')})`,
  missingItems: (count) =>
    count > 1
      ? `${count} éléments qui n'existent plus sur le serveur multimédia`
      : `${count} élément qui n'existe plus sur le serveur multimédia`,
  season: (show, season) => `${show} - saison ${season}`,
  episode: (show, season, episode) =>
    `${show} - saison ${season} - épisode ${episode}`,
};

const CATALOGS: Record<string, NotificationMessages> = { en, fr };

/** `fr`, `fr-FR` and `FR` all resolve to the French catalog. */
export const getNotificationMessages = (
  locale?: string,
): NotificationMessages => {
  const base = locale?.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return CATALOGS[base] ?? en;
};
