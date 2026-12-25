/**
 * Notification texts, English being the source language. One flat catalog per
 * language, keyed the same way, so a translation tool can work on the strings
 * without touching the logic in ../notification-messages.ts.
 *
 * Two kinds of `{token}` appear here and must be kept as-is in a translation:
 * - the message tokens ({media_title}, {collection_name}, {days},
 *   {requested_by}, {media_items}, {new_version}, {current_version},
 *   {release_notes}) are filled in by NotificationService;
 * - the fragment tokens ({count}, {names}, {show}, {season}, {episode},
 *   {url}) are filled in here, for the strings that name a plural, a
 *   requester or a season.
 */
export const en = {
  'testNotification.subject': 'Test Notification',
  'testNotification.message':
    "\uD83D\uDD0D Just checking if this thing works... if you're seeing this, success! If not, well... we have a problem!",

  'collectionHandlingFailed.subject': 'Collection Handling Failed',
  'collectionHandlingFailed.message':
    "⚠️ Couldn't finish handling one or more items in '{collection_name}'. Check the Maintainerr logs for details.",

  'ruleHandlingFailed.subject': 'Rule Handling Failed',
  'ruleHandlingFailed.message':
    '⚠️ Oops! Something went wrong while processing your rules.',

  'mediaAboutToBeHandled.subject': 'Media About to be Handled',
  'mediaAboutToBeHandled.message':
    "⏰ Reminder: '{media_title}'{requested_by} will be handled in {days}. If you want to keep it, make sure to take action before it's gone. Don’t miss out!",
  'mediaAboutToBeHandledMultiple.subject': 'Media About to be Handled',
  'mediaAboutToBeHandledMultiple.message':
    "⏰ Reminder: These media items will be handled in {days}. If you want to keep them, make sure to take action before they're gone. Don’t miss out!\n\n{media_items}",

  'mediaAddedToCollection.subject': 'Media Added to Collection',
  'mediaAddedToCollection.message':
    "\uD83D\uDCC2 '{media_title}' has been added to '{collection_name}'.",
  'mediaAddedToCollectionMultiple.subject': 'Media Added to Collection',
  'mediaAddedToCollectionMultiple.message':
    "\uD83D\uDCC2 These media items have been added to '{collection_name}'.\n\n{media_items}",

  'mediaRemovedFromCollection.subject': 'Media Removed from Collection',
  'mediaRemovedFromCollection.message':
    "\uD83D\uDCC2 '{media_title}' has been removed from '{collection_name}'.",
  'mediaRemovedFromCollectionMultiple.subject': 'Media Removed from Collection',
  'mediaRemovedFromCollectionMultiple.message':
    "\uD83D\uDCC2 These media items have been removed from '{collection_name}'.\n\n{media_items}",

  'mediaHandled.subject': 'Media Handled',
  'mediaHandled.message':
    "✅ '{media_title}' has been handled by '{collection_name}'.",
  'mediaHandledMultiple.subject': 'Media Handled',
  'mediaHandledMultiple.message':
    "✅ These media items have been handled by '{collection_name}'.\n\n{media_items}",

  'overlayApplied.subject': 'Overlay Applied',
  'overlayApplied.message':
    "🖼️ Overlay has been applied to '{media_title}' in '{collection_name}'.",
  'overlayAppliedMultiple.subject': 'Overlay Applied',
  'overlayAppliedMultiple.message':
    "🖼️ Overlays have been applied to these media items in '{collection_name}'.\n\n{media_items}",

  'overlayReverted.subject': 'Overlay Reverted',
  'overlayReverted.message':
    "↩️ Overlay has been reverted for '{media_title}' in '{collection_name}'.",
  'overlayRevertedMultiple.subject': 'Overlay Reverted',
  'overlayRevertedMultiple.message':
    "↩️ Overlays have been reverted for these media items in '{collection_name}'.\n\n{media_items}",

  // {release_notes} carries its own separator so the single replace always
  // fires, collapsing to '' for a branch build that has no release page. A raw
  // token can never reach a user.
  'updateAvailable.subject': 'Update Available',
  'updateAvailable.message':
    "📦 Maintainerr {new_version} is available. You're running {current_version}.{release_notes}\n\nHow to update: https://docs.maintainerr.info/installation/#updating",
  releaseNotes: '\n\nRelease notes: {url}',

  // Removed from a message when there is no collection to name (for example an
  // infrastructure-level failure), so a raw "{collection_name}" never ships.
  // Every message that can lack a collection must contain this exact clause.
  collectionClause: " in '{collection_name}'",
  allCollections: 'All Collections',

  // Plural forms follow Intl.PluralRules for the language.
  'days.one': '{count} days',
  'days.other': '{count} days',
  requestedBy: ' (requested by {names})',
  'missingItems.one': '{count} item that no longer exists in the media server',
  'missingItems.other':
    '{count} items that no longer exist in the media server',
  season: '{show} - season {season}',
  episode: '{show} - season {season} - episode {episode}',
} as const;

export type NotificationMessageKey = keyof typeof en;
