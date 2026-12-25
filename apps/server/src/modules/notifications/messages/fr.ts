import type { NotificationMessageKey } from './en';

export const fr: Record<NotificationMessageKey, string> = {
  'testNotification.subject': 'Notification de test',
  'testNotification.message':
    '\uD83D\uDD0D Petit test pour vérifier que tout fonctionne... si vous voyez ce message, c’est réussi ! Sinon, on a un problème !',

  'collectionHandlingFailed.subject': 'Échec du traitement de la collection',
  'collectionHandlingFailed.message':
    "⚠️ Impossible de terminer le traitement d'un ou plusieurs éléments dans « {collection_name} ». Consultez les journaux de Maintainerr pour plus de détails.",

  'ruleHandlingFailed.subject': 'Échec du traitement des règles',
  'ruleHandlingFailed.message':
    '⚠️ Oups ! Une erreur est survenue pendant le traitement de vos règles.',

  'mediaAboutToBeHandled.subject': 'Média bientôt traité',
  'mediaAboutToBeHandled.message':
    '⏰ Rappel : « {media_title} »{requested_by} sera traité dans {days}. Si vous voulez le conserver, agissez avant qu’il ne disparaisse. Ne le ratez pas !',
  'mediaAboutToBeHandledMultiple.subject': 'Médias bientôt traités',
  'mediaAboutToBeHandledMultiple.message':
    '⏰ Rappel : ces médias seront traités dans {days}. Si vous voulez les conserver, agissez avant qu’ils ne disparaissent. Ne les ratez pas !\n\n{media_items}',

  'mediaAddedToCollection.subject': 'Média ajouté à la collection',
  'mediaAddedToCollection.message':
    '\uD83D\uDCC2 « {media_title} » a été ajouté à « {collection_name} ».',
  'mediaAddedToCollectionMultiple.subject': 'Médias ajoutés à la collection',
  'mediaAddedToCollectionMultiple.message':
    '\uD83D\uDCC2 Ces médias ont été ajoutés à « {collection_name} ».\n\n{media_items}',

  'mediaRemovedFromCollection.subject': 'Média retiré de la collection',
  'mediaRemovedFromCollection.message':
    '\uD83D\uDCC2 « {media_title} » a été retiré de « {collection_name} ».',
  'mediaRemovedFromCollectionMultiple.subject':
    'Médias retirés de la collection',
  'mediaRemovedFromCollectionMultiple.message':
    '\uD83D\uDCC2 Ces médias ont été retirés de « {collection_name} ».\n\n{media_items}',

  'mediaHandled.subject': 'Média traité',
  'mediaHandled.message':
    '✅ « {media_title} » a été traité par « {collection_name} ».',
  'mediaHandledMultiple.subject': 'Médias traités',
  'mediaHandledMultiple.message':
    '✅ Ces médias ont été traités par « {collection_name} ».\n\n{media_items}',

  'overlayApplied.subject': 'Superposition appliquée',
  'overlayApplied.message':
    '🖼️ La superposition a été appliquée à « {media_title} » dans « {collection_name} ».',
  'overlayAppliedMultiple.subject': 'Superpositions appliquées',
  'overlayAppliedMultiple.message':
    '🖼️ Des superpositions ont été appliquées à ces médias dans « {collection_name} ».\n\n{media_items}',

  'overlayReverted.subject': 'Superposition retirée',
  'overlayReverted.message':
    '↩️ La superposition a été retirée de « {media_title} » dans « {collection_name} ».',
  'overlayRevertedMultiple.subject': 'Superpositions retirées',
  'overlayRevertedMultiple.message':
    '↩️ Les superpositions ont été retirées de ces médias dans « {collection_name} ».\n\n{media_items}',

  'updateAvailable.subject': 'Mise à jour disponible',
  'updateAvailable.message':
    '📦 Maintainerr {new_version} est disponible. Vous utilisez la version {current_version}.{release_notes}\n\nComment mettre à jour : https://docs.maintainerr.info/installation/#updating',
  releaseNotes: '\n\nNotes de version : {url}',

  collectionClause: ' dans « {collection_name} »',
  allCollections: 'Toutes les collections',

  'days.one': '{count} jour',
  'days.other': '{count} jours',
  requestedBy: ' (demandé par {names})',
  'missingItems.one':
    "{count} élément qui n'existe plus sur le serveur multimédia",
  'missingItems.other':
    "{count} éléments qui n'existent plus sur le serveur multimédia",
  season: '{show} - saison {season}',
  episode: '{show} - saison {season} - épisode {episode}',
};
