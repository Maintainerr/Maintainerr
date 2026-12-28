# [3.36.0](https://github.com/Maintainerr/Maintainerr/compare/v3.35.0...v3.36.0) (2026-12-28)


## Highlights
- Add "All" option to Overview library menu to view all libraries combined (#4414).
- Add Tracearr-based sorting (Most/Least Played, Most/Least Watch Time) to Overview and Collections (#4317, #4396).
- Add direct links to Radarr and Sonarr items in media details (#4226).

## Features
- Add "Rule Run Finished" notification type (#4415).
- Allow "Trigger Rule Action" for manually added collection items (#4413).
- Add notification language setting to General settings (#4380).

## Fixes
- Prevent duplicate rule group creation on save (#4410).
- Report save failures in General, Jobs, and Plex settings instead of success (#4411).
- Correctly count Tracearr plays that do not specify a season (#4412).
- Prevent acting on former media matches after correction (#4416).
- Ensure collection rule groups correctly identify unanswered additions (#4418).

## Performance
- Optimize library switching in Overview to load data once (#4423).

## Internal
- Load languages from disk catalogs instead of hardcoded lists (#4419).
- Remove email-templates dependency for email notifications (#4420).

## Dependencies
- Updated 1 dependency.

## New Contributors
* @simonmb13 made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4380
* @spyhunter493 made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4226
* @shafrir made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4413

# [3.35.0](https://github.com/Maintainerr/Maintainerr/compare/v3.34.0...v3.35.0) (2026-12-27)


## Highlights
- Add media details view showing file size, file count, and path (#4316).
- Enhance watch statistics to show all viewers and total watch time, with unplayed items sorted first (#4313).
- Add total watch time rule property for Tautulli, Tracearr, and Streamystats (#4314).

## Features
- Add "Handle Collection" button to collection pages to trigger immediate processing (#4315).
- Add support for qBittorrent authentication using API keys (#4284).

## Fixes
- Fix Sportarr and Sonarr actions to respect current media server matches rather than stale IDs (#4406, #4405).
- Fix Emby rule handling for test media, air dates, and year parsing (#4404, #4383).
- Fix collection management to prevent cross-contamination between rule groups (#4394, #4392).
- Fix shared collection handling to prevent unauthorized item adoption (#4391, #4388).
- Fix rule group editing logic for AND/OR sections and drag-and-drop saving (#4353, #4352).
- Fix rule group media type persistence and API update handling (#4354, #4370).
- Fix UI issues with clipboard copying and list page retries (#4393, #4359).
- Fix collection sorting and link navigation (#4349, #4357).
- Fix exclusion handling when media server IDs change or users are deleted (#4312, #4319).
- Fix Plex watchlist reading and URL host parsing (#4257, #4323).
- Fix Jellyfin startup connection checks and collection updates (#4324, #4326).
- Fix settings persistence for API updates and URL path casing (#4308, #4305).
- Fix Docker image Node.js vulnerability (CVE-2026-143945) (#4310).
- Fix various minor bugs in rule execution, logging, and UI state (#4373, #4371).

## Database migrations
- Add `tmdbId` and `path` columns to the `exclusion` table.

## Dependencies
- Update 71 dependencies including TypeScript, Vite, and React-related packages.

## New Contributors
* @komachi made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4284
* @v3DJG6GL made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4314

# [3.34.0](https://github.com/Maintainerr/Maintainerr/compare/v3.33.0...v3.34.0) (2026-12-09)


## Highlights
- Add Remaining disk space (%) rule for Radarr and Sonarr (#4049).
- Fix PGP-encrypted email sending and prevent unencrypted fallback (#4218, #4219).
- Restore support for Radarr "unmonitor and delete" actions (#4243, #4244).

## Breaking Changes
- API requests to `POST`/`PUT /api/rules` or `/api/collections` now reject actions that the target *arr instance cannot perform (#4146).

## Features
- Repeat collection deletes on additional *arr servers (#4174).

## Fixes
- Hold trashed rule-owned members until the next run (#4235).
- Return no value for disk percentage rules when the reported total disk space is 0 (#4234).
- Remove unusable additional *arr servers from collections during updates (#4233).
- Maintain consistent playlist snapshots for the duration of a rule run (#4232).
- Skip Plex episode reads for rule groups without rules (#4216).
- Delete shared episode files only once during season cleanup (#4203).
- Hold Plex items in the trash instead of evaluating them (#4207).
- Exclude Jellyfin missing-episode placeholders from episode pickers and listings (#4196, #4198).
- Report the correct release channel in Docker containers (#4197).
- Prevent playlist rules from treating unreadable playlists as empty (#4157, #4158).
- Count all users' playlists in Jellyfin playlist rules (#4039).

## Database migrations
- Added `additionalArrSettingsIds` column to the `collection` table.

## Internal
- Link maintainerr.info in README and Docker Hub (#4190).
- Remove agent config secrets check from pre-commit hooks (#4156).

## Dependencies
- 76 dependency bumps including react-hook-form, @tanstack/react-query, and vite.

## New Contributors
* @BastionNtB made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4039
* @Anubhav-2003 made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4124
* @MarthinusBosman made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4049
* @frizat82 made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4174
* @Tschaeeens made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4203

# [3.33.0](https://github.com/Maintainerr/Maintainerr/compare/v3.32.0...v3.33.0) (2026-11-20)


## Highlights
- Add configurable overlay scope for TV show collections to reduce processing overhead (#3990).
- Add TMDB franchise properties for movies to rule groups (#4096).

## Features
- Add Romanian language support (#4115).

## Fixes
- Ensure UI loads correctly and return 404 for unknown API routes when using `BASE_PATH` (#4134, #4123).

## Performance
- Replace deprecated `axios-retry` with internal retry logic for outbound requests (#4133).

## Database migrations
- Add `overlayScope` column to the `collection` table.

## Internal
- Update rules regression matrix to support Suites 4 types (#4103).

## Dependencies
- Update 50 dependencies including NestJS, Vite, Axios, and ESLint.

## New Contributors
* @buzera made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3990
* @luuvasara made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4096

# [3.32.0](https://github.com/Maintainerr/Maintainerr/compare/v3.31.0...v3.32.0) (2026-11-05)


## Highlights
- Remove downloads that have seeded for 14 days regardless of ratio when no client limit is set (#4066).
- Apply Plex connection settings immediately without requiring a restart (#4069).

## Features
- Include media server ID and path in *arr not-tracked warnings to assist with identification (#4065).
- Add support for Russian and Traditional Chinese languages (#4064).

## Fixes
- Revoke Plex tokens at plex.tv when clearing credentials instead of only removing them locally (#4038).
- Display correct sizes for Emby show and season collections (#4067).
- Correct ZFS pool free space calculation when multiple datasets are present (#4068).

## Internal
- Patch vulnerable dependencies and repair the image scan (#4071, #4072).

## Dependencies
- Update 56 dependencies including @tanstack/react-query, axios, nestjs, and typescript-eslint.

## New Contributors
* @deduparr-dev made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/4038

# [3.31.0](https://github.com/Maintainerr/Maintainerr/compare/v3.30.2...v3.31.0) (2026-10-21)


### Features

- feat(rules): add Seerr watchlist rules (#3975)

### Fixes

- fix: build the image on Node 26.12.1 to distrust compromised eMudhra CAs (#3994)
- fix: ship patched Alpine packages and remove flagged dependencies (#3983)
- fix(sonarr): match an episode by its file before its numbers or TVDB id (#3897)
- fix(plex): avoid metadata augmentation during rule evaluation (#3977)
- fix(tvdb): log in again after a failed login (#3964)
- fix(tvdb): start while TVDB is unreachable (#3963)

### Dependencies

- 24 dependency updates (knip, nodemailer, konva, @tanstack/eslint-plugin-query, follow-redirects, jsdom, @tanstack/react-query, @hookform/resolvers, @eslint-react/eslint-plugin, @jellyfin/sdk, …)

# [3.30.2](https://github.com/Maintainerr/Maintainerr/compare/v3.30.1...v3.30.2) (2026-10-18)


## Highlights
- Maintainerr now starts correctly when the `TZ` environment variable is empty by defaulting to UTC (#3934).
- Tracearr connection test and server discovery now use the `/servers` endpoint, requiring Tracearr 2.7.0 (#3960).

## Fixes
- Sonarr and Radarr tag rules now skip items when tag lists cannot be read instead of incorrectly evaluating them (#3935).

## Dependencies
- 62 dependency bumps including @eslint-react/eslint-plugin, zod, @typescript-eslint/eslint-plugin, eslint-plugin-jest, konva, vitest, nestjs, @tanstack/react-query, @swc/core, @types/lodash, @tanstack/eslint-plugin-query, prettier, react-hook-form, nodemailer, typescript-eslint, vite, knip, @types/node, typeorm, and rolldown.

# [3.30.1](https://github.com/Maintainerr/Maintainerr/compare/v3.30.0...v3.30.1) (2026-10-03)


## Highlights
- Fix Emby metadata refresh for items with numeric IDs (#3878).
- Prevent Seerr requests from being deleted if they cover seasons still present on disk (#3881).
- Ensure unreadable shows or seasons retain existing properties during rule runs instead of resetting (#3877).

## Fixes
- Update Docker base image and remove unused packages to reduce vulnerability surface (#3882).
- Maintain correct join operators in rule groups when a media-server switch invalidates the first rule (#3875).

## Internal
- Enable daily vulnerability scanning for published images (#3883).
- Add test coverage for leftover-folder path guards and maintenance prunes (#3873, #3872).
- Add test coverage for Emby collection writes and media-server switch resets (#3871, #3874).
- Optimize test suite execution to reduce resource usage and runtime (#3870).

## Dependencies
- 5 dependency bumps: typescript-eslint, @typescript-eslint/parser, @eslint-react/eslint-plugin, @swc/core, @typescript-eslint/eslint-plugin.

# [3.30.0](https://github.com/Maintainerr/Maintainerr/compare/v3.29.0...v3.30.0) (2026-10-01)


### Database migrations

- `1790189908091-AddOmbiSettings.ts`
- `1790456691255-MoveExclusionTagToServers.ts`

### Features

- feat(ui): move service settings into a Services section (#3793)
- feat: add Ombi as a request service alongside Seerr (#3779)
- feat(rules): sort the rules page with the shared sort control (#3773)
- feat: sort media by the date it was added to the media server (#3771)
- feat(ui): show Tautulli and Tracearr watch statistics on the media modal (#3762)

### Fixes

- fix(streamystats): explain a rejected Jellyfin key on the connection test (#3862) (#3863)
- fix(streamystats): explain a rejected Jellyfin key on the connection test (#3862)
- fix(deps): patch the axios, nodemailer and brace-expansion advisories (#3860)
- fix(sonarr): match episodes by their TVDB id in rules and actions (#3857)
- fix(watch-stats): read the Streamystats panel past the cache (#3859)
- fix(services): redirect hidden service pages to the services hub (#3858)
- fix(plex): check a collection's order against Plex, not the cache (#3850)
- fix(settings): reject Ombi in the Seerr test, check Tautulli like Seerr (#3849)
- fix(settings): report unreadable settings and *arr lists as errors (#3847)
- fix(logs): write and read logs under DATA_DIR (#3835)
- fix(collections): sort a shared item by its earliest add date (#3834)
- fix(watch-stats): confirm the Tracearr server, read fresh, cancel on close (#3833)
- fix(notifications): fix agent switching, the webhook default and option help (#3832)
- fix(services): survive an unreadable agent list, prefetch the right page (#3831)
- fix(settings): check the Plex manual URL and keep typed service URLs (#3830)
- fix(settings): log why connection tests fail, give the daily check 60 s (#3828)
- fix(requests): match requests by media type and stop silent removal skips (#3827)
- fix(tags): keep shared *arr labels and untag every membership change (#3826)
- fix(deps): patch the multer, undici and nodemailer advisories (#3820)
- fix(emby): read dates and ratings for collection grids and search results (#3812) (#3813)
- fix(emby): read dates and ratings for collection grids and search results (#3812)
- fix(collections): sort shared Plex collections across every linked rule group (#3811)
- fix(servarr): match items in the *arr library when metadata providers cannot (#3801)
- fix(overlays): skip uploading overlay artwork that is already current (#3797)
- fix: standardize service connection tests and settings (#3795)
- fix(ui): standard buttons and labels on the service pages (#3794)
- fix(collections): remove the *arr membership tag when an item leaves the collection (#3781)
- fix(ui): describe the movie action in the trigger rule action prompt (#3763)

### Refactors

- refactor(ui): break the router import cycle that failed hot updates (#3846)

### Other

- docs: test from /workspace and stop recommending migration:revert (#3836)
- docs: clarify PR workflow and validation guidance (#3800)
- docs: describe the devbox podman socket and refresh the environment facts (#3818)
- docs(readme): thank backers above the backers image (#3772)
- docs(readme): add backers, storage savings pitch and maintainer years (#3772)

### Dependencies

- 67 dependency updates (dompurify, turbo, @eslint-react/eslint-plugin, nestjs, @types/node, nodemailer, openpgp, sharp, moment, brace-expansion, …)


## New Contributors
* @mrhard9090 made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3781

# [3.29.0](https://github.com/Maintainerr/Maintainerr/compare/v3.28.0...v3.29.0) (2026-09-16)


## Highlights
- Trigger a targeted media server folder rescan immediately after an *arr delete to ensure items are removed from libraries without waiting for a full scan (#3720).
- Optimize collection size calculations to perform one sweep per collection instead of one per removed item, preventing media server flooding (#3718).

## Dependencies
- Update 18 dependencies including yaml, nodemailer, konva, @types/node, react-konva, lingui, compression, @jellyfin/sdk, @babel/core, react-hook-form, @lingui/vite-plugin, rolldown, knip, vite, @lingui/babel-plugin-lingui-macro, zod, react, and @nestjs/schematics.

# [3.28.0](https://github.com/Maintainerr/Maintainerr/compare/v3.27.0...v3.28.0) (2026-09-11)


## Highlights
- Add support for Transmission as a download client for job cleanup (#3693).
- Correct the seeding time unit comparison for qBittorrent and ensure unlimited downloads seed for at least 23 hours (#3692).

## Features
- Add Podman Quadlet example to the README (#3694).

## Fixes
- Read no download client as null instead of defaulting to qBittorrent (#3714).
- Clear the download client URL when the client type changes.
- Honour forced request removal for delete-show-if-empty actions (#3691).

## Database migrations
- Added `download_client_type` column to the settings table.
- Updated the `download_client_type` column to allow null values.

## Dependencies
- Bumped 25 dependencies including typescript-eslint, typeorm, and vitest.

## New Contributors
* @MartyPortatoes made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3693

# [3.27.0](https://github.com/Maintainerr/Maintainerr/compare/v3.26.0...v3.27.0) (2026-09-05)


## Highlights
- Resolved an issue where items were incorrectly marked as manual in collections, preventing rule-based removal (#3636).
- Added new watcher list rules for Plex, Jellyfin, and Emby to filter by users who watched media since it was added (#3532).

## Fixes
- Read the Sonarr episode list fresh before unmonitoring or deleting files (#3676).
- Increase HTTP timeouts to prevent premature deletion failures during large media server operations (#3674, #3673).
- Improve UI error reporting for bulk actions to provide specific failure reasons (#3643).
- Drop rule-removal markers when a collection stops syncing (#3644).
- Correctly identify custom collections as siblings when guarding adoption (#3641).
- Clear cached collection children after a Plex collection mutation (#3640).
- Treat an unset deletion window as never instead of immediately (#3639).
- Report additions that failed due to missing media server collections (#3638).
- Prevent stale-link resync from incorrectly marking manual collection members as manual (#3637).
- Prevent calendar month skipping when navigating dates (#3635).

## Database migrations
- Added a `direction` column to the `collection_media_rule_removal` table to track pending removal actions.

## Internal
- Refactor bulk outcome reporting to use the outcome object directly (#3654).
- Refactor rule capability checks to query server capabilities instead of server type (#3642).
- Transpile NestJS packages to support ESM under Jest (#3628).

## Dependencies
- Updated 34 dependencies including NestJS, Jest, and various ESLint plugins.

# [3.26.0](https://github.com/Maintainerr/Maintainerr/compare/v3.25.0...v3.26.0) (2026-08-30)


## Highlights
- Add Sportarr metadata provider for league artwork and descriptions (#3606).
- Add season view date rules for Plex, Jellyfin, and Emby (#3531).

## Features
- Read native Sportarr IDs stamped by media server agents (#3604).

## Fixes
- Fix Fider users endpoint pagination (#3623).
- Fix metadata provider ID parsing for non-numeric values (#3620).
- Fix settings repository reads to properly await database operations (#3614).
- Fix HTTP rate limiting and retry policy to respect declared wait times (#3613).
- Fix Sportarr metadata availability, refresh behavior, and UI display (#3606).
- Fix telemetry prompt to respect existing environment configuration (#3608).

## Internal
- Document Playwright evidence expectations and outbound HTTP rules (#3612, #3613).
- Document Podman devbox confinement (#3531).
- Update Sportarr ID helpers and metadata hub specifications (#3604, #3606).
- Refactor UI refresh logic (#3606).

## Dependencies
- 9 dependency bumps including nestjs, typescript-eslint, eslint, and @tanstack/react-query.

## New Contributors
* @whitestrake made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3531

# [3.25.0](https://github.com/Maintainerr/Maintainerr/compare/v3.24.0...v3.25.0) (2026-08-25)


## Highlights
- Added anonymous weekly telemetry to help development track usage (#3582).
- Added a per-collection option to keep collections local to Maintainerr without syncing to the media server (#3579).

## Features
- Added telemetry schedule visibility and support for the `TELEMETRY=off` environment variable (#3592).

## Fixes
- Improved modal and dialog layout, including consistent close controls and improved responsiveness (#3595, #3600).
- Fixed telemetry consent prompt to only appear for existing installs (#3599).
- Fixed Monaco editor loading by serving it locally and compressing assets (#3592).
- Removed telemetry information from the About page (#3592).
- Fixed collection teardown logic to prevent accidental deletion of shared collections when settings change (#3579, #3583).
- Fixed *arr exclusion tag application when multiple instances are configured (#3578).

## Database migrations
- Added `keepInMaintainerrOnly` column to the collection table.
- Added `telemetryEnabled` column to the settings table.

## Internal
- Updated CI to allow the release PR to carry Weblate translations.

## Dependencies
- Updated 8 dependencies including react-hook-form, vite, and vitest.

# [3.24.0](https://github.com/Maintainerr/Maintainerr/compare/v3.23.0...v3.24.0) (2026-08-21)


## Highlights
- Make the remaining UI strings translatable to support full localization (#3510).
- Automatically label issues and pull requests by media server to improve triage (#3562).

## Features
- Report upstream API endpoint drift to detect breaking changes early (#3541).
- Link untranslated text hints to the Weblate engagement page (#3560).

## Fixes
- Overlays: queue reverts behind runs, guard countdown math (#3558), and ensure reset removes all drawn elements (#3557).
- Overlays: propagate episode countdowns to series when Plex hides seasons (#3534) and map templates to visible artwork regions (#3533).
- Prevent collections from being incorrectly matched as movies (#3550).
- CI: gate labels on precision checks (#3567), honour pinned servers on BoxSet reports, and drop unused AI_MODEL_ENDPOINT passthrough (#3566).
- UI: fix layout viewport overflow, clipped panel labels, and sort order (#3560).
- UI: remove BETA wording from the About page (#3553).
- i18n: give layer-visibility toggle unique Show/Hide strings (#3554).
- i18n: reject translations that change ICU argument structures (#3548) or fail to compile (#3546).
- i18n: decode catalogs using pofile-ts to ensure validator matches runtime (#3510).
- CI: fix review job crashes by installing pofile-ts dependencies (#3547).
- UI: restore reachable loading states and fix event stream handling (#3510).

## Internal
- Document Jellyfin 12 changes and collection collapsing safety (#3572, #3573).
- Add translation status badge to README (#3572).
- Refactor i18n parsers, apply formatting, and harden review tooling (#3510).
- Fix release sync issues and judge checks by newest runs (#3541).

## Dependencies
- Bump 10 dependencies including @nestjs/swagger, konva, and @swc/core.

# [3.23.0](https://github.com/Maintainerr/Maintainerr/compare/v3.22.1...v3.23.0) (2026-08-17)


## Highlights

- Add `lastPlayedAt` rule for Plex, Tautulli, Tracearr, Streamystats, Jellyfin, and Emby (#3505, #3508).
- Implement UI translation pipeline using Lingui and add initial translated strings (#3486, #3488).
- Enable overlay countdowns on media items that leave the library alongside collection members (#3471).

## Features

- Include media type, title, and provider IDs in webhook media item payloads (#3464).

## Fixes

- Restrict overlay countdowns to only appear on media that the rule is configured to delete (#3514, #3515).
- Batch collection removal notifications to prevent webhook rate limiting (#3500, #3506).
- Ensure Fider bot re-checks post status before writing to prevent updates on closed requests (#3499).
- Improve calendar display by correctly naming seasons scheduled for removal (#3472).
- Clarify overlay template modes in the UI to distinguish between poster and title card templates (#3475).
- Rescue missing Swedish translation strings and improve catalog validation (#3490, #3491).

## Performance

- Optimize Test Media runs by preventing redundant Tracearr history re-reads (#3483).

## Internal

- Update CI workflows to handle retired GitHub Models and Gemini endpoints (#3492, #3497).
- Harden CI security and translation review processes (#3487, #3489, #3494, #3495, #3517).
- Improve CI reliability with retry logic for model endpoints (#3528, #3529).

## Dependencies

- Update 25 dependencies including rolldown, turbo, and vite.

## New Contributors
* @jamcalli made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3464
* @hosted-weblate[bot] made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3493
* @dmunozv04 made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3505

# [3.22.1](https://github.com/Maintainerr/Maintainerr/compare/v3.22.0...v3.22.1) (2026-08-09)


### Fixes

- fix: add search results to a collection, and exclude globally from a collection page (#3453)
- fix(collections): size a collection in one read, not a request per item (#3449) (#3451)
- fix(tracearr): keep watcher rules working and re-check a stale server binding (#3450)
- fix(ui): keep the glass panels blurred in the production build
- fix(tracearr): bind to the Tracearr server that tracks the managed media server (#3446)
- fix(ui): drop the Tracearr-only unconfigured warning

### Performance

- perf(maintenance): clear the daily sweeps with one read, not one per row (#3452)

### Other

- test(ui): catch a vendor prefix written after its standard property

### Dependencies

- 1 dependency update (dompurify)

# [3.22.0](https://github.com/Maintainerr/Maintainerr/compare/v3.21.1...v3.22.0) (2026-08-07)


### Database migrations

- `1785714034481-AddTracearrSettings.ts`

### Features

- feat(ui): keep the media actions reachable while the grid scrolls (#3443)
- feat(collections): studio sorting for Plex, and manual/excluded sorts on collection media (#3430)
- feat(media-server): read metadata for many items in one request (#3432)
- feat(rules): scope watch statistics to one user (#3426)
- feat: bulk media actions from one shared modal (#3411)
- feat(notifications): notify when a Maintainerr update is available (#3414)
- feat: add studio rules, sorting, and bulk exclusions (#3393)
- feat(rules): add Tracearr watch history application (#3387)

### Fixes

- fix(download-client): keep the qBittorrent session on 5.2+ (#3437) (#3438)
- fix: address release-review findings across rules, collections and integrations (#3436)
- fix(collections): read collection media parents in one request (#3435)
- fix(seerr): keep the other seasons' requests when one has none (#3433)
- fix(collections): keep the enrichment reads under SQLite's parameter cap (#3431)
- fix(plex): read collection children ids from the listing, not per child (#3429)
- fix(seerr): only report a removal or a sync that actually happened (#3428)
- fix(settings): normalise trailing slashes off service URLs instead of rejecting them (#3422)
- fix: reject the identifiers that turn a single delete into a bulk one (#3420)
- fix(rules): scope Sonarr season rules to the season being evaluated (#3419)
- fix(seerr): key the forced media removal on the collection type (#3418)
- fix(sonarr): require a season number before any season-scoped action (#3417)
- fix(emby): user-scope the item reads that decide a collection's fate (#3413)
- fix: harden the appliance against cross-origin reads, unvalidated settings bodies, HTML in email and world-writable code (#3407)
- fix(rules): say which integration a stalled rule group is waiting on (#3402)
- fix(rules): keep items that cannot be looked up out of NOT_EXISTS matches (#3406)
- fix(rules): keep Plex watchlist rules working when a user's watchlist is private (#3400)
- fix(rules): stop a failed arr disk space read counting as a real figure (#3401)
- fix(rules): stop shows without a league alias pinning Sportarr rules forever (#3405)
- fix(rules): stop items with no external IDs pinning arr and Seerr rules forever (#3403)

### Refactors

- refactor(rules): name the rule group DTO for what it holds (#3425)

### Other

- docs(release-review): audit the dependency tree before tagging
- test(jellyfin): cover the batch metadata read, with a date the clock cannot move
- test(emby): stop the metadata parity test racing the clock (#3434)
- test(ui): unmount rendered components after every test in one place (#3409)

### Dependencies

- 17 dependency updates (@typescript-eslint/eslint-plugin, @typescript-eslint/parser, typescript-eslint, rolldown, globals, @hookform/resolvers, fast-uri, nodemailer, react-hook-form, @types/lodash, …)

# [3.21.1](https://github.com/Maintainerr/Maintainerr/compare/v3.21.0...v3.21.1) (2026-08-02)


### Fixes

- fix(rules): answer a status code when a rule group cannot be saved, and drop the add modal's fetch effects (#3385)
- fix(collections): report manual add failures, and the defects that cause them (#3383)
- fix(collections): add a whole show to a season or episode collection (#3381) (#3382)

### Dependencies

- 2 dependency updates (js-yaml, brace-expansion)

# [3.21.0](https://github.com/Maintainerr/Maintainerr/compare/v3.20.1...v3.21.0) (2026-08-01)


### Database migrations

- `1785498159951-AddCollectionLeftoverCleanup.ts`

### Features

- feat(actions): clean up dangling symlinks left by a per-file *arr delete (#3377)
- feat: clean up leftover media folder after a per-file *arr delete (#3200)
- feat(metadata): number season and episode posters and resolve their metadata (#3366)

### Fixes

- fix(actions): keep the leftover-cleanup fences intact on a failed listing (#3375)
- fix(actions): stop claiming a media-server delete strands the folder (#3373)
- fix: make the delete and prefetch logs report what actually happened (#3372)
- fix(actions): report the leftover-cleanup skip for items not tracked in the *arr (#3371)
- fix(ui): stop nesting the in-use rule list inside a paragraph
- fix: add missing space in the take-action-after-days hint

### Performance

- perf(media-server): scope the watch-history prefetch to the library being evaluated (#3368)

### Refactors

- refactor: drop underscore-prefixed identifiers (#3367)

### Other

- docs: drop the contributor notes; the code is the reference
- docs: move contributor notes out of docs/ into .github/notes
- docs: drop the duplicated collection-poster page for the docs site
- docs: drop the in-repo leftover-cleanup page for the docs site
- docs: make the TypeORM migration commands actually runnable

# [3.20.1](https://github.com/Maintainerr/Maintainerr/compare/v3.20.0...v3.20.1) (2026-07-30)


## Highlights
- Fixed Jellyfin and Emby metadata handling to prevent incorrect rule matches when metadata reads fail (#3364).
- Improved performance for Jellyfin and Emby by caching per-item metadata reads, reducing redundant requests (#3355, #3363).
- Resolved issues with Plex collections being duplicated or orphaned, ensuring accurate synchronization (#3344, #3353).

## Fixes
- Fixed Jellyfin and Emby metadata handling to fail closed when metadata reads fail, preventing incorrect rule matches (#3364).
- Fixed Plex watched-state rules to use native watched state, resolving inaccuracies in rule matching (#3352).
- Fixed issues with media server collections being duplicated or orphaned, and resolved errors with manual collections not being recognized (#3344, #3353).

## Performance
- Improved Jellyfin performance by serving container favorites from the watch snapshot, reducing redundant requests (#3356, #3357).
- Improved Jellyfin and Emby performance by caching per-item metadata reads, significantly reducing redundant metadata requests (#3355, #3363).

## Dependencies
- Updated 5 dependencies, including notable packages: jsdom, @eslint-react/eslint-plugin, vite, @vitejs/plugin-react, and @swc/core.

## New Contributors
* @noahphex made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3352

# [3.20.0](https://github.com/Maintainerr/Maintainerr/compare/v3.19.0...v3.20.0) (2026-07-29)


## Highlights
- Added Sportarr as a native application connection, enabling direct integration with its API and introducing a "Has upcoming events" rule property for shows (#3306, #3335).
- Improved Jellyfin watch state resolution, reducing API calls and improving performance for show-level watch properties (#3337, #3345, #3346).

## Features
- Added Sportarr as a native application connection (#3306).
- Introduced a "Has upcoming events" rule property for shows in Sportarr (#3335).

## Fixes
- Linked the Sportarr docs button to its specific section in the settings modal.
- Ensured the newest entry is displayed in the log viewer (#3343).
- Fixed overdue items being deleted despite postponed deletion dates (#3334).
- Prevented handler-removed items from being re-adopted as manual collection members (#3327).
- Updated postpone logs to display media titles instead of raw IDs (#3326).

## Performance
- Optimized Jellyfin watch state resolution to reduce API calls for show-level watch properties (#3337, #3345, #3346).

## Database migrations
- Added a new `sportarr_settings` table for Sportarr configuration.
- Updated the `collection` table to include `sportarrSettingsId` and `sportarrQualityProfileId` columns.

## Internal
- Minor follow-up fixes and improvements for Sportarr integration (#3335).

## Dependencies
- Updated 13 dependencies, including notable packages like `@types/node`, `react-router-dom`, and `better-sqlite3`.

## New Contributors
* @Sportarr made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3306

# [3.19.0](https://github.com/Maintainerr/Maintainerr/compare/v3.18.0...v3.19.0) (2026-07-27)


## Highlights
- Added per-item postpone deletion capability for collections, enabling external tools to manage media retention without disabling automatic deletion (#3289).
- Fixed transient internet lookup failures that previously emptied collections and reset deletion countdowns (#3318).
- Improved rule evaluation performance by memoizing metadata id-resolution across multiple services (#3287, #3290).

## Features
- Added per-item postpone deletion capability for collections, including an authenticated API endpoint and admin-UI control (#3289).

## Fixes
- Prevented transient internet lookup failures from emptying collections and resetting deletion countdowns (#3318).
- Stopped re-adopting rule-removed orphans as manual members in collections (#3298).
- Removed orphaned `@semantic-release/error@^3.0.0` from the lockfile (#3317).

## Performance
- Memoized metadata id-resolution during rule evaluation to reduce redundant calls across multiple services (#3287, #3290).
- Raised default cache key ceiling to 1200 for improved API response caching during rule sweeps (#3284, #3286).

## Database migrations
- Added `collection_media_rule_removal` table with unique indexing to track rule-based media removal from collections.

## Internal
- Bounded external API response cache key counts to prevent memory exhaustion during bulk rule sweeps (#3284, #3286).

## Dependencies
- 27 dependency updates, including major bumps for `@semantic-release/git`, `@typescript-eslint/parser`, and `@semantic-release/changelog`.

# [3.18.0](https://github.com/Maintainerr/Maintainerr/compare/v3.17.1...v3.18.0) (2026-07-18)


## Highlights
- Fixed Jellyfin season-level watch marks propagating to rule getters, resolving staleness in the watch cache (#3281).
- Added Seerr requester names to the "Media About to be Handled" notification (#3270).
- Improved Plex watch-history prefetching by showing progress updates during long sweeps (#3255).

## Features
- Added Seerr requester names to the "Media About to be Handled" notification (#3270).

## Fixes
- Fixed Jellyfin season-level watch marks propagating to rule getters, resolving staleness in the watch cache (#3281).
- Applied the watched threshold in Tautulli `sw_lastWatched` rule filters (#3264).
- Fixed "Media Handled" notifications to display the media title instead of a generic message (#3263).
- Improved Plex watch-history prefetching by showing progress updates during long sweeps (#3255).
- Fixed collection membership reconciliation to fail closed on collection-children read failures across all media servers (#3248).
- Updated Docker container to launch the server directly via `node` instead of `npm run start` to avoid unnecessary processes and log noise.

## Dependencies
- Updated 25 dependencies, including @nestjs/swagger, typescript-eslint, and prettier.

# [3.17.1](https://github.com/Maintainerr/Maintainerr/compare/v3.17.0...v3.17.1) (2026-07-08)


## Fixes
- Fix Sonarr episode file deletion logic to handle slow or timed-out unmonitor PUT responses, ensuring files are deleted only after confirmation (#3229).

## Dependencies
- Updated 14 dependencies, including @types/node, @typescript-eslint/eslint-plugin, and react-hook-form.

# [3.17.0](https://github.com/Maintainerr/Maintainerr/compare/v3.16.0...v3.17.0) (2026-07-05)


## Highlights
- Added new rule properties for Sonarr and Radarr, enabling advanced filtering and scoping capabilities for media management (#3095, #3222, #3223).
- Fixed server startup issue on older CPUs or minimal VM models by handling `sharp` library compatibility (#3184).
- Improved library reconciliation to handle transient errors and clarified error messaging for unavailable libraries (#3226).

## Features
- Added `seasonFileRank` rule property for Sonarr, enabling season-level rolling windows (#3223).
- Added `movieTitle` and `movieId` rule properties for Radarr, allowing movie-specific scoping (#3222).
- Added `episodeFileRank` rule property for Sonarr with `seriesTitle` and `seriesId` scoping (#3095).

## Fixes
- Hardened library reconciliation against transient errors and clarified error messaging for unavailable libraries (#3226).
- Fixed manual "Add to collection" for Jellyfin by supporting hex-GUID `context.id` (#3225).
- Updated rule-builder labels for rank properties to improve clarity and readability (#3224).
- Resolved issue where missing libraries were misinterpreted as empty during automatic collection creation (#3203, #3211).
- Addressed server crash during startup on pre-x86-64-v2 CPUs by handling `sharp` library loading (#3184).

## Performance
- Improved defense against potential code scanning alert related to untrusted checkout in GitHub Actions (#3209).

## Database migrations
- Backfilled the `operator` field in stored rules to ensure explicit values for section and within-section operators, preventing unintended behavior changes.

## Internal
- Documented `LOG_LEVEL` environment override and health probe endpoints (#3210).

## Dependencies
- Updated 28 dependencies, including `sharp`, `typescript-eslint`, `eslint`, and `prettier`.

## New Contributors
* @jackemcpherson made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3095

# [3.16.0](https://github.com/Maintainerr/Maintainerr/compare/v3.15.3...v3.16.0) (2026-06-28)


## Highlights
- Sonarr/Radarr tags can now be written from Maintainerr collections and exclusions (#3162).
- Fixed Seerr rule evaluation for large libraries by implementing bulk-prefetching (#3170).
- Resolved issue where Sonarr season array corruption caused incorrect `part_of_latest_season` rule results (#3169).

## Features
- Added functionality to write Sonarr/Radarr tags based on Maintainerr collections and exclusions (#3162).

## Fixes
- Increased Sonarr/Radarr ID lookup timeout to 20 seconds for slow servers (#3181).
- Fixed Seerr rule evaluation by bulk-prefetching requests to avoid rate-limiting and degraded matches (#3170).
- Prevented mutation of shared Sonarr season arrays, resolving incorrect `part_of_latest_season` rule results (#3169).
- Fixed collection log cleaning to avoid TypeORM errors on undefined `ruleGroup` (#3168).

## Database migrations
- Added `tagInArr` column to the `collection` table to support Sonarr/Radarr tagging.

## Dependencies
- Updated 24 dependencies, including notable packages: TypeScript, Prettier, Vite, and React Query.

# [3.15.3](https://github.com/Maintainerr/Maintainerr/compare/v3.15.2...v3.15.3) (2026-06-23)


## Highlights
- Improved Plex rule evaluation performance by prefetching watch history in bulk, reducing API calls and enhancing efficiency (#3082).
- Standardized UI action buttons with consistent corner radii, text styles, and theme colors (#3143, #3144).

## Fixes
- Log benign SSE client disconnects without a stack trace to reduce log noise (#3145).
- Initialize the active media server adapter immediately after a switch to prevent false connection-test failures.
- Dropped BETA tag from notifications and marked download client as BETA.
- Fixed `ExecuteButton` corner radius to align with the shared `Button` component (#3144).
- Standardized action buttons on the shared `Button` component and ensured consistent theme colors (#3143).
- Explicitly installed corepack in the dev container for compatibility with Node 26+ (#3141).

## Performance
- Optimized Plex rule evaluation by prefetching watch history in bulk, reducing redundant API calls (#3082).

## Internal
- Updated documentation for the development environment, including devbox workflows and agent confinement models.
- Fixed stale workspace path in agent documentation (/home/maintainerr-dev -> /workspace).

## Dependencies
- Updated 1 dependency: explicitly installed corepack for Node 26+ compatibility.

# [3.15.2](https://github.com/Maintainerr/Maintainerr/compare/v3.15.1...v3.15.2) (2026-06-20)


## Highlights
- Fixed transient failure handling for Sonarr and Radarr lookups, preventing data loss during rule evaluations under heavy load (#3125, #3128, #3139).
- Resolved issues with Jellyfin/Emby automatic collections, ensuring proper handling of empty collections and preventing resurrection of deleted media-server links (#3129, #3134, #3135, #3137).
- Improved Streamystats watchlist handling by inheriting parent show information for season/episode-level rules, preventing unintended deletions or unmonitoring (#3127, #3133).

## Fixes
- Fixed transient failure handling for Sonarr and Radarr lookups, ensuring fail-closed behavior to prevent data loss during rule evaluations under heavy load (#3125, #3128, #3139).
- Resolved issues with Jellyfin/Emby automatic collections:
  - Fixed empty collections not healing properly for Jellyfin/Emby servers (#3129, #3134).
  - Prevented resurrection of deleted media-server links when handling empty collections (#3135).
  - Removed redundant empty-collection delete logic for Jellyfin/Emby, retaining only the repopulation path (#3137).
- Improved Streamystats watchlist handling by inheriting parent show information for season/episode-level rules, preventing unintended deletions or unmonitoring (#3127, #3133).

## Dependencies
- Updated 12 dependencies, including @types/node, sharp, @faker-js/faker, and typescript-eslint.

# [3.15.1](https://github.com/Maintainerr/Maintainerr/compare/v3.15.0...v3.15.1) (2026-06-17)


## Highlights
- Fixed Plex `sw_lastWatched` getter to correctly return `null` for shows never watched, resolving a `TypeError` when accessing empty watch history (#3102).
- Fixed Emby collection creation to include an initial item, avoiding HTTP 500 errors for empty collections (#3097).
- Fixed Radarr import-list exclusions to correctly handle "already excluded" HTTP 400 responses as success (#3096, #3099).

## Fixes
- Fixed Plex `sw_lastWatched` getter to correctly return `null` for shows never watched, resolving a `TypeError` when accessing empty watch history (#3102).
- Fixed Emby collection creation to include an initial item, avoiding HTTP 500 errors for empty collections (#3097).
- Fixed Emby collection creation to skip remote creation for empty collections, preventing HTTP 500 errors (#3098).
- Fixed Radarr import-list exclusions to correctly handle "already excluded" HTTP 400 responses as success (#3096, #3099).
- Fixed Radarr exclusion handling to avoid misreporting non-duplicate validation errors as success (#3099).
- Fixed Plex collections to self-heal when stale/corrupt records reject every item add (#3094).
- Fixed metadata resolution for movie/show IDs to correctly resolve from the item itself instead of its parent (#3100).

## Performance
- Increased timeout for `OverlayRenderService` render tests to avoid CI flakiness during sharp-based image processing (#3101).

## Internal
- Updated README feature wording.

## Dependencies
- 23 dependency updates, including nodemailer, @typescript-eslint/parser, axios, @nestjs/typeorm, sharp, and semantic-release.

# [3.15.0](https://github.com/Maintainerr/Maintainerr/compare/v3.14.0...v3.15.0) (2026-06-09)


## Highlights
- Added functionality to delete items from the download client and manage collection membership within the media server.
- Optional integration for qBittorrent to remove completed downloads when Radarr/Sonarr deletes media (#3054).
- Plex connection fixes: updated server discovery to use v2 API and improved connection probe reliability (#3063).

## Features
- Added item deletion and collection management features in the media server.
- Optional download-client integration for qBittorrent to clean up completed downloads when Radarr/Sonarr removes media (#3054).

## Fixes
- Fixed Plex connection probe to use `/identity` endpoint and updated server discovery to use v2 API resources (#3063).
- Resolved overlay rendering issues with uniform style scaling, rotation anchoring, and improved font register logging (#3057).
- Improved metadata handling to retain media-server IDs unless corroborated by provider data, with additional checks for year agreement (#3011).

## Database migrations
- Added new columns to the `settings` table for download client configuration, including URL, credentials, and deletion settings.

## Internal
- Removed unused Plex API helpers: `getWatchlist` and `getDiscoverDataUserState` (#3064).

## Dependencies
- Updated 8 dependencies, including `typescript-eslint`, `@types/node`, and `react-hook-form`.

# [3.14.0](https://github.com/Maintainerr/Maintainerr/compare/v3.13.0...v3.14.0) (2026-06-05)


## Highlights
- Added `/api/health` endpoints with liveness and readiness checks for monitoring and integration with tools like Kubernetes and Docker Compose (#3029).
- Collection handler now skips media currently being streamed to avoid disrupting active viewers (#3027).
- Fixed issue where saving log settings would overwrite an active `LOG_LEVEL` environment variable override (#3053).

## Features
- Added `/api/health` endpoints with liveness and readiness checks (#3029).
- Collection handler now skips media currently being streamed (#3027).
- Logging system now honors the `LOG_LEVEL` environment variable on startup (#3030).

## Fixes
- Fixed issue where saving log settings would overwrite an active `LOG_LEVEL` environment variable override (#3053).
- Validated webhook URL schemes to prevent invalid or potentially harmful requests (#3031).
- Fixed issue where rule groups lost collection links and visibility on partial updates (#3045, #3046).
- Fixed issue with manual collections not being found across libraries on Jellyfin/Emby (#3026, #3042).
- Resolved issue where deleted media remained stuck in Jellyfin/Emby collections and caused repeated processing errors (#3023, #3024, #3040).
- Fixed issue where Seerr requests for episode rules incorrectly deleted entire season requests (#3015).
- Improved error notifications for collection handling failures to include the name of the failing collection (#3013).
- Used Radarr bulk exclusions endpoint to avoid duplicate 400 errors when adding exclusions (#3012).

## Performance
- Pruned media that no longer exists on the media server to improve collection handling efficiency (#3023, #3040).

## Internal
- Refreshed README with updated features, deployment examples, and credits (#3048).
- Clarified that a missing `yarn` command indicates a stale `node_modules` directory.

## Dependencies
- Updated 20 dependencies, including `@typescript-eslint/parser`, `react-router-dom`, `axios`, and `vite`.

## New Contributors
* @Arvuno made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/3029

# [3.13.0](https://github.com/Maintainerr/Maintainerr/compare/v3.12.1...v3.13.0) (2026-05-28)

## Global vs scoped exclusions

Exclusions are now either global (everywhere) or per-group - not both. Setting a global exclusion replaces any per-group ones for that item. If you later remove the global exclusion, you'll need to re-add the per-group ones.

## Per-group exclusions stay in their group

Per-group exclusions used to hide an item in every group. They now apply only to the group you set them in, so items you excluded in one group may start showing up in others. Existing exclusions aren't auto-converted - to exclude something everywhere, use a global exclusion.

## Rule section operators

A section without an operator used to be treated as AND; it's now OR instead. Existing rules are migrated automatically so they keep evaluating the same way.

If a multi-section rule wasn't matching as you expected, this is probably why. The operator between sections is now visible in the rule editor, and new rules need an explicit operator on every section after the first.

**This migration is not reversible.**

## Highlights
- Added metadata fallback for rules when series are absent from Sonarr, using the configured metadata provider (#3002).
- Introduced Streamystats watchlist rule properties for Jellyfin, enabling watchlist-based rules (#2977).
- Fixed OR rule sections incorrectly evaluated as AND due to operator coercion, ensuring accurate rule logic (#2971).
- Scoped exclusions to their rule group under TypeORM 1.0, resolving latent bugs (#2991).

## Features
- Added Plex rule for "Amount of episodes marked as watched" (#2975).
- Added Streamystats watchlist rule properties for Jellyfin (#2977).
- Adopted Tailwind CSS v4 and implemented related UI enhancements.

## Fixes
- Fixed OR rule sections incorrectly evaluated as AND due to operator coercion (#2971).
- Prevented Plex auth drop when plex.tv is unreachable (#2996).
- Improved rule import robustness for YAML and community rules across media servers (#2986, #2976).
- Fixed HTTP 414 errors when creating large collections by batching item additions (#3001).
- Resolved navigation issues in the UI for global-exclusion warning links.
- Omitted empty Discord embed thumbnails to prevent webhook failures.
- Fixed styling and crash issues in Test Media search and unary-rule comparisons (#2978).

## Performance
- Improved cache hygiene for external API and metadata responses (#2972).

## Database migrations
- Backfilled the `operator` field in stored rules where it was previously null, ensuring explicit AND/OR values for accurate rule evaluation.

## Internal
- Refactored shared media getter rule helpers to reduce duplication (#2922).
- Unified form field styling into a single source for consistency.

## Dependencies
- Updated 14 dependencies, including notable packages like `typeorm`, `@tanstack/react-query`, and `@typescript-eslint/eslint-plugin`.

## New Contributors
* @stormshaker made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/2972
* @CampbellMG made their first contribution in https://github.com/Maintainerr/Maintainerr/pull/2975

# [3.12.1](https://github.com/Maintainerr/Maintainerr/compare/v3.12.0...v3.12.1) (2026-05-23)

## Highlights
- Added `ruleEvaluationFailed` field to `collection_media` table to track rule evaluation failures for collection media.
- Improved performance of rule evaluation by reducing concurrency and introducing deduplication for uncached media lookups.

## Features
- Added detailed error logging for Emby image upload failures, including server response body for better debugging.

## Fixes
- Resolved issue where Emby overlays would not revert after media was removed from a collection.
- Fixed incorrect rendering of overlay notification titles for Emby/Jellyfin movies.
- Corrected collection `ruleGroup` entity type in the server.
- Addressed issues with rule evaluation failure tracking for collection media.

## Performance
- Reduced `RULE_EVALUATION_CONCURRENCY` from 16 to 8 to prevent overloading co-located backends.
- Improved rule evaluation performance by deduplicating uncached Sonarr/Radarr identity lookups per run.
- Batched rule operand reads with bounded concurrency for better efficiency.
- Parallelized per-item Plex watch-history reads during rule execution.

## Database migrations
- Added `ruleEvaluationFailed` column to the `collection_media` table to track rule evaluation failures.

## Internal
- Renamed internal settings services and decoupled them into separate operations and data layers.
- Removed unused `forwardRef` imports from `SettingsModule` after refactoring.
- Added tests for `ArrLookupCache` deduplication and eviction on failure.
- Added tests to ensure fresh series reads during empty-show cleanup.

## Dependencies
- Updated 13 dependencies, including nodemailer, glob, qs, postcss, @hookform/resolvers, typescript-eslint, and vite.

# [3.12.0](https://github.com/Maintainerr/Maintainerr/compare/v3.11.2...v3.12.0) (2026-05-21)

## Highlights
- Added Emby as a third supported media server, alongside Plex and Jellyfin (#2911).
- Introduced Jellyfin-only Streamystats integration, including a new settings tab and per-user stats panel (#2923).
- Fixed Emby library size computation and collection metadata updates to follow documented API behavior (#2924).

## Breaking Changes
- None.

## Features
- Added Emby as a third supported media server (#2911).
- Introduced Jellyfin-only Streamystats integration, including a new settings tab and per-user stats panel (#2923).

## Fixes
- Fixed Emby library size computation and collection metadata updates to follow documented API behavior (#2924).
- Resolved transitive security vulnerabilities in dependencies.
- Fixed Emby library size computation to include MediaSources field.
- Prevented stored Jellyfin API key from being sent during Streamystats connection tests (#2925).
- Fixed Emby login error styling.
- Fixed Emby icon placement to align with existing UI logo patterns (#2924).
- Fixed overlays to keep ellipse anchored during drag and resize (#2938).
- Fixed settings forms to sync via react-hook-form values, resolving render loop issues.

## Performance
- None.

## Database migrations
- Added support for Emby by introducing new columns to the `settings` table: `emby_url`, `emby_api_key`, `emby_user_id`, and `emby_server_name`.
- Added support for Streamystats by introducing a new column `streamystats_url` to the `settings` table.

## Internal
- Replaced partial-cast query mocks in `CollectionDetailPage` tests with typed helpers (#2914).
- Documented GitHub CI workflow commands, including multi-architecture Docker build targets (#2912).
- Improved CI documentation drift scanner to include documentation-labeled items.

## Dependencies
- Updated 29 dependencies, including @tanstack/react-query, @vitejs/plugin-react, vitest, react-router-dom, and tar.

# [3.11.2](https://github.com/Maintainerr/Maintainerr/compare/v3.11.1...v3.11.2) (2026-05-14)

## Fixes
- Fixed an issue in Sonarr where the "Unmonitor and delete season + delete show if empty" action failed to delete the now-empty show after removing a season's files (#2897).

## Internal
- Restored missing release headers in changelog.
- Backfilled missing new contributor in release notes.
- Added `open_pr` input to the `docs-drift` workflow for drafting documentation PRs.

## Dependencies
- Updated 4 dependencies, including notable packages: @tanstack/eslint-plugin-query, zod, and jest.

# [3.11.1](https://github.com/Maintainerr/Maintainerr/compare/v3.11.0...v3.11.1) (2026-05-12)

## Highlights

- Fixed an issue where Jellyfin libraries with "Group films into collections" enabled caused BoxSet members to incorrectly toggle in and out of rule results (#2870).
- Improved error message for invalid Plex library section IDs to better guide users in resolving configuration issues (#2883).
- Enhanced custom collection UX by renaming tags for clarity and adding tooltips to explain collection handling options (#2882).

## Fixes

- Validated Jellyfin IDs before refresh to prevent errors (#2853).
- Improved error message when Plex library section ID is invalid (#2883).
- Resolved Jellyfin collection add/remove loop for BoxSet items (#2870).
- Clarified custom collection terminology and added warnings for disabling collection handling (#2882).
- Added explicit token permissions to the Fider move job to address CodeQL findings.
- Added environment gate to mitigate TOCTOU vulnerability in the release_pr workflow (#2879).
- Addressed transitive dependency vulnerabilities by adding Yarn resolutions for specific packages (#2881).

## Dependencies

- Updated 10 dependencies, including notable packages: vite, typeorm, and @typescript-eslint/eslint-plugin.

## New Contributors

- @blixten85 made their first contribution in #2881

# [3.11.0](https://github.com/Maintainerr/Maintainerr/compare/v3.10.2...v3.11.0) (2026-05-11)

## Highlights

- Added support for force-processing overlays and gated reset operations against concurrent processing runs (#2827).
- Improved collection sorting: collections now apply sort order on save and synchronize with the media server (#2860).
- Enhanced storage metrics: potential reclaimable storage is now split into movie, show, season, and episode panels (#2854).

## Breaking Changes

- None.

## Features

- Added force-processing support for overlay operations and gated reset operations against concurrent processing runs (#2827).
- Improved storage metrics by splitting potential reclaimable storage into movie, show, season, and episode panels (#2854).

## Fixes

- Fixed collection sorting to apply on save and synchronize with the media server (#2860).
- Resolved issue where excluding a single episode incorrectly excluded all episodes of the same show (#2867).
- Fixed storage metrics to merge shared volumes across hosts when byte-exact (#2852).
- Fixed Jellyfin retry ID check to align with pre-filter logic (#2853).
- Addressed issue where reclaimed bytes were not credited when `sizeBytes` was not yet cached (#2855).

## Performance

- None.

## Database migrations

- Added a new `mediaServerSort` column to the `collection` table to support media server-specific sorting.

## Internal

- Added typed TanStack Query test helpers and migrated UI spec mocks to use typed builders (#2863).
- Added an architecture overview document detailing the monorepo structure, runtime flow, and core components (#2817).

## Dependencies

- Updated 5 dependencies, including notable updates to TypeScript and typescript-eslint.

# [3.10.2](https://github.com/Maintainerr/Maintainerr/compare/v3.10.1...v3.10.2) (2026-05-08)

## Highlights

- Fixed incorrect version comparison logic that caused update notifications to fail for multi-digit version segments (#2838).
- Improved storage metrics by deduplicating reclaimable bytes and adding per-type cleanup byte counters (#2833).

# [3.10.1](https://github.com/Maintainerr/Maintainerr/compare/v3.10.0...v3.10.1) (2026-05-03)

## Fixes

- Resolved issue where collection rules re-added items immediately after removal due to stale rule inputs (#2837).
- Corrected version comparison logic for multi-digit segments to ensure accurate update notifications (#2838).

## Performance

- Enhanced storage metrics by deduplicating reclaimable bytes and excluding collections without `deleteAfterDays > 0` from calculations (#2833).

## Database migrations

- Added a `sizeBytes` column to the `collection_media` table to track media size.

## Dependencies

- Updated 8 dependencies, including react-router-dom, postcss, and axios.

## Fixes

- Fix EPIPE crash and stabilize canvas previews in overlays when clicking "Run now" or "Reset all overlays" (#2832).

## Dependencies

- Updated 6 dependencies, including notable upgrades to `axios`, `@tanstack/react-query`, and `zod`.

# [3.10.0](https://github.com/Maintainerr/Maintainerr/compare/v3.9.0...v3.10.0) (2026-04-30)

## Highlights

- Added a compact image picker in the overlay Properties panel, enabling image uploads for overlay Image elements directly from the UI (#2814).
- Fixed overlay template selection reverting to "Default" after saving a rule group by ensuring proper template loading behavior (#2815).
- Scaled overlay shape strokes in previews and renders to ensure consistent appearance between editor previews and server-rendered outputs (#2803).

## Features

- Added cumulative cleanup totals section to the Storage Metrics page, showing processed items, movies, and episodes over time (#2804).
- Enabled image uploads for overlay Image elements from the UI, with validation and automatic discovery of on-disk files (#2814).

## Fixes

- Tightened upload filename guards and improved error handling for missing directories in overlays.
- Replaced `Intl.ListFormat` with a manual helper to fix type-checking issues in the UI.
- Fixed overlay template selection persisting correctly after saving rule groups (#2815).
- Hardened server logging against `stdio` EPIPE errors to prevent crashes (#2812).

## Performance

- Scaled overlay shape strokes in previews and renders for consistent visual output (#2803).

## Internal

- Updated repository instructions to consolidate agent and Copilot guidance into `AGENTS.md` (#2813).
- Added new contributors to the changelog (#2806).

## Dependencies

- Updated 3 dependencies, including `rolldown`, `@tanstack/eslint-plugin-query`, and `knip`.

# [3.9.0](https://github.com/Maintainerr/Maintainerr/compare/v3.8.0...v3.9.0) (2026-04-29)

## Highlights

- Fix: Resolved a critical path traversal vulnerability in the log file download endpoint, preventing unauthorized file access.
- Feat: Added support for custom collection poster uploads, including endpoints for upload, fetch, and clear, with integration for Plex and Jellyfin (#2784).
- Feat: Introduced caching for Jellyfin collections and their children to reduce redundant queries during rule execution (#2800).

## Features

- Added support for ntfy.sh as a notification service (#2769).

## Fixes

- Fixed sticky "Collection handling is already running" error by improving lock cleanup and hardening rule executor job handling (#2801).
- Resolved server crash during overlay "Run Now" operations caused by broken streams or transient Plex upload failures (#2781).
- Fixed TypeScript configuration to unblock `tsc` and resolved hidden type errors in the UI (#2776).
- Addressed issues with overlay preset editing, cron discoverability, and tab gating (#2775).
- Added a request timeout for Plex API calls and improved error handling for watch-history retrieval (#2773).
- Fixed cross-rule contamination for automatic collections with the same title, ensuring proper collection linkage and item assignment (#2766).
- Deduplicated sibling-rule media events within a single rule-executor batch to prevent duplicate notifications.

## Internal

- Improved Fider triage workflows, including automated tagging, re-evaluation, and stale post handling.
- Enhanced release process by restoring version headers and adding a "New Contributors" section.

## Dependencies

- Updated 10 dependencies, including `typescript-eslint`, `react-hook-form`, and `nodemailer`.

## New Contributors

- @GitGitro made their first contribution in #2769
- @SmolSoftBoi made their first contribution in #2781
- @natekspencer made their first contribution in #2800

# [3.8.0](https://github.com/maintainerr/Maintainerr/compare/v3.7.0...v3.8.0) (2026-04-25)

## Highlights

- Added a new Storage Metrics dashboard for aggregating disk usage from Radarr/Sonarr root folders, deduplicating mounts, and surfacing reclaimable space. Includes accurate per-library size computation for Plex and Jellyfin.
- Introduced overlay templates and refactored the overlay system to include new entities, services, and controllers. Added an overlay editor, template management features, and a font upload endpoint.
- Introduced a Calendar page to the UI.
- Implemented drag-and-drop reordering for rules and sections in the Rule Creator, improving usability and state management.

## Breaking Changes

- Removed event-driven overlay processing for collections and rules. Overlays now run only on the overlay schedule or via explicit actions (#2733).

## Features

- Added drag-and-drop reordering for rules and sections in the Rule Creator.
- Added `collection_siblings_lastViewedAt` property to rules for aggregating the newest watched-at timestamp across a movie's collection siblings.

## Fixes

- Fixed `DELETE_SHOW_IF_EMPTY` in Sonarr to handle Seerr integration properly and added debug logs for cleanup skips (#2763).
- Fixed `useLockBodyScroll` behavior to address scrolling issues caused by simultaneous modal closures (#2749).
- Improved handling of watch history failures in Jellyfin and Plex, ensuring better error distinction and fail-closed behavior (#2744).
- Fixed multiple issues with overlays, including preserving the `isDefault` flag, resolving font mismatches, and improving overlay notifications (#2723).
- Fixed storage metrics to deduplicate same-host instances, improve badge colors, and refine capacity calculations for shared filesystems.
- Fixed collection item action handling to improve validation, serialization, and UI consistency (#2730).
- Fixed React hooks warnings by converting effect-driven data fetches to TanStack Query hooks and derived state (#2729).

## Performance

- Optimized storage metrics by deduplicating library sizes and improving error handling for Plex and Jellyfin (#2718).

## Database Migrations

- Added `overlay_templates` table for managing overlay templates.
- Added `overlay_settings` table for storing overlay configuration.
- Added `overlay_item_state` table for tracking overlay processing state, with a unique index on `collectionId` and `mediaServerId`.

## Internal

- Refactored the overlay system to support Jellyfin and align with the media server interface (#2756).
- Simplified Rule Creator state management and promoted shared button components.
- Retired the `ACTIONS_TOKEN` PAT in favor of GitHub App tokens for CI workflows (#2762).
- Updated release process to exclude chore commits from release notes and generate notes using GitHub Models (#2740).
- Added a docs drift report workflow to surface user-facing changes requiring documentation updates (#2745).

## Dependencies

- Updated 40 dependencies, including nodemailer, @typescript-eslint/eslint-plugin, prettier-plugin-tailwindcss, vite, @nestjs/swagger, and @tanstack/react-query.

# [3.7.0](https://github.com/maintainerr/Maintainerr/compare/v3.6.0...v3.7.0) (2026-04-14)

### Bug Fixes

- count Sonarr monitored episodes accurately ([#2684](https://github.com/maintainerr/Maintainerr/issues/2684)) ([ba56941](https://github.com/maintainerr/Maintainerr/commit/ba56941f7196e03f2febbce0642d7ffb48e797be))
- scope rule/collection pre-flight to media server only ([#2581](https://github.com/maintainerr/Maintainerr/issues/2581)) ([#2683](https://github.com/maintainerr/Maintainerr/issues/2683)) ([3c65f25](https://github.com/maintainerr/Maintainerr/commit/3c65f256afe66fb0e61bcf5771740922bda66447))
- use canonical Plex collection item URI ([c97a138](https://github.com/maintainerr/Maintainerr/commit/c97a13800b48e17833176699866b00255ce34215))

### Features

- add explicit exists rule operators ([#2671](https://github.com/maintainerr/Maintainerr/issues/2671)) ([e082ee2](https://github.com/maintainerr/Maintainerr/commit/e082ee2c0b910a439c0ddf935b0027e7edb0117a)), closes [#2672](https://github.com/maintainerr/Maintainerr/issues/2672)

# [3.6.0](https://github.com/maintainerr/Maintainerr/compare/v3.5.0...v3.6.0) (2026-04-13)

### Bug Fixes

- clarify rule placeholders and Seerr helper copy ([3322808](https://github.com/maintainerr/Maintainerr/commit/3322808f618db6bf44c36b0d617f9ef3511be987))
- finalize release review follow-ups ([88bda2c](https://github.com/maintainerr/Maintainerr/commit/88bda2c083dd0453216de1a6e77c92752dda5f3d))
- finalize release review follow-ups ([#2668](https://github.com/maintainerr/Maintainerr/issues/2668)) ([3c61c5f](https://github.com/maintainerr/Maintainerr/commit/3c61c5fc89e4d7d3982d0d242f6a96ce40b8c5d8))
- handle media server unreachable in rule UI ([#2666](https://github.com/maintainerr/Maintainerr/issues/2666)) ([28a61bf](https://github.com/maintainerr/Maintainerr/commit/28a61bf2f8f2f9ec265eb4ed62585faf824d992e))
- **jellyfin:** include partial watchers in sw_watchers ([#2559](https://github.com/maintainerr/Maintainerr/issues/2559)) ([#2646](https://github.com/maintainerr/Maintainerr/issues/2646)) ([a8f386a](https://github.com/maintainerr/Maintainerr/commit/a8f386a48d6998905ed6f5a71d472d5123d69fd6))
- log plex native watch fallback details ([e920b07](https://github.com/maintainerr/Maintainerr/commit/e920b07315963fdd6b6faa91b0146d9f913f252a))
- **metadata:** resolve parent show IDs for season/episode image lookups ([5c18c0c](https://github.com/maintainerr/Maintainerr/commit/5c18c0c2bcd8e7d6924844fcb6c7e159c1f9a158)), closes [#2649](https://github.com/maintainerr/Maintainerr/issues/2649)
- preserve custom_days rule comparisons ([4e23e54](https://github.com/maintainerr/Maintainerr/commit/4e23e54986879e9dfd37a8c1c18a4667a1f480e1)), closes [#2582](https://github.com/maintainerr/Maintainerr/issues/2582)
- quiet noisy service logs ([ef63bf6](https://github.com/maintainerr/Maintainerr/commit/ef63bf62b28911c6b4e79464b6fbc1012a586bb4))
- refine arr action quality profile UI ([#2655](https://github.com/maintainerr/Maintainerr/issues/2655)) ([f6f8300](https://github.com/maintainerr/Maintainerr/commit/f6f8300f775be8c3573d90d913c10c8717dc64b8))
- remove SSRF sinks from API failure logging ([#2665](https://github.com/maintainerr/Maintainerr/issues/2665)) ([ea77a31](https://github.com/maintainerr/Maintainerr/commit/ea77a310765088e8dd43c6f6af20ca170cf2150f))
- retain items from different libraries in jellyfin ([#2658](https://github.com/maintainerr/Maintainerr/issues/2658)) ([d45cd11](https://github.com/maintainerr/Maintainerr/commit/d45cd11d18023f847740f2f9f3367479059ec953))
- return empty array for Plex collection_names when no collections ([3ff191d](https://github.com/maintainerr/Maintainerr/commit/3ff191d6c7103130b540f2c2763aac3e8b716c84))
- return empty array for Plex collection_names when no collections ([#2669](https://github.com/maintainerr/Maintainerr/issues/2669)) ([dc06205](https://github.com/maintainerr/Maintainerr/commit/dc0620518c9ccb217c917448b3d6651f592bd81f))
- return empty array from getTags() on error and add list format hint ([4bbbf9c](https://github.com/maintainerr/Maintainerr/commit/4bbbf9ccaed4ee72df7b136d76da32238195d8c5)), closes [#2660](https://github.com/maintainerr/Maintainerr/issues/2660) [#2572](https://github.com/maintainerr/Maintainerr/issues/2572)
- **server:** restore Sonarr episode fallback handling ([#2653](https://github.com/maintainerr/Maintainerr/issues/2653)) ([db89edd](https://github.com/maintainerr/Maintainerr/commit/db89edda7a24a2542e42299eec47f78db6991bc1))
- show placeholder for all list rules ([8888c1f](https://github.com/maintainerr/Maintainerr/commit/8888c1f0d652e266cd00883132d34ac109c2ad03))
- track collection membership provenance ([#2663](https://github.com/maintainerr/Maintainerr/issues/2663)) ([34a24fc](https://github.com/maintainerr/Maintainerr/commit/34a24fcc188eaf76c04aacdf45259ec3ed40bb74))

### Features

- add quality profile change action for Radarr and Sonarr ([#2360](https://github.com/maintainerr/Maintainerr/issues/2360)) ([fffdd05](https://github.com/maintainerr/Maintainerr/commit/fffdd0561f20b9d09f734aa436038ffb9eb56ae2))
- Plex connection resilience - auto re-discovery + manual override ([#2661](https://github.com/maintainerr/Maintainerr/issues/2661)) ([befde07](https://github.com/maintainerr/Maintainerr/commit/befde07616b0e8738e987700c89c6564c55735a6))

# [3.5.0](https://github.com/maintainerr/Maintainerr/compare/v3.4.1...v3.5.0) (2026-04-10)

### Bug Fixes

- carry over valid PR 2534 hardening fixes ([#2617](https://github.com/maintainerr/Maintainerr/issues/2617)) ([eeb6078](https://github.com/maintainerr/Maintainerr/commit/eeb607806551e086633fde9b967381c57503f2a5))
- **collections:** auto-load next page when viewport already filled ([a817e0d](https://github.com/maintainerr/Maintainerr/commit/a817e0dec18d65009dce757345a39562b7acc41e)), closes [#2637](https://github.com/maintainerr/Maintainerr/issues/2637)
- **collections:** make Delete Latest send a real sort param ([#2634](https://github.com/maintainerr/Maintainerr/issues/2634)) ([0dfa68c](https://github.com/maintainerr/Maintainerr/commit/0dfa68c7830b88ea979f43ecbd6e2991ed0be224))
- **jellyfin:** clear stale collection link when media server collection is deleted ([3bb8521](https://github.com/maintainerr/Maintainerr/commit/3bb85213cce114e5ce2072e0525574c9cfdcca76))
- **jellyfin:** exclude virtual episodes from child queries ([#2624](https://github.com/maintainerr/Maintainerr/issues/2624)) ([1ee309c](https://github.com/maintainerr/Maintainerr/commit/1ee309c4f328090186ccf0596bd4dc5bdf53efa6)), closes [#2558](https://github.com/maintainerr/Maintainerr/issues/2558)
- **jellyfin:** lower collection mutation batch size ([13aedfe](https://github.com/maintainerr/Maintainerr/commit/13aedfea248537e3cb16dada1e03321547cc54d3))
- **metadata:** validate direct provider IDs by year with cross-provider fallback ([#2643](https://github.com/maintainerr/Maintainerr/issues/2643)) ([1933af8](https://github.com/maintainerr/Maintainerr/commit/1933af8b7c50df07148a6ec051025f7b94018d38))
- **server:** import SeerrApiModule into ActionsModule ([3f25613](https://github.com/maintainerr/Maintainerr/commit/3f25613b211e72fc7de85f8569d59990ac07dd15))

### Features

- clean up empty Sonarr shows after season actions ([#2618](https://github.com/maintainerr/Maintainerr/issues/2618)) ([2addb83](https://github.com/maintainerr/Maintainerr/commit/2addb83a835518957a153b0a21146f8e79409c77))

## [3.4.1](https://github.com/maintainerr/Maintainerr/compare/v3.4.0...v3.4.1) (2026-04-08)

### Bug Fixes

- **servarr:** validate series/movie identity on filtered API lookups ([#2625](https://github.com/maintainerr/Maintainerr/issues/2625)) ([c529158](https://github.com/maintainerr/Maintainerr/commit/c529158e7b2f088862c71e3a27a500851a4d7ec8))
- **servarr:** validate series/movie identity on filtered API lookups ([#2625](https://github.com/maintainerr/Maintainerr/issues/2625)) ([#2627](https://github.com/maintainerr/Maintainerr/issues/2627)) ([a41db20](https://github.com/maintainerr/Maintainerr/commit/a41db2010ac9fa732d359e29f8c82bcbac9ef2ab))

# [3.4.0](https://github.com/maintainerr/Maintainerr/compare/v3.3.0...v3.4.0) (2026-04-07)

### Bug Fixes

- address review findings across server, UI, and CI/CD ([5af40ec](https://github.com/maintainerr/Maintainerr/commit/5af40ec1ab4acebfe9edd1489b79fe525263010f))
- address tester feedback follow-up ([#2610](https://github.com/maintainerr/Maintainerr/issues/2610)) ([2648752](https://github.com/maintainerr/Maintainerr/commit/26487520c549c08f1897a9b1e59aababed0ec976))
- align jellyfin rule migration semantics ([8e018b9](https://github.com/maintainerr/Maintainerr/commit/8e018b94bf2ed613f36665607b878cfce1838e93))
- align settings feedback usage ([a10120e](https://github.com/maintainerr/Maintainerr/commit/a10120ef0e0898d60c8b0e4d6614dcb501716994))
- avoid deprecated octokit error.code getter in error logger ([2c49443](https://github.com/maintainerr/Maintainerr/commit/2c49443b1d66803e95e58696b899b6286b4fb521))
- batch plex collection mutations ([cade3af](https://github.com/maintainerr/Maintainerr/commit/cade3af7584b2d6a06199829e5ce32e63f68eacf))
- clean up plex constants ([7562d36](https://github.com/maintainerr/Maintainerr/commit/7562d365f4635cf362645d42f3144a030da352eb))
- **collections:** suppress empty progress state ([e408aa1](https://github.com/maintainerr/Maintainerr/commit/e408aa1169065243d7c20734e64be36bade9376a))
- **collections:** use runtime enum in overlay docs ([c41b340](https://github.com/maintainerr/Maintainerr/commit/c41b340303b1b8fcadefe86cd04aac85e8c00328))
- consolidate UI stability follow-ups ([7d78a86](https://github.com/maintainerr/Maintainerr/commit/7d78a86485520747f5b4e5509dc7b6a7b7d38cb8))
- delete Tautulli config on media server switch to Jellyfin ([#2597](https://github.com/maintainerr/Maintainerr/issues/2597)) ([0d11fa0](https://github.com/maintainerr/Maintainerr/commit/0d11fa014a0a94c4995b35c8b380d1e8e4fbeddb))
- **exclusions:** prevent duplicate requests and null crash on remove ([520dce4](https://github.com/maintainerr/Maintainerr/commit/520dce4b87f0b8dfe96e5a909d316d0b8144ba0c))
- harden plex collection operations ([12a83ce](https://github.com/maintainerr/Maintainerr/commit/12a83ce4a182fe0c39a80fe5e1910bad80f2302f))
- improve Maintainerr status sorting and modal details ([#2604](https://github.com/maintainerr/Maintainerr/issues/2604)) ([439b19c](https://github.com/maintainerr/Maintainerr/commit/439b19c7d25e964bd264dac2d78beed71f453b28))
- more nitpicks ([f1c833e](https://github.com/maintainerr/Maintainerr/commit/f1c833e14a960060c05aba019fa7422604e5b188))
- narrow plex library filtering ([6937155](https://github.com/maintainerr/Maintainerr/commit/693715514691a88d2129a56eb90c4f77e99a9b8c))
- prevent duplicate manual items and stale pagination in collection sync ([e23361e](https://github.com/maintainerr/Maintainerr/commit/e23361e1ae1eaef13578e48cff7eb96c14dd7afe))
- register tvdb cache in CacheManager ([823aae8](https://github.com/maintainerr/Maintainerr/commit/823aae8a5af9a0f1e219ea78689b4aefe2e24e31))
- remove invalid applyTo frontmatter from claude rule ([bc59eec](https://github.com/maintainerr/Maintainerr/commit/bc59eecad19ff6fb68e75a3218c1fae4b0176c10))
- replace claude rules symlink with file reference ([073b390](https://github.com/maintainerr/Maintainerr/commit/073b3906ca0c26ef2c5d466457ec0734cfe48378))
- restore collection artwork metadata fallback ([d289322](https://github.com/maintainerr/Maintainerr/commit/d28932261c5258b7a810feeb5161771bcdf6bad9))
- restore logger metadata and UI typing ([da486da](https://github.com/maintainerr/Maintainerr/commit/da486dac82292b64f8abdcf03bb9124e080c702f))
- **server:** retry transient jellyfin collection child requests ([713aaa9](https://github.com/maintainerr/Maintainerr/commit/713aaa95646e84589cb0a9d9d5e208cf938a0b26))
- **server:** retry transient jellyfin library requests ([5a132a5](https://github.com/maintainerr/Maintainerr/commit/5a132a54e22130ef00b7e71e884f3b363bb062bb))
- **server:** Use shared watch state for isWatched and Plex viewCount ([#2570](https://github.com/maintainerr/Maintainerr/issues/2570)) ([ac7e7eb](https://github.com/maintainerr/Maintainerr/commit/ac7e7eb8527400b1f219c9f01ef4a18abacffb8d))
- stabilize metadata sourcing and settings feedback flows ([#2595](https://github.com/maintainerr/Maintainerr/issues/2595)) ([31b79c7](https://github.com/maintainerr/Maintainerr/commit/31b79c75485664281a5930855df1fb774ef9e9ea))
- standardizing docs links to ensure lowercase links are produced by the docsbutton component ([ee9a6d6](https://github.com/maintainerr/Maintainerr/commit/ee9a6d60ec3d1f39dcfbfc92c431fbe597496fe3))
- tighten plex mutation follow-ups ([971a764](https://github.com/maintainerr/Maintainerr/commit/971a7649940c7ec70e80b54c8d5b778c366e5a7a))
- **ui:** improve incomplete rules alert styling ([0d78268](https://github.com/maintainerr/Maintainerr/commit/0d78268934c2e1bd459a41b5fe1b2c26ec2f7db7))
- **ui:** make overview title sort explicit ([#2589](https://github.com/maintainerr/Maintainerr/issues/2589)) ([1c461af](https://github.com/maintainerr/Maintainerr/commit/1c461afe6c06220c14bee7708f15e1fe727a5272))
- **ui:** smooth settings refresh and stream warnings + tune flickering and loadingspinner ([#2574](https://github.com/maintainerr/Maintainerr/issues/2574)) ([4213ecf](https://github.com/maintainerr/Maintainerr/commit/4213ecf8435073bdd70f9002d1893091cf728903))
- **ui:** stabilize library switching and add media sorting ([#2586](https://github.com/maintainerr/Maintainerr/issues/2586)) ([196d496](https://github.com/maintainerr/Maintainerr/commit/196d496035fffb719bf7e2853a2143d925d62a07))
- **ui:** standardize maintainerr color tokens ([da1590b](https://github.com/maintainerr/Maintainerr/commit/da1590bf8e83895e8ed4ea28e9507d5f2d4881dc))
- update documentation links to remove 'latest' version references ([54336ce](https://github.com/maintainerr/Maintainerr/commit/54336ce3465a6503b42face7dfeb99a3afca93cb))
- year-aware title matching to prevent false metadata rejections ([#2622](https://github.com/maintainerr/Maintainerr/issues/2622)) ([e0db294](https://github.com/maintainerr/Maintainerr/commit/e0db2943430d8885ddc5f71f5c271cc74a770773))

### Features

- **collections:** add overlay data endpoint ([d679adc](https://github.com/maintainerr/Maintainerr/commit/d679adc237bd621e3c00f89f3c6e7180514afa13))
- **metadata:** add ID validation and retry path for metadata refresh ([#2594](https://github.com/maintainerr/Maintainerr/issues/2594)) ([115fd8e](https://github.com/maintainerr/Maintainerr/commit/115fd8e7a907338c9aed1b86e8b48be1bc238881))
- **metadata:** add per-provider metadata refresh action ([ea914d2](https://github.com/maintainerr/Maintainerr/commit/ea914d25c4f9fa5bc1e00678e4a9df1fcd87352b))

# [3.3.0](https://github.com/maintainerr/Maintainerr/compare/v3.2.0...v3.3.0) (2026-03-29)

### Bug Fixes

- **collections:** prevent orphaned collections, duplicate creation, and stuck rule UI ([5eaaef7](https://github.com/maintainerr/Maintainerr/commit/5eaaef76ed36f0cbde326732caced226ea65685f))
- **collections:** prevent orphaned collections, duplicates, and stuck rules ([#2551](https://github.com/maintainerr/Maintainerr/issues/2551)) ([7375014](https://github.com/maintainerr/Maintainerr/commit/7375014f31aed3d8bce1ff10c248b250d35b8ca2))
- **collections:** remove batch collection creation causing crash on Jellyfin ([#2548](https://github.com/maintainerr/Maintainerr/issues/2548)) ([cbd4ef2](https://github.com/maintainerr/Maintainerr/commit/cbd4ef2f4a3cc11ef48972e7a8c4aa86d04d2e34))
- DeprecationWarning:`url.parse()` ([77d64a7](https://github.com/maintainerr/Maintainerr/commit/77d64a7cb29131f2dfdfea7a4b87876a5c486a30))
- downgrade missing-operand log from warn to debug ([adfb09a](https://github.com/maintainerr/Maintainerr/commit/adfb09a775b3bbf412a6936aa2f82d7e40c2a302))
- **jellyfin:** chunk collection mutations to stay within Kestrel's 8 KB request-line limit ([6927d94](https://github.com/maintainerr/Maintainerr/commit/6927d948f3d56053b880c2b28fc7a31e46b7cda1))
- **jellyfin:** use Items API for search to include provider IDs ([119421a](https://github.com/maintainerr/Maintainerr/commit/119421ad4529128fa9c1737aa3c71e4d69e97c84))
- **logging:** reduce noise in connection test and retry debug logs ([380e277](https://github.com/maintainerr/Maintainerr/commit/380e277bf1f27cd17ac11918ab34043dac19989c))
- **logging:** tighten secret sanitization and fix edge cases ([e3111ba](https://github.com/maintainerr/Maintainerr/commit/e3111baee088edb4149690cbdf3834d776133ea4))
- remove duplicate attachParentMetadata introduced by merge ([764a269](https://github.com/maintainerr/Maintainerr/commit/764a269b1de4b2dbf2e848b2ab53e0caabbb4d20))
- remove stray blank line in jellyfin import statement ([de2631d](https://github.com/maintainerr/Maintainerr/commit/de2631da5598cac957de57b5e487dddf4cb20538))
- **ui:** debounce search input and clear immediately ([7a14fde](https://github.com/maintainerr/Maintainerr/commit/7a14fdee099ed035051964ce33165f79538367b4))
- **ui:** preserve search input while debouncing results ([3564f78](https://github.com/maintainerr/Maintainerr/commit/3564f7888e27cd2ead8c6b1587ed565e7976d7bc))
- **ui:** prevent stale responses and fix rules page infinite spinner ([65b841f](https://github.com/maintainerr/Maintainerr/commit/65b841fb4b35e46a3fdbe0a4aec133ad2696b3ba))
- **ui:** restore 1s search debounce ([5c2f450](https://github.com/maintainerr/Maintainerr/commit/5c2f45000c9302af7251e48c5f9d0e6722552425))
- **ui:** restore loading feedback and add layout regression test ([cc06698](https://github.com/maintainerr/Maintainerr/commit/cc06698ad989e1bdcb98be4375e6e3c9ef448d5f))
- **ui:** restore overview poster loading on mobile ([dbb39e2](https://github.com/maintainerr/Maintainerr/commit/dbb39e28de5026ed4de0c630e0f26412ff718579))
- **ui:** restore search UX and prevent rule editor freezes ([69bccb5](https://github.com/maintainerr/Maintainerr/commit/69bccb57b4bc9a13b4f0cf99d73ffbc33f2d9daa))
- **ui:** trigger infinite scroll earlier ([8f5b559](https://github.com/maintainerr/Maintainerr/commit/8f5b5592c146d9aecb9f42f476e763819bde994a))

### Features

- **logging:** mask X-Plex-Token, IPv4 addresses, and plex.direct hostnames ([dc585eb](https://github.com/maintainerr/Maintainerr/commit/dc585eba2d67085137f83073a1ed071abd007ebb))

### Performance Improvements

- **ui:** lazy-load routes and heavy UI dependencies ([#2544](https://github.com/maintainerr/Maintainerr/issues/2544)) ([33f31de](https://github.com/maintainerr/Maintainerr/commit/33f31de8b8163afb22078491f7662bd443db6d57))

# [3.2.0](https://github.com/maintainerr/Maintainerr/compare/v3.1.0...v3.2.0) (2026-03-26)

### Bug Fixes

- add stable sort to collection media pagination query ([#2444](https://github.com/maintainerr/Maintainerr/issues/2444)) ([7ea935a](https://github.com/maintainerr/Maintainerr/commit/7ea935ab3335143d5dd40f9fc48d0255c9e8a8b3))
- added batch collection adding of media for Jellyfin ([#2494](https://github.com/maintainerr/Maintainerr/issues/2494)) ([5ad01d3](https://github.com/maintainerr/Maintainerr/commit/5ad01d31fe4fb826fc2f60f150cbdde5328e0b6c))
- avoid regex backtracking in disk path normalization ([#2526](https://github.com/maintainerr/Maintainerr/issues/2526)) ([58ef57d](https://github.com/maintainerr/Maintainerr/commit/58ef57d28cca73bb6f58be6495fd3364a7f20506))
- prevent crash when removing media from null Jellyfin collection ([#2510](https://github.com/maintainerr/Maintainerr/issues/2510)) ([b87d29e](https://github.com/maintainerr/Maintainerr/commit/b87d29e7f9feaea2464b0cdb1699c6dffb547502))
- prevent false watchlist evaluation when plex.tv is unreachable ([#2445](https://github.com/maintainerr/Maintainerr/issues/2445)) ([c431b4c](https://github.com/maintainerr/Maintainerr/commit/c431b4cb6808e1d23b0d071ec63c65c942f1b142))
- resolve Jellyfin collection creation failure ([#2493](https://github.com/maintainerr/Maintainerr/issues/2493)) ([#2511](https://github.com/maintainerr/Maintainerr/issues/2511)) ([7d5db09](https://github.com/maintainerr/Maintainerr/commit/7d5db0924c8a22cfe121f69cb3b9a234e3c8eed4))
- **rules:** preserve plex imdb metadata comparisons ([#2528](https://github.com/maintainerr/Maintainerr/issues/2528)) ([946dd0e](https://github.com/maintainerr/Maintainerr/commit/946dd0efc209649542db97984afbe4cfb47fd55e))
- **server:** improve Jellyfin watch data aggregation ([#2488](https://github.com/maintainerr/Maintainerr/issues/2488)) ([63f0abb](https://github.com/maintainerr/Maintainerr/commit/63f0abb42f3071db137ee7c4800021443f23dc5f))
- **server:** translate legacy plex api through media-server ([#2483](https://github.com/maintainerr/Maintainerr/issues/2483)) ([683ac81](https://github.com/maintainerr/Maintainerr/commit/683ac8187bea49e708ebe116d7044befd26d16f2))
- **server:** validate servarr settings payloads ([#2523](https://github.com/maintainerr/Maintainerr/issues/2523)) ([329770f](https://github.com/maintainerr/Maintainerr/commit/329770f197776021373ca319f08537f537d2510e))
- stop rule execution when rule group is deleted mid-run ([#2439](https://github.com/maintainerr/Maintainerr/issues/2439)) ([0665e56](https://github.com/maintainerr/Maintainerr/commit/0665e56952017d347ff1b3e7e49531925423bf57))
- **ui:** include server names in servarr test requests ([#2524](https://github.com/maintainerr/Maintainerr/issues/2524)) ([3be6814](https://github.com/maintainerr/Maintainerr/commit/3be68144460aa8be57ddfe71d25d6bdfa68b5fc5))
- **ui:** preserve schemed servarr host input ([#2525](https://github.com/maintainerr/Maintainerr/issues/2525)) ([26e2fd5](https://github.com/maintainerr/Maintainerr/commit/26e2fd552af5823ddf2819a2f0f740dd5b245002))
- **ui:** prevent duplicate switchLib call on Overview initial load ([#2519](https://github.com/maintainerr/Maintainerr/issues/2519)) ([3d1797e](https://github.com/maintainerr/Maintainerr/commit/3d1797ec340f7289a3adf2e040105077828e92f1))
- **ui:** restore collection loading spinners ([#2520](https://github.com/maintainerr/Maintainerr/issues/2520)) ([513becd](https://github.com/maintainerr/Maintainerr/commit/513becd8bad093fd07d13ee9e0405cf8d32cd09c))
- **ui:** restore overview poster loading on mobile ([#2533](https://github.com/maintainerr/Maintainerr/issues/2533)) ([d56a046](https://github.com/maintainerr/Maintainerr/commit/d56a0464ed46faced2cff52ed7a6ab780e599dbb))

### Features

- **rules:** add ARR disk target path selection for disk space rules ([#2461](https://github.com/maintainerr/Maintainerr/issues/2461)) ([e3431fb](https://github.com/maintainerr/Maintainerr/commit/e3431fb5a6e86d96b69bbf6a1032f0256f7427cc))
- **settings:** unify connection-test error handling across services ([#2396](https://github.com/maintainerr/Maintainerr/issues/2396)) ([7ae0c4c](https://github.com/maintainerr/Maintainerr/commit/7ae0c4cc52eb5c3b1b7945fba19c149185529ac9))

# [3.1.0](https://github.com/maintainerr/Maintainerr/compare/v3.0.1...v3.1.0) (2026-03-10)

### Bug Fixes

- prevent rule-removed items from being re-added as manual additions ([#2440](https://github.com/maintainerr/Maintainerr/issues/2440)) ([0582a72](https://github.com/maintainerr/Maintainerr/commit/0582a7282dab29e49e7170bf6a0befe12cf6d8aa))
- **server:** honor Jellyfin played threshold ([#2466](https://github.com/maintainerr/Maintainerr/issues/2466)) ([5f24c7d](https://github.com/maintainerr/Maintainerr/commit/5f24c7d6c9820038ed5abee5e3cfc8952c150599))

### Features

- missing_episode rules ([#2386](https://github.com/maintainerr/Maintainerr/issues/2386)) ([e4dae87](https://github.com/maintainerr/Maintainerr/commit/e4dae8757419c70aa55debc20f08bdd250ffc01b))
- **rules:** add rule Jellyfin favorited by including parents ([#2438](https://github.com/maintainerr/Maintainerr/issues/2438)) ([f9b66a4](https://github.com/maintainerr/Maintainerr/commit/f9b66a4a32852086a3ae454ee3076647ac7337fe))

## [3.0.1](https://github.com/maintainerr/Maintainerr/compare/v3.0.0...v3.0.1) (2026-02-28)

### Bug Fixes

- emit collection notification events only after successful operations ([#2429](https://github.com/maintainerr/Maintainerr/issues/2429)) ([d0a11e9](https://github.com/maintainerr/Maintainerr/commit/d0a11e90bdea562b4677c152516a31f8b934925d))
- **server:** resolve Seerr addUser returning NULL ([#2436](https://github.com/maintainerr/Maintainerr/issues/2436)) ([c4eb986](https://github.com/maintainerr/Maintainerr/commit/c4eb98606029ac56d2cba7c079ca589a03d213a6)), closes [#2434](https://github.com/maintainerr/Maintainerr/issues/2434)

# [3.0.0](https://github.com/maintainerr/Maintainerr/compare/v2.27.0...v3.0.0) (2026-02-28)

- Add Jellyfin support ([#2330](https://github.com/maintainerr/Maintainerr/issues/2330)) ([174a5cb](https://github.com/maintainerr/Maintainerr/commit/174a5cb2c4e999470ea6af174787e49c19246e03))

### Features

- add Jellyfin favorites support as rule property ([#2393](https://github.com/maintainerr/Maintainerr/issues/2393)) ([c4e4238](https://github.com/maintainerr/Maintainerr/commit/c4e42381e119baac7e49cf4896d8489b5903b59c))
- display total collection size in GB on dashboard cards ([#2394](https://github.com/maintainerr/Maintainerr/issues/2394)) ([77d85d5](https://github.com/maintainerr/Maintainerr/commit/77d85d5adb4f722c5433c851ecc37331d0700747))

### refactore

- unify Overseerr and Jellyseerr into single Seerr abstraction ([#2397](https://github.com/maintainerr/Maintainerr/issues/2397)) ([e52cfeb](https://github.com/maintainerr/Maintainerr/commit/e52cfeb5e3c7bf765239d5a87258b6e5acb74b79))

### BREAKING CHANGES

- The DB migrations completed here are not backwards compatible with pre-3.0 versions of Maintainerr.
- Database schema updated to support multiple media servers.
  This release is not backward compatible with pre-3.0 versions.

# [2.27.0](https://github.com/maintainerr/Maintainerr/compare/v2.26.1...v2.27.0) (2026-02-21)

### Bug Fixes

- correct syntax for conditional check in guard-manual.yml ([40e4685](https://github.com/maintainerr/Maintainerr/commit/40e4685fe378aacbb40176898339ad9250c07db5))
- **ui:** open 3.0 prep modal directly from banner without navigation ([#2388](https://github.com/maintainerr/Maintainerr/issues/2388)) ([1e5241e](https://github.com/maintainerr/Maintainerr/commit/1e5241ee9233d5743bf300565064eeffeeae65c2))

### Features

- **database:** implement database download functionality ([#2387](https://github.com/maintainerr/Maintainerr/issues/2387)) ([eb19b27](https://github.com/maintainerr/Maintainerr/commit/eb19b2732b6fecc74a780d00a21f0c0df07899d0))
- **ui:** add apple touch icon for webapp ([#2391](https://github.com/maintainerr/Maintainerr/issues/2391)) ([3a93ed5](https://github.com/maintainerr/Maintainerr/commit/3a93ed5334bb218e6239334e0e1f0053ad9cb9a9))

## [2.26.1](https://github.com/maintainerr/Maintainerr/compare/v2.26.0...v2.26.1) (2026-01-20)

### Bug Fixes

- Enable source maps for better debugging in production builds ([#2269](https://github.com/maintainerr/Maintainerr/issues/2269)) ([4e6b7f1](https://github.com/maintainerr/Maintainerr/commit/4e6b7f1e58851921fab45f7eacf2ffc94661f006))
- Hide Test Media for collections that don't use rules ([#2271](https://github.com/maintainerr/Maintainerr/issues/2271)) ([139904d](https://github.com/maintainerr/Maintainerr/commit/139904d294f00b7fa2b8bc64abad1420e60642f8))
- Rule editor errors when not using rule system ([#2270](https://github.com/maintainerr/Maintainerr/issues/2270)) ([730adb5](https://github.com/maintainerr/Maintainerr/commit/730adb5644b4fee33a766cfefa038fb0dee87d8c))

# [2.26.0](https://github.com/maintainerr/Maintainerr/compare/v2.25.0...v2.26.0) (2025-12-31)

### Bug Fixes

- Correct path to database migrations ([#2193](https://github.com/maintainerr/Maintainerr/issues/2193)) ([abf52ba](https://github.com/maintainerr/Maintainerr/commit/abf52ba215d046d5ea25bbcb284e19df0bbefb6d))
- Handle errors and improve log file retrieval in log stream ([#2229](https://github.com/maintainerr/Maintainerr/issues/2229)) ([0e88b37](https://github.com/maintainerr/Maintainerr/commit/0e88b379205e258577d03f13ba97a64b4748e846))
- Improve error handling when Plex returns error ([#2236](https://github.com/maintainerr/Maintainerr/issues/2236)) ([7f7943d](https://github.com/maintainerr/Maintainerr/commit/7f7943d5672983be9f465fc8939a41d6987402fa))
- Rule importer should enforce library selection ([#2177](https://github.com/maintainerr/Maintainerr/issues/2177)) ([3d67915](https://github.com/maintainerr/Maintainerr/commit/3d679157f8ed66de5de65eb3ee2616b54ded40b2))
- Stop "Plex API isn't fully initialized" log at startup ([#2188](https://github.com/maintainerr/Maintainerr/issues/2188)) ([641de9e](https://github.com/maintainerr/Maintainerr/commit/641de9e133f4dd1b56f06257618ae15e228ed095))

### Features

- add post-release actions to update DockerHub README ([#2207](https://github.com/maintainerr/Maintainerr/issues/2207)) ([b3b49eb](https://github.com/maintainerr/Maintainerr/commit/b3b49ebf127c7535498b701f01bd2d15a0b370b8))

# [2.25.0](https://github.com/maintainerr/Maintainerr/compare/v2.24.0...v2.25.0) (2025-12-13)

### Bug Fixes

- Handle zero Plex libraries in Overview ([#2166](https://github.com/maintainerr/Maintainerr/issues/2166)) ([947f55d](https://github.com/maintainerr/Maintainerr/commit/947f55d3521a97b7b4153b6becb0bce3b613a541))
- Rules for newly setup services not showing until refresh ([#2147](https://github.com/maintainerr/Maintainerr/issues/2147)) ([480e895](https://github.com/maintainerr/Maintainerr/commit/480e895c8cebcdcd958af8fe6d26396b6b5d08db))

### Features

- Add per-rule group execution ([#2173](https://github.com/maintainerr/Maintainerr/issues/2173)) ([430e3da](https://github.com/maintainerr/Maintainerr/commit/430e3da515096e8d108105057621ef1a1048214d))
- Add Plex collection sort title setting ([#2106](https://github.com/maintainerr/Maintainerr/issues/2106)) ([eb4f36b](https://github.com/maintainerr/Maintainerr/commit/eb4f36bd9840e0dbb34a17bd253ad3517619d6a3))
- Add rule handling schedules per rule ([#2148](https://github.com/maintainerr/Maintainerr/issues/2148)) ([137573a](https://github.com/maintainerr/Maintainerr/commit/137573aa270db11d3e4f615c22b56543b6c5dab6))
- Improve rule executor performance for larger libraries ([#2174](https://github.com/maintainerr/Maintainerr/issues/2174)) ([a6e1c55](https://github.com/maintainerr/Maintainerr/commit/a6e1c559475e574f4e4c07f2674d4d9565f20cc7))
- Reduce API requests for many Plex based rules for season & episode libraries ([#2175](https://github.com/maintainerr/Maintainerr/issues/2175)) ([0d30c7d](https://github.com/maintainerr/Maintainerr/commit/0d30c7d678a02b365e99cecebb9687e737ed5558))
- Reduce API requests for many Sonarr based rules for season & episode libraries ([#2176](https://github.com/maintainerr/Maintainerr/issues/2176)) ([4a07258](https://github.com/maintainerr/Maintainerr/commit/4a0725814f09935010675f40fb435f1fb2fc170e))

# [2.24.0](https://github.com/maintainerr/Maintainerr/compare/v2.23.0...v2.24.0) (2025-12-07)

### Bug Fixes

- Unselecting options in rule editor throws error ([#2142](https://github.com/maintainerr/Maintainerr/issues/2142)) ([9c11b01](https://github.com/maintainerr/Maintainerr/commit/9c11b01c4c772e73065909d7dec33a863494a5a4))

### Features

- Add clone feature to rule group editor ([#2140](https://github.com/maintainerr/Maintainerr/issues/2140)) ([d8aee79](https://github.com/maintainerr/Maintainerr/commit/d8aee79abcc79d422cf29010d106bf0911f09042))

# [2.23.0](https://github.com/maintainerr/Maintainerr/compare/v2.22.1...v2.23.0) (2025-12-06)

### Bug Fixes

- Hide \*arr rules until server is selected ([#2109](https://github.com/maintainerr/Maintainerr/issues/2109)) ([6e8b456](https://github.com/maintainerr/Maintainerr/commit/6e8b45683c954d171755222ceecd5950dc7b63e6))
- Improve error handling for read-only filesystem in UI path rewriting ([#2105](https://github.com/maintainerr/Maintainerr/issues/2105)) ([d72e5b3](https://github.com/maintainerr/Maintainerr/commit/d72e5b3bf82df6c62b83aea8f9e32688e070fc9b))
- Stop music being returned in search ([#2107](https://github.com/maintainerr/Maintainerr/issues/2107)) ([aecdabe](https://github.com/maintainerr/Maintainerr/commit/aecdabe9f22b4cbe43f194530b695b51814d1087))

### Features

- Add Sonarr - Series Type ([#2128](https://github.com/maintainerr/Maintainerr/issues/2128)) ([156eed2](https://github.com/maintainerr/Maintainerr/commit/156eed2f6fbc04287f43e4e728708ec7bef14e15))
- Make 'Has series finale episode' available at show level ([#2127](https://github.com/maintainerr/Maintainerr/issues/2127)) ([9bd9cdd](https://github.com/maintainerr/Maintainerr/commit/9bd9cdd24c8d04e354eb84896aedd9c80b906ce4))
- Migrate UI from Next.js to Vite + React Router ([#2100](https://github.com/maintainerr/Maintainerr/issues/2100)) ([a9474d4](https://github.com/maintainerr/Maintainerr/commit/a9474d456986528ca8f7364d54785f4856b06c75))
- Support Last-Event-Id in event streams ([#2120](https://github.com/maintainerr/Maintainerr/issues/2120)) ([537929f](https://github.com/maintainerr/Maintainerr/commit/537929f7501c7542bc114f5c7ea93f74ec507cfd))

## [2.22.1](https://github.com/maintainerr/Maintainerr/compare/v2.22.0...v2.22.1) (2025-11-30)

### Bug Fixes

- All URLs redirect to /overview when navigating directly ([#2103](https://github.com/maintainerr/Maintainerr/issues/2103)) ([c34ad74](https://github.com/maintainerr/Maintainerr/commit/c34ad74f247ac28479a9a1ad5a08721637930ece))

# [2.22.0](https://github.com/maintainerr/Maintainerr/compare/v2.21.0...v2.22.0) (2025-11-29)

### Bug Fixes

- BASE_PATH support ([#2052](https://github.com/maintainerr/Maintainerr/issues/2052)) ([f0a2410](https://github.com/maintainerr/Maintainerr/commit/f0a24100f196fe2cfd844cb5335b9959234ca1c6))
- Improve language for rule options & hide irrelevant ones ([#2097](https://github.com/maintainerr/Maintainerr/issues/2097)) ([91f3173](https://github.com/maintainerr/Maintainerr/commit/91f31730bc222b9ce61a92dba578f5855086c8ac))
- Radarr import list exclusions missing for unmonitor actions ([#2098](https://github.com/maintainerr/Maintainerr/issues/2098)) ([05bd94c](https://github.com/maintainerr/Maintainerr/commit/05bd94cc379b112a58bfd97d4abac451b501bf9b))
- Rule Group Active input not linked to label ([#2101](https://github.com/maintainerr/Maintainerr/issues/2101)) ([95196f4](https://github.com/maintainerr/Maintainerr/commit/95196f400225af7ac8ddd3420ca1fc31c84c6722))

### Features

- Serve UI statically from API ([#2044](https://github.com/maintainerr/Maintainerr/issues/2044)) ([dbd93fc](https://github.com/maintainerr/Maintainerr/commit/dbd93fcc92e5bd7264b6ecd808da88f101f4144e))

# [2.21.0](https://github.com/maintainerr/Maintainerr/compare/v2.20.0...v2.21.0) (2025-11-16)

### Bug Fixes

- Always get fresh Plex collection children when syncing ([#2009](https://github.com/maintainerr/Maintainerr/issues/2009)) ([c8f1770](https://github.com/maintainerr/Maintainerr/commit/c8f1770018e02c807076f7790cf7be2152dcf0e1)), closes [#1705](https://github.com/maintainerr/Maintainerr/issues/1705)
- Clear Plex authentication throwing error ([#2035](https://github.com/maintainerr/Maintainerr/issues/2035)) ([81dd149](https://github.com/maintainerr/Maintainerr/commit/81dd149b0ff616f7e38898a14c36a775fe43cc73))
- Collection info loader using incorrect colspan ([0618fe7](https://github.com/maintainerr/Maintainerr/commit/0618fe72f42cd35ad530269c66c72f86af1160f1))
- Collection Plex ID not being reset in rare circumstances ([#2010](https://github.com/maintainerr/Maintainerr/issues/2010)) ([fae3df5](https://github.com/maintainerr/Maintainerr/commit/fae3df5cb3e0fafc802444e5639f869fad0aa470))
- ES Module import error for octokit packages ([#2012](https://github.com/maintainerr/Maintainerr/issues/2012)) ([efa35c6](https://github.com/maintainerr/Maintainerr/commit/efa35c68ae2c984a6509f67d09dd3f77bba45891))
- Improve notification msg when Plex item non-existent ([#1998](https://github.com/maintainerr/Maintainerr/issues/1998)) ([b86cf79](https://github.com/maintainerr/Maintainerr/commit/b86cf799f107a7221699f862af954fc0240f7643))
- Improve promise usage ([#2004](https://github.com/maintainerr/Maintainerr/issues/2004)) ([ae11068](https://github.com/maintainerr/Maintainerr/commit/ae11068a97b17c24c7d22abba544533fb7420285))
- prevent media modal from opening on global exclusion removal confirmation ([#2008](https://github.com/maintainerr/Maintainerr/issues/2008)) ([b45bcec](https://github.com/maintainerr/Maintainerr/commit/b45bcec19eb74ac4263d83a9113c0ce30f180ce9))
- Remove erroneous whitespace in notification message ([#2015](https://github.com/maintainerr/Maintainerr/issues/2015)) ([afbc273](https://github.com/maintainerr/Maintainerr/commit/afbc27362f31282f66d2441fa39befa16ae7ba4e))
- Respect GitHub API rate limits ([#2007](https://github.com/maintainerr/Maintainerr/issues/2007)) ([ade0469](https://github.com/maintainerr/Maintainerr/commit/ade04690fe492953b5aaeebcb8fb18aafaf78f29))
- Take action after days not resetting back to default ([#2017](https://github.com/maintainerr/Maintainerr/issues/2017)) ([232687b](https://github.com/maintainerr/Maintainerr/commit/232687b6e1026a0435889d2df480f99e64b99522))
- Wrap media title in quotes in reminder notification ([#2016](https://github.com/maintainerr/Maintainerr/issues/2016)) ([a755c94](https://github.com/maintainerr/Maintainerr/commit/a755c94748bd97c3784f2a736918d31307b917f0))

### Features

- Disallow crawlers in robots.txt ([#2042](https://github.com/maintainerr/Maintainerr/issues/2042)) ([99f4c61](https://github.com/maintainerr/Maintainerr/commit/99f4c61929d4ee3b1eed522867a8410e1af10db9))
- Reduce Docker image size by 40%~ ([#2018](https://github.com/maintainerr/Maintainerr/issues/2018)) ([e157805](https://github.com/maintainerr/Maintainerr/commit/e1578055acefc5e787889b6ac7534d4250d1823a))
- Upgrade Node.js from v20 to v24 ([#2021](https://github.com/maintainerr/Maintainerr/issues/2021)) ([5bdc189](https://github.com/maintainerr/Maintainerr/commit/5bdc189ad4b635f34c35600f4efd417bbefa4328))

# [2.20.0](https://github.com/maintainerr/Maintainerr/compare/v2.19.0...v2.20.0) (2025-10-27)

### Bug Fixes

- Improve email rendering ([#1968](https://github.com/maintainerr/Maintainerr/issues/1968)) ([f2cfcb9](https://github.com/maintainerr/Maintainerr/commit/f2cfcb90be2b77247c47b33acf4407d404163843))

### Features

- Add Sonarr & Radarr audio languages rule options ([#1886](https://github.com/maintainerr/Maintainerr/issues/1886)) ([60f1756](https://github.com/maintainerr/Maintainerr/commit/60f1756963236e74f3ca8a47868268080f609220))

# [2.19.0](https://github.com/jorenn92/Maintainerr/compare/v2.18.2...v2.19.0) (2025-08-17)

### Features

- add comprehensive Copilot instructions ([#1888](https://github.com/jorenn92/Maintainerr/issues/1888)) ([5053168](https://github.com/jorenn92/Maintainerr/commit/5053168d532a52c141899373c0ed6fa7afe45e2d))
- Improve Jellyseerr settings UX ([#1872](https://github.com/jorenn92/Maintainerr/issues/1872)) ([2c7e7c3](https://github.com/jorenn92/Maintainerr/commit/2c7e7c300dfc9e031db306f90a80a39e28ef53d8))
- Improve Overseerr settings UX ([#1871](https://github.com/jorenn92/Maintainerr/issues/1871)) ([0c484fb](https://github.com/jorenn92/Maintainerr/commit/0c484fbbabf0e127b3cc189c8a7d6b84428178f1))

## [2.18.2](https://github.com/jorenn92/Maintainerr/compare/v2.18.1...v2.18.2) (2025-07-12)

### Bug Fixes

- ensuring correct application during connection test ([#1849](https://github.com/jorenn92/Maintainerr/issues/1849)) ([363661d](https://github.com/jorenn92/Maintainerr/commit/363661dc34b959579fda86aeb17606bff125cbbd))

## [2.18.1](https://github.com/jorenn92/Maintainerr/compare/v2.18.0...v2.18.1) (2025-06-19)

### Bug Fixes

- **notifications:** Missing email templates ([#1834](https://github.com/jorenn92/Maintainerr/issues/1834)) ([f3a09d1](https://github.com/jorenn92/Maintainerr/commit/f3a09d12769e210e63fc89ed034d9dd873e2e32e))
- Patch remaining runtime and cleanup issues ([#1813](https://github.com/jorenn92/Maintainerr/issues/1813)) ([d5bec2e](https://github.com/jorenn92/Maintainerr/commit/d5bec2e2ba13ecebfb5b1dc7d9029c33071e5269))

# [2.18.0](https://github.com/jorenn92/Maintainerr/compare/v2.17.0...v2.18.0) (2025-06-13)

### Bug Fixes

- Hide days in notifications for Do nothing rules ([#1788](https://github.com/jorenn92/Maintainerr/issues/1788)) ([d590220](https://github.com/jorenn92/Maintainerr/commit/d590220a94806100fa0b9e140f0382fa94fd08ff))
- Improve community rule loading states ([#1810](https://github.com/jorenn92/Maintainerr/issues/1810)) ([17691f4](https://github.com/jorenn92/Maintainerr/commit/17691f44607b10b8915ecbd92657bc2080eff6db))
- Improve UI memory handling ([#1808](https://github.com/jorenn92/Maintainerr/issues/1808)) ([ec110b9](https://github.com/jorenn92/Maintainerr/commit/ec110b9116606a29726cce14abb63589acfed84f))
- Media About To Be Handled notifications not sending ([#1801](https://github.com/jorenn92/Maintainerr/issues/1801)) ([1ef0346](https://github.com/jorenn92/Maintainerr/commit/1ef0346b1304e6ffcb416e1dceb78596a0d98fa5))
- Notification selected types, agent checkbox options ([#1791](https://github.com/jorenn92/Maintainerr/issues/1791)) ([b43066a](https://github.com/jorenn92/Maintainerr/commit/b43066a5c35cd61f740f61211c435e6e569b3055))
- **notifications:** Subject missing breaking some agents ([#1812](https://github.com/jorenn92/Maintainerr/issues/1812)) ([0d283de](https://github.com/jorenn92/Maintainerr/commit/0d283de710b14ccae33f6e2d332d8a914091d401))

### Features

- **rules:** add new CONTAINS_ALL action for complete subset validation ([#1825](https://github.com/jorenn92/Maintainerr/issues/1825)) ([67d85dd](https://github.com/jorenn92/Maintainerr/commit/67d85ddd23297527d56e67f6dd51ed2319745326))

# [2.17.0](https://github.com/jorenn92/Maintainerr/compare/v2.16.0...v2.17.0) (2025-05-29)

### Bug Fixes

- Incorrect sectionResults operator ([#1805](https://github.com/jorenn92/Maintainerr/issues/1805)) ([4c97819](https://github.com/jorenn92/Maintainerr/commit/4c97819ae31f807425b497fbcb96941168b3c398))
- prepend missing basePath occurences ([#1806](https://github.com/jorenn92/Maintainerr/issues/1806)) ([3e13645](https://github.com/jorenn92/Maintainerr/commit/3e13645fa505ad81a7b9cbbbe8627c82fdcc0d24))
- Prevent undefined base path appearing in path ([#1807](https://github.com/jorenn92/Maintainerr/issues/1807)) ([e8b8815](https://github.com/jorenn92/Maintainerr/commit/e8b8815ec40abff0e07f21672f938526a82ef51b))

### Features

- Add additional \*arr quality profile rules ([#1743](https://github.com/jorenn92/Maintainerr/issues/1743)) ([beb326a](https://github.com/jorenn92/Maintainerr/commit/beb326a47a13f480ab858e1a7a0c178f474425af))

# [2.16.0](https://github.com/jorenn92/Maintainerr/compare/v2.15.0...v2.16.0) (2025-05-28)

### Bug Fixes

- Rule groups not in consistent order ([#1787](https://github.com/jorenn92/Maintainerr/issues/1787)) ([fe5c0d2](https://github.com/jorenn92/Maintainerr/commit/fe5c0d286406cf7e5fb13a6725be2b06f54bc5c0))
- Tautulli settings not updating until restart ([#1804](https://github.com/jorenn92/Maintainerr/issues/1804)) ([ddae9d3](https://github.com/jorenn92/Maintainerr/commit/ddae9d3fd4b6932bb56662c1dea79597ccb9ec13))
- Test media failing due to missing AbortSignal ([#1802](https://github.com/jorenn92/Maintainerr/issues/1802)) ([3d088b0](https://github.com/jorenn92/Maintainerr/commit/3d088b0de1445b5de7055f30673aaf36a8ba6826))

### Features

- Request stop of running rules ([#1735](https://github.com/jorenn92/Maintainerr/issues/1735)) ([7a08d94](https://github.com/jorenn92/Maintainerr/commit/7a08d94f490abbe4bfd68d66ed29a5c35aa5ba10))
- Save rule results against collection log ([#1777](https://github.com/jorenn92/Maintainerr/issues/1777)) ([f379b39](https://github.com/jorenn92/Maintainerr/commit/f379b39bb8df4009eb0b5cae5374aee904310fe2))

# [2.15.0](https://github.com/jorenn92/Maintainerr/compare/v2.14.0...v2.15.0) (2025-05-23)

### Bug Fixes

- Is (part of) latest aired/airing season should exclude future ([#1732](https://github.com/jorenn92/Maintainerr/issues/1732)) ([f7093df](https://github.com/jorenn92/Maintainerr/commit/f7093df90f809d210eead14cd0e958a0d7ba0ee7))
- Modals not responsive ([#1729](https://github.com/jorenn92/Maintainerr/issues/1729)) ([b14f7e3](https://github.com/jorenn92/Maintainerr/commit/b14f7e3160321ef4a375fe020569adfad5555b1a))
- Radarr Monitored returns null instead of false ([#1746](https://github.com/jorenn92/Maintainerr/issues/1746)) ([6b5c159](https://github.com/jorenn92/Maintainerr/commit/6b5c15942013b317c6ea6e665d3be74a3cab7861))
- Remove floating promises ([#1776](https://github.com/jorenn92/Maintainerr/issues/1776)) ([cd3c3b3](https://github.com/jorenn92/Maintainerr/commit/cd3c3b38ca42463edafebc33ae22282bdb88b24c))
- Test media targeting the wrong rule group ([#1728](https://github.com/jorenn92/Maintainerr/issues/1728)) ([42165b5](https://github.com/jorenn92/Maintainerr/commit/42165b5141d9a9cb4c71e622ac3b1660ec1dc518))
- Unparsable log lines breaking the logs page ([#1772](https://github.com/jorenn92/Maintainerr/issues/1772)) ([87eee65](https://github.com/jorenn92/Maintainerr/commit/87eee65586285be7b19b057b667f6348920fc29b))

### Features

- Add notification support ([#1381](https://github.com/jorenn92/Maintainerr/issues/1381)) ([d729fbf](https://github.com/jorenn92/Maintainerr/commit/d729fbf2056d0ecaa15966548601bd5abc7aeef0))
- Improve Tautulli settings UX ([#1621](https://github.com/jorenn92/Maintainerr/issues/1621)) ([3a9721f](https://github.com/jorenn92/Maintainerr/commit/3a9721fab2dcf1834a8f10edd3bcfad4be1e7d87))
- Log unhandledRejection & uncaughtException ([#1733](https://github.com/jorenn92/Maintainerr/issues/1733)) ([139cd5b](https://github.com/jorenn92/Maintainerr/commit/139cd5b2da1d9eea1acf6b1bb9b13f21d8adaf2f))
- Retry failed Plex API requests ([#1775](https://github.com/jorenn92/Maintainerr/issues/1775)) ([d3769eb](https://github.com/jorenn92/Maintainerr/commit/d3769ebf5566eb3fe9c07e7429bcac77f02ee78f))
- update rule creation UI/UX & toasts ([#1696](https://github.com/jorenn92/Maintainerr/issues/1696)) ([6c34075](https://github.com/jorenn92/Maintainerr/commit/6c34075d3f94b01f97bbfe81605bcf4dc5e08e6b))
- YAML Importer Modal additions ([#1754](https://github.com/jorenn92/Maintainerr/issues/1754)) ([66db26e](https://github.com/jorenn92/Maintainerr/commit/66db26eb0c22881930ef5fb58768e23b5fb087e2))

# [2.14.0](https://github.com/jorenn92/Maintainerr/compare/v2.13.1...v2.14.0) (2025-04-15)

### Bug Fixes

- Ensure signals are passed down to the apps ([#1680](https://github.com/jorenn92/Maintainerr/issues/1680)) ([702fc17](https://github.com/jorenn92/Maintainerr/commit/702fc17feeae9dcc40b625c0710b9478158a182f))
- force reset Overseerr throwing exception ([#1699](https://github.com/jorenn92/Maintainerr/issues/1699)) ([c74416f](https://github.com/jorenn92/Maintainerr/commit/c74416fa702d6268fde3a77ed9a5df1306d513a1))
- Reintroduce episode # in media card ([#1688](https://github.com/jorenn92/Maintainerr/issues/1688)) ([b25159d](https://github.com/jorenn92/Maintainerr/commit/b25159d7a846a81bb68e5e777739edf8ca19f3b6))
- Restrict Test Media to the collection's library ([#1693](https://github.com/jorenn92/Maintainerr/issues/1693)) ([c254d93](https://github.com/jorenn92/Maintainerr/commit/c254d931d75dc2fc8862db394cafb11b5bf0ed1e))
- stop returning music libraries ([#1695](https://github.com/jorenn92/Maintainerr/issues/1695)) ([7202890](https://github.com/jorenn92/Maintainerr/commit/7202890181827d26f2536e7525df07b912799451))
- Unable to save rules with 'Bigger' actions ([#1697](https://github.com/jorenn92/Maintainerr/issues/1697)) ([920a86b](https://github.com/jorenn92/Maintainerr/commit/920a86b1df41c35de073f1dbace6ecb4189d5797))

### Features

- Add episode number & file path rules ([#1673](https://github.com/jorenn92/Maintainerr/issues/1673)) ([6b3e4c9](https://github.com/jorenn92/Maintainerr/commit/6b3e4c90bf4cd2a76bd993782917a346c2001b21))
- Add rule & collection job status indicators ([#1659](https://github.com/jorenn92/Maintainerr/issues/1659)) ([aebf3ae](https://github.com/jorenn92/Maintainerr/commit/aebf3ae40befcee0e83796d797c979ca96ab5174))

## [2.13.1](https://github.com/jorenn92/Maintainerr/compare/v2.13.0...v2.13.1) (2025-04-03)

### Bug Fixes

- list types not showing underlying T type options in ui ([#1682](https://github.com/jorenn92/Maintainerr/issues/1682)) ([658860f](https://github.com/jorenn92/Maintainerr/commit/658860f523782e6d223320557d40ee106e132329))

# [2.13.0](https://github.com/jorenn92/Maintainerr/compare/v2.12.0...v2.13.0) (2025-04-01)

### Features

- allow checking show status when mediaType=season ([#1649](https://github.com/jorenn92/Maintainerr/issues/1649)) ([832c440](https://github.com/jorenn92/Maintainerr/commit/832c440ba1a1e37a2a0b4cf5f40234250cdc624b))
- allow comparing list sizes against a number ([#1530](https://github.com/jorenn92/Maintainerr/issues/1530)) ([a321cbd](https://github.com/jorenn92/Maintainerr/commit/a321cbdbb3295f4e2b56c1a9d4e3ae15124362b1))
- Allow Jellyfin & Emby users in Jellyseerr rule ([#1661](https://github.com/jorenn92/Maintainerr/issues/1661)) ([5482b8b](https://github.com/jorenn92/Maintainerr/commit/5482b8bc17e7a415d23aa77fd52414bfbea8afdb))

# [2.12.0](https://github.com/jorenn92/Maintainerr/compare/v2.11.0...v2.12.0) (2025-03-22)

### Bug Fixes

- No driver (HTTP) has been selected ([a984b11](https://github.com/jorenn92/Maintainerr/commit/a984b1158f1dd0f9df50450524145b58018b56e9))

### Features

- Add show rating rules to season & episode types ([#1627](https://github.com/jorenn92/Maintainerr/issues/1627)) ([793d046](https://github.com/jorenn92/Maintainerr/commit/793d046ae2380539bbaa56f1d99649145fa83122))
- Add smart collection filters ([#1630](https://github.com/jorenn92/Maintainerr/issues/1630)) ([8ac61fa](https://github.com/jorenn92/Maintainerr/commit/8ac61facb8f4fd15906bb3a3fdf2c5ea27e9aac7))
- Retry failed API requests ([35c36d9](https://github.com/jorenn92/Maintainerr/commit/35c36d9ffd2eab695df6795c0a45aa4b121634fe))

# [2.11.0](https://github.com/jorenn92/Maintainerr/compare/v2.10.0...v2.11.0) (2025-03-11)

### Bug Fixes

- Cannot read properties of undefined (reading 'statistics') ([#1617](https://github.com/jorenn92/Maintainerr/issues/1617)) ([1b7864f](https://github.com/jorenn92/Maintainerr/commit/1b7864f72a315683ac2a5a45a161ebb568142993))
- Contracts not included in Docker build ([#1612](https://github.com/jorenn92/Maintainerr/issues/1612)) ([0f9917a](https://github.com/jorenn92/Maintainerr/commit/0f9917adc079403d3d1213b909841cd460788a76))
- Incorrect community rules version comparison ([#1593](https://github.com/jorenn92/Maintainerr/issues/1593)) ([d4bd6e9](https://github.com/jorenn92/Maintainerr/commit/d4bd6e961e216c06cdfbcdcf1029b0d456bfdace))
- Overseerr/Jellyseerr invalid API key passing test ([#1619](https://github.com/jorenn92/Maintainerr/issues/1619)) ([28f2cb3](https://github.com/jorenn92/Maintainerr/commit/28f2cb372a892d553bde7b5261633568ae498b9d))
- Prevent invalid state for add buttons ([#1591](https://github.com/jorenn92/Maintainerr/issues/1591)) ([b49e34f](https://github.com/jorenn92/Maintainerr/commit/b49e34fdacf2a511b1dc7db0b184a0bea78abb01))
- Sonarr returns monitored=true if non-existent ([#1608](https://github.com/jorenn92/Maintainerr/issues/1608)) ([b5a752d](https://github.com/jorenn92/Maintainerr/commit/b5a752d2cd22e30c04ea2c7c8df8b7c931043b24)), closes [/github.com/Sonarr/Sonarr/issues/5761#issuecomment-1607959602](https://github.com//github.com/Sonarr/Sonarr/issues/5761/issues/issuecomment-1607959602)
- Test media breaking a running rule executor ([#1618](https://github.com/jorenn92/Maintainerr/issues/1618)) ([c749fc5](https://github.com/jorenn92/Maintainerr/commit/c749fc524b32813a831342cef63cdfd8bf0cf62c))

### Features

- Add a 'Do nothing' rule action ([#1600](https://github.com/jorenn92/Maintainerr/issues/1600)) ([a292668](https://github.com/jorenn92/Maintainerr/commit/a292668a928456584f151b590a807f3020abce66))
- Add IMDB, RT and TMDB Plex rating filters ([#1604](https://github.com/jorenn92/Maintainerr/issues/1604)) ([9516e6b](https://github.com/jorenn92/Maintainerr/commit/9516e6b74aacabbf3e319f59c47dd08f5678d3e2))
- Add Jellyseerr support ([#1606](https://github.com/jorenn92/Maintainerr/issues/1606)) ([1202275](https://github.com/jorenn92/Maintainerr/commit/1202275723209bf1c40d7755ee93eb7d1367c649))
- Add log settings, view and download ([#1545](https://github.com/jorenn92/Maintainerr/issues/1545)) ([e6f4a4d](https://github.com/jorenn92/Maintainerr/commit/e6f4a4d8da4d2d7e5d8fc2f4160bac2fc2eda44a))
- allow Section 1 Rule 1 deletion if other rules are present ([#1592](https://github.com/jorenn92/Maintainerr/issues/1592)) ([d3925a0](https://github.com/jorenn92/Maintainerr/commit/d3925a0a6c982963340abd99d4ed6ab99902c49f))

# [2.10.0](https://github.com/jorenn92/Maintainerr/compare/v2.9.0...v2.10.0) (2025-02-19)

### Features

- Replace plex-api ([#1561](https://github.com/jorenn92/Maintainerr/issues/1561)) ([e061715](https://github.com/jorenn92/Maintainerr/commit/e061715b96ffe17ebd8283b0dff64f7b753b18c5))

# [2.9.0](https://github.com/jorenn92/Maintainerr/compare/v2.8.0...v2.9.0) (2025-02-05)

### Bug Fixes

- Deleting Show via Plex fallback ([#1547](https://github.com/jorenn92/Maintainerr/issues/1547)) ([0025c42](https://github.com/jorenn92/Maintainerr/commit/0025c420efe784bc6f533e0b5cbed41cf68408a9))
- Media Modal and Remove button clash ([#1544](https://github.com/jorenn92/Maintainerr/issues/1544)) ([0f19906](https://github.com/jorenn92/Maintainerr/commit/0f19906b8f38f11b1861c0503f979299215c8e38))
- update optional page route param to new syntax ([#1528](https://github.com/jorenn92/Maintainerr/issues/1528)) ([65471de](https://github.com/jorenn92/Maintainerr/commit/65471de5b81622187b954cf2bf2d6f50a33968dd))

### Features

- Add media modal to overview & restyle rules ([#1505](https://github.com/jorenn92/Maintainerr/issues/1505)) ([6601709](https://github.com/jorenn92/Maintainerr/commit/6601709ca7fda95a99d5ac3fa3f16045439106bc))
- Added a boolean check for watchlisted status ([#1506](https://github.com/jorenn92/Maintainerr/issues/1506)) ([41b5c37](https://github.com/jorenn92/Maintainerr/commit/41b5c37cfe89ac6eeab70256b986c1a9222c52d0))

# [2.8.0](https://github.com/jorenn92/Maintainerr/compare/v2.7.0...v2.8.0) (2025-01-14)

### Bug Fixes

- Has series/season finale should only pass when file exists ([#1502](https://github.com/jorenn92/Maintainerr/issues/1502)) ([00e0255](https://github.com/jorenn92/Maintainerr/commit/00e02557380d0bc9d8c10f8d82e19d59d9184d4e))

### Features

- Add "Last episode aired at (season)" for episodes ([#1491](https://github.com/jorenn92/Maintainerr/issues/1491)) ([fecf360](https://github.com/jorenn92/Maintainerr/commit/fecf360ecae0d1add7ba4d6121704debd708725e))

# [2.7.0](https://github.com/jorenn92/Maintainerr/compare/v2.6.0...v2.7.0) (2025-01-05)

### Bug Fixes

- Equals with lists now only returns true if they are identical ([e900dac](https://github.com/jorenn92/Maintainerr/commit/e900dac47a26cd2f8422584d3eaa9c0a94f7073a))

### Features

- Add rating vote count filters ([05617e1](https://github.com/jorenn92/Maintainerr/commit/05617e12f6f9d8e8a95c39a86f87a02aca8d26ec))

# [2.6.0](https://github.com/jorenn92/Maintainerr/compare/v2.5.0...v2.6.0) (2025-01-01)

### Bug Fixes

- Docs links ([#1487](https://github.com/jorenn92/Maintainerr/issues/1487)) ([d8bf2d1](https://github.com/jorenn92/Maintainerr/commit/d8bf2d140fccb7d45a3e33a2f4d6426b33684dc8))

### Features

- Add rating filters (RT, IMDb, Trakt) ([4b79f56](https://github.com/jorenn92/Maintainerr/commit/4b79f56aa63ae31388874a1400f873b97dede2b9))

# [2.5.0](https://github.com/jorenn92/Maintainerr/compare/v2.4.1...v2.5.0) (2024-12-30)

### Bug Fixes

- \*arr server not persisting on initial save ([#1475](https://github.com/jorenn92/Maintainerr/issues/1475)) ([8ace636](https://github.com/jorenn92/Maintainerr/commit/8ace63659ded1d44eb99fc6c81f00121c91a4b76))
- Client side error when changing rule data/media type ([2e086b2](https://github.com/jorenn92/Maintainerr/commit/2e086b2d76ac6893b56962e7c0d5960c9d1852c9))
- Resolve various UI & UX issues ([#1452](https://github.com/jorenn92/Maintainerr/issues/1452)) ([354b903](https://github.com/jorenn92/Maintainerr/commit/354b903bf4ff1dee216792a15de9d85304994e35))

### Features

- Add season has season/series finale episode ([f53d094](https://github.com/jorenn92/Maintainerr/commit/f53d0949e2291319891ce27424c47e827fcdb615))
- Add season number filter ([f0fd71e](https://github.com/jorenn92/Maintainerr/commit/f0fd71e7062e83553b8bee951adf20a474e7cf2b))

## [2.4.1](https://github.com/jorenn92/Maintainerr/compare/v2.4.0...v2.4.1) (2024-12-25)

### Bug Fixes

- Do not reset collection on \*arr server change ([#1467](https://github.com/jorenn92/Maintainerr/issues/1467)) ([6bcc45e](https://github.com/jorenn92/Maintainerr/commit/6bcc45ed9df47956eda3f692c6486f33e742c137))

# [2.4.0](https://github.com/jorenn92/Maintainerr/compare/v2.3.1...v2.4.0) (2024-12-20)

### Bug Fixes

- Community rules & incorrect out of date ([#1448](https://github.com/jorenn92/Maintainerr/issues/1448)) ([1797104](https://github.com/jorenn92/Maintainerr/commit/17971044d88e84bb66fd80a772206ed7dda4d030))
- Media type selection not reflecting what is saved ([#1444](https://github.com/jorenn92/Maintainerr/issues/1444)) ([47a9651](https://github.com/jorenn92/Maintainerr/commit/47a9651fa579c38e23012a2b6d4878b88ceaf0dc))

### Features

- add about page ([#1408](https://github.com/jorenn92/Maintainerr/issues/1408)) ([56fda5c](https://github.com/jorenn92/Maintainerr/commit/56fda5c129183feafd867839b92fc94e6ed52b9e))

## [2.3.1](https://github.com/jorenn92/Maintainerr/compare/v2.3.0...v2.3.1) (2024-12-17)

### Bug Fixes

- Container startup failing for some ([3a18d2e](https://github.com/jorenn92/Maintainerr/commit/3a18d2e8c2a1f3144f2b5831b11b3723b0f0c64f))

# [2.3.0](https://github.com/jorenn92/Maintainerr/compare/v2.2.1...v2.3.0) (2024-12-17)

### Bug Fixes

- **PATH_PREFIX** not replaced when using user directive ([#1394](https://github.com/jorenn92/Maintainerr/issues/1394)) ([9b237ea](https://github.com/jorenn92/Maintainerr/commit/9b237ea403224f9742bcb2cde7ba586a8a5fdcd1))
- changed all docs URLs to match new docs URL generations. ([c8161a3](https://github.com/jorenn92/Maintainerr/commit/c8161a3a1fd62c5765681e4eb843f16f9f0bd278))
- Docker startup ([ce4e7ad](https://github.com/jorenn92/Maintainerr/commit/ce4e7ad06ecca1d3fcb2112e85ca8a4641098041))
- error when overseerr URL is null ([a2aeb99](https://github.com/jorenn92/Maintainerr/commit/a2aeb994757acdaacd0de694e253a327f1fdaeea))
- Handling collections failure after multi arr ([e299c15](https://github.com/jorenn92/Maintainerr/commit/e299c1508ecf0718f8acf6f4cfdbbc24777fe3be))
- Ignore Plex smart collections due to library corruption ([#1355](https://github.com/jorenn92/Maintainerr/issues/1355)) ([7cf6780](https://github.com/jorenn92/Maintainerr/commit/7cf6780e62ef7a4332a5e089da5823be4bf93226))
- lint issues ([149dc78](https://github.com/jorenn92/Maintainerr/commit/149dc78d08beed8df967e8da576307b8cf02f1ce))
- Only allow saving successfully tested settings ([bd88567](https://github.com/jorenn92/Maintainerr/commit/bd88567f60a6371d3804b5b898fa19037714caa4))
- **package.json:** lint:server script ([575a6c5](https://github.com/jorenn92/Maintainerr/commit/575a6c58ea678ef87e4ae2ab1e9200462ef257b7))
- Remove cached arr API client on setting changes ([3081105](https://github.com/jorenn92/Maintainerr/commit/308110509a83f526162d0c2cd245081c2c6eb4a6))
- Revert defaulting to ipv6 ([8ee4888](https://github.com/jorenn92/Maintainerr/commit/8ee4888d44ffafa99ced262f9316d626884fb9ed))
- Sonarr media existence check in collection handling ([8cd0030](https://github.com/jorenn92/Maintainerr/commit/8cd00301410c7eef1c2ac973834bafd6416e73d0))
- Trim trailing slash in Overseerr URL ([d3dab2d](https://github.com/jorenn92/Maintainerr/commit/d3dab2d964200d9df70957288237bd4892f10960))

### Features

- Add "Original Language" rule to Sonarr & Radarr ([#1407](https://github.com/jorenn92/Maintainerr/issues/1407)) ([bf6bf49](https://github.com/jorenn92/Maintainerr/commit/bf6bf4918bab5116044a002d904b839618169d42))
- Add "Show on library recommended" option ([ccc13ba](https://github.com/jorenn92/Maintainerr/commit/ccc13ba526117691670b1eb741a14e4b36416dd4))
- Add base path support ([#1373](https://github.com/jorenn92/Maintainerr/issues/1373)) ([9597bfa](https://github.com/jorenn92/Maintainerr/commit/9597bfa69f29e508e8762ddfad1d2c3cccd39528))
- Add envars to control service ports ([#1333](https://github.com/jorenn92/Maintainerr/issues/1333)) ([b418975](https://github.com/jorenn92/Maintainerr/commit/b4189752ce265b16e2b28a7c4eecc0385903fe07))
- Support mutiple \*arr servers ([156aca1](https://github.com/jorenn92/Maintainerr/commit/156aca12fd599e490dd68a60100c9f2a210a859a))

## [2.2.1](https://github.com/jorenn92/Maintainerr/compare/v2.2.0...v2.2.1) (2024-11-06)

### Bug Fixes

- Saving rules when Tautulli not configured ([7f1211e](https://github.com/jorenn92/Maintainerr/commit/7f1211e074d9fc7ad33855596941b77b83564eed))

# [2.2.0](https://github.com/jorenn92/Maintainerr/compare/v2.1.2...v2.2.0) (2024-11-05)

### Bug Fixes

- Add additional Tautulli rules ([#1287](https://github.com/jorenn92/Maintainerr/issues/1287)) ([e3bb69e](https://github.com/jorenn92/Maintainerr/commit/e3bb69ec4c3206978db6235a09e92128231dc65f))
- Added Curl in the Docker-container so users can create healthchecks ([#1288](https://github.com/jorenn92/Maintainerr/issues/1288)) ([1aff795](https://github.com/jorenn92/Maintainerr/commit/1aff795eabb5d4a4b9db8fc77d820b56e8a396e7))
- Align Tautulli username results with Overseerr ([#1339](https://github.com/jorenn92/Maintainerr/issues/1339)) ([5bab5d9](https://github.com/jorenn92/Maintainerr/commit/5bab5d976ad27569136f40be3129869cb08903f5))
- Changed the hostname to :: to enable ipv6 compatibility ([#1259](https://github.com/jorenn92/Maintainerr/issues/1259)) ([a0f93d4](https://github.com/jorenn92/Maintainerr/commit/a0f93d43b3abdd85f0bbeb03332ee8468dea95ab))
- Collection details not showing in Safari ([#1316](https://github.com/jorenn92/Maintainerr/issues/1316)) ([1e89cf6](https://github.com/jorenn92/Maintainerr/commit/1e89cf624520f036b056d55ff1e9182e918cca56))
- Plex cache reset handling if not all apps configured ([#1291](https://github.com/jorenn92/Maintainerr/issues/1291)) ([09003c1](https://github.com/jorenn92/Maintainerr/commit/09003c1c82c27dd58fffcfa1981aa30e16e5d67a))
- Tautulli Times viewed & Total views ([#1290](https://github.com/jorenn92/Maintainerr/issues/1290)) ([3f41a3c](https://github.com/jorenn92/Maintainerr/commit/3f41a3c25c838783ba6eb90d44baa1b72ae0a7de))

### Features

- Add base URL to Tautulli settings ([#1315](https://github.com/jorenn92/Maintainerr/issues/1315)) ([f569a95](https://github.com/jorenn92/Maintainerr/commit/f569a95a88a7d9e8b221483f7c75187a7654d376))
- Add per collection override of the Tautulli watched percent ([#1300](https://github.com/jorenn92/Maintainerr/issues/1300)) (Thanks [@benscobie](https://github.com/benscobie)) ([96a73a6](https://github.com/jorenn92/Maintainerr/commit/96a73a6275e6a34efc3d7f9f54150571b3a9f275))
- Add Tautulli integration (Thanks to [@benscobie](https://github.com/benscobie)) ([#1280](https://github.com/jorenn92/Maintainerr/issues/1280)) ([55aa547](https://github.com/jorenn92/Maintainerr/commit/55aa54750c956b29ea4633f3714faf6d2b752fb4))

## [2.1.2](https://github.com/jorenn92/Maintainerr/compare/v2.1.1...v2.1.2) (2024-09-13)

### Bug Fixes

- Fixed the 'Viewed by' rule for the server owner for movies. This was already fixed for TV shows in 2.1.1 ([#1266](https://github.com/jorenn92/Maintainerr/issues/1266)) ([a41e8ab](https://github.com/jorenn92/Maintainerr/commit/a41e8ab476ee4fcf62e6edd3d2ce9079444c8e0c))

## [2.1.1](https://github.com/jorenn92/Maintainerr/compare/v2.1.0...v2.1.1) (2024-09-09)

### Bug Fixes

- Fixed an issue where 'Users that saw all available episodes' & 'Users that watch the show/season/episode' wouldn't work for the owner user after 2.1.0 ([#1252](https://github.com/jorenn92/Maintainerr/issues/1252)) ([bf8c2d3](https://github.com/jorenn92/Maintainerr/commit/bf8c2d31cb5961e44643356ae84a9744427df187))
- The server no longer crashes when community.plex.tv rate limits have been hit. Also improved logging and increased API paging chunks to minimize the occurrence of this error. ([#1253](https://github.com/jorenn92/Maintainerr/issues/1253)) ([8227f8c](https://github.com/jorenn92/Maintainerr/commit/8227f8c2b2739460929b1b8cf381016efcb94732))
- When a Tvdb ID isn't found, a warning with the media item's title is now displayed ([fb27332](https://github.com/jorenn92/Maintainerr/commit/fb273323fe6ddd689d976d7717a9c86728ae62cd))

# [2.1.0](https://github.com/jorenn92/Maintainerr/compare/v2.0.4...v2.1.0) (2024-09-02)

### Bug Fixes

- Added extra error handling to Overseerr's isRequested rule ([#1232](https://github.com/jorenn92/Maintainerr/issues/1232)) ([dc42a98](https://github.com/jorenn92/Maintainerr/commit/dc42a987f7a76deec454595384f13d371ac8c090))
- Fetching movies by tmdbId no longer utilizes Radarr's lookup endpoint ([#1214](https://github.com/jorenn92/Maintainerr/issues/1214)) ([1a84b8c](https://github.com/jorenn92/Maintainerr/commit/1a84b8cf505bb6216af8a85ab907b3c912bdd267))
- Fixed an issue where Overseerr's 'requested by' rule failed to fetch the Plex user when the user uses a display name ([a4422f5](https://github.com/jorenn92/Maintainerr/commit/a4422f578effca020be8b27ffb828c92c7a7bb56))
- Fixed an issue where Overseerr's 'requested by' rule failed to fetch the Plex user when the user uses a display name ([#1231](https://github.com/jorenn92/Maintainerr/issues/1231)) ([9f1cc65](https://github.com/jorenn92/Maintainerr/commit/9f1cc6562148d2d631d6a3d05d4d12f74613f756))
- Fixed Radarr file size rule, when 'sizeOnDisk' is not available, it'll now fall back to movieFile.size ([#1205](https://github.com/jorenn92/Maintainerr/issues/1205)) ([1aac50b](https://github.com/jorenn92/Maintainerr/commit/1aac50bc3e7d3be9d64e14950004619581944c6c))
- Improved logging when media is not removable through \*arr ([#1177](https://github.com/jorenn92/Maintainerr/issues/1177)) ([074c7c3](https://github.com/jorenn92/Maintainerr/commit/074c7c39acd5560e40c7a20ebe8b35c048ac7a6b))
- Improved Overseerr rule logs in case of failures ([#1178](https://github.com/jorenn92/Maintainerr/issues/1178)) ([f6466e3](https://github.com/jorenn92/Maintainerr/commit/f6466e332be246505b1d00db6946ca1bfc7e873e))

### Features

- Added an integration with the Plex community API and introduced a 'Plex - Watchlisted by' rule utilizing this endpoint ([#1152](https://github.com/jorenn92/Maintainerr/issues/1152)) ([1ebba97](https://github.com/jorenn92/Maintainerr/commit/1ebba9766421439689a0a63dde4a85aef23845f1))

## [2.0.4](https://github.com/jorenn92/Maintainerr/compare/v2.0.3...v2.0.4) (2024-06-19)

### Bug Fixes

- Added "Last Aired At" rule for shows & seasons (Thanks [@benfugate](https://github.com/benfugate)) ([63db845](https://github.com/jorenn92/Maintainerr/commit/63db845291445330f86b1c009c466341cf9735bc))
- Adjusted UI to listen to all interfaces, resolving issues with multiple networks ([#1104](https://github.com/jorenn92/Maintainerr/issues/1104)) ([017a25d](https://github.com/jorenn92/Maintainerr/commit/017a25d73a792728fa227c7bd526ed50e9c12a1a))
- Fixed an issue where .next/cache directory creation would fail when using a custom user ([#1102](https://github.com/jorenn92/Maintainerr/issues/1102)) ([fa9a30c](https://github.com/jorenn92/Maintainerr/commit/fa9a30c8181ccafe3614e2d5e113f61ff89a7a26))
- Fixed an issue where fetching some Plex ratingkeys from shows would fail ([2268513](https://github.com/jorenn92/Maintainerr/commit/226851358ad856d761985b8d3f6d20864cfe4ac0))
- Fixed an issue where having an operator on the first rule would make the rule return a 'null' value ([ce18dea](https://github.com/jorenn92/Maintainerr/commit/ce18dea65be7df37215671f7a9c810c8a34b7c76))
- Redirected all links to the hosted documentation & removed the internal Jsdoc documentation server ([#1134](https://github.com/jorenn92/Maintainerr/issues/1134)) ([0ed8164](https://github.com/jorenn92/Maintainerr/commit/0ed8164bac6894dc2c5094876a36e016cfd0caae)), closes [#1119](https://github.com/jorenn92/Maintainerr/issues/1119) [#1119](https://github.com/jorenn92/Maintainerr/issues/1119) [#1119](https://github.com/jorenn92/Maintainerr/issues/1119) [#1119](https://github.com/jorenn92/Maintainerr/issues/1119)

## [2.0.3](https://github.com/jorenn92/Maintainerr/compare/v2.0.2...v2.0.3) (2024-03-25)

### Bug Fixes

- Automatically prepend https for Overseerr, Sonarr and Radarr when choosing port 443 ([1616cfd](https://github.com/jorenn92/Maintainerr/commit/1616cfd0c4196b298fd5699621f17e07e68de768))
- Ensure proper URL generation on the settings pages by handling the pathname in hostnames correctly ([f8a80a7](https://github.com/jorenn92/Maintainerr/commit/f8a80a7787105e1d9a8e01f02785796fbccc3853))
- Fixed an issue where episodes would only be deleted, but not unmonitored when using the 'Unmonitor and delete episode' rule action ([#943](https://github.com/jorenn92/Maintainerr/issues/943)) ([070b381](https://github.com/jorenn92/Maintainerr/commit/070b381f05c1856e8789b32de8fef010350881c6))
- **rules:** Season action 'unmonitor and delete existing episodes' will now correctly remove and unmonitor existing episodes. The season itself will stay monitored. ([#951](https://github.com/jorenn92/Maintainerr/issues/951)) ([c5a135b](https://github.com/jorenn92/Maintainerr/commit/c5a135b94b42e7d2faf2b91ecda61d6ccfefa682))
- Shows will now be correctly unmonitored when using the 'unmonitor..' Sonarr action. Previously, only the seasons would be unmonitored ([e6bff13](https://github.com/jorenn92/Maintainerr/commit/e6bff13626a98852163cd7bf5c8ba921c78ec16b))

## [2.0.2](https://github.com/jorenn92/Maintainerr/compare/v2.0.1...v2.0.2) (2024-02-11)

### Bug Fixes

- Failure to fetch latest GitHub version crashes the UI ([#891](https://github.com/jorenn92/Maintainerr/issues/891)) ([4ce9ac9](https://github.com/jorenn92/Maintainerr/commit/4ce9ac9b353669db31b1781edff5d66f3b1addee))

## [2.0.1](https://github.com/jorenn92/Maintainerr/compare/v2.0.0...v2.0.1) (2024-02-09)

### Bug Fixes

- **docker:** ensure $HOME is set consistently for all configs. ([f952bba](https://github.com/jorenn92/Maintainerr/commit/f952bbaf103aeb90cf088742cf46bd8ca61b1477))
- Resolve SQL error during Plex collection recreation ([be1b801](https://github.com/jorenn92/Maintainerr/commit/be1b8017bd7d4c8387fa5cbea797e373d1f3e63b))
- Resolved an issue where Plex's SSL flag would not be updated correctly on the settings page ([d65927a](https://github.com/jorenn92/Maintainerr/commit/d65927a761439e1e3df511c3a5d3ba7e287db35c))

# [2.0.0](https://github.com/jorenn92/Maintainerr/compare/v1.7.1...v2.0.0) (2024-02-02)

### Bug Fixes

- **build:** Added a workaround for the 'Text file busy' error when using an old Linux kernel on the Docker host. ([19f75bd](https://github.com/jorenn92/Maintainerr/commit/19f75bd121412849b8fb86ff9b0d0d5d56bbc703))
- **collection handling:** Ensure media not found in Starr apps is still deleted if required by the Starr action ([#812](https://github.com/jorenn92/Maintainerr/issues/812)) ([d55bfe2](https://github.com/jorenn92/Maintainerr/commit/d55bfe28cee4c8bcccd8ea53abf160e2183871aa))
- **docker:** Improved flexibility by enabling custom users with the Docker 'user' directive. The previous implementation restricted this to the 'node' user ([496401f](https://github.com/jorenn92/Maintainerr/commit/496401fe6ff0a0c3167844f81d77af6a29858272))
- Move the supervisord.log file to the data directory ([#777](https://github.com/jorenn92/Maintainerr/issues/777)) ([cd5df98](https://github.com/jorenn92/Maintainerr/commit/cd5df989d566808c286a85152b7a1489a7caec62))
- **rules:** Addressed an issue where certain collection-related rules exhibited unexpected behavior when media was added to other groups in the same run ([56c133a](https://github.com/jorenn92/Maintainerr/commit/56c133ac6750dbad4a744e4d46ec2482fc58aba4))
- **rules:** Fixed an issue where the 'Plex - present in amount of other collections' rule wouldn't work with custom collections ([493a3ea](https://github.com/jorenn92/Maintainerr/commit/493a3ea4ddab441c70f4b27a03bbe2b7a67af88b))
- **rules:** Resolved an issue where the 'Overseerr - Requested by user' rule didn't work for local Overseerr users ([#822](https://github.com/jorenn92/Maintainerr/issues/822)) ([5391538](https://github.com/jorenn92/Maintainerr/commit/539153824cb8543f0d5b32576a86fe4892c62e01))
- **rules:** Resolved an issue where the Sonarr status rule was incorrectly mapped and couldn't function ([a4bb4df](https://github.com/jorenn92/Maintainerr/commit/a4bb4df691ba791330e5ecbc93508a449ea42809))
- **settings:** Resolved an issue where updated cron schedules were not visible on the UI until the application was reloaded ([87a2091](https://github.com/jorenn92/Maintainerr/commit/87a2091bdf975dd68a3de1397ba895292dac97c0))
- **tasks:** Improved task management by limiting the simultaneous execution of rule and collection handler tasks to one. Additionally, ensured that collection handling cannot occur concurrently with rule handling ([bb3d16c](https://github.com/jorenn92/Maintainerr/commit/bb3d16cc23020b5988530e2d524cdb37965ad208))
- **ui:** Added feedback to the manual rule & collection handling buttons ([f1183c0](https://github.com/jorenn92/Maintainerr/commit/f1183c0daa4ffd08d3e754a2f1db7cbec8138a31))

### Code Refactoring

- add data directory permission check ([bbced56](https://github.com/jorenn92/Maintainerr/commit/bbced56c64adb1ccb13f7d5bf05b5f5b34dc5fca))
- Updated UI Docker port to use non-privileged port 6246 ([4751079](https://github.com/jorenn92/Maintainerr/commit/4751079d42b2e2a87d14f801564e0138c63104e7))

### Features

- Added the ability to test media items against a rule, returning a detailed execution breakdown ([72cf392](https://github.com/jorenn92/Maintainerr/commit/72cf3922055ca1ffbddaf65acb6307fc94a5fe77))
- **collections:** Added a collection info screen with details and history logs & enhanced TypeORM Implementation, shifted running of migrations to the NestJS Process. ([e260985](https://github.com/jorenn92/Maintainerr/commit/e260985ffe15d27d3163957b1882ae6ff1e8bcfc))
- **collections:** Added an indicator to the collection media card that an item was added manually ([12a4cb2](https://github.com/jorenn92/Maintainerr/commit/12a4cb242aa81832db96d22c40cb7b7fb3f5a010))
- **collections:** Added exclusions to the collection detail screen ([76d29ef](https://github.com/jorenn92/Maintainerr/commit/76d29ef2522ee938b69d108727020b82bec59438))
- Implemented Winston logger for improved logging. Daily log rotation has been introduced, and logs are now stored under the /opt/data/logs directory ([0e3ab51](https://github.com/jorenn92/Maintainerr/commit/0e3ab511b8e42743050f780685a660fff45e739b))
- **rules:** Introduced the capability to import and export rules using YAML. Additionally, included a rule glossary in the documentation. ([97c52d4](https://github.com/jorenn92/Maintainerr/commit/97c52d456b06c9f35c4d414fe9b79fe5a58f8abe))
- **rules:** Added new rule: Plex - [list] Labels ([1c5a89a](https://github.com/jorenn92/Maintainerr/commit/1c5a89ab35a5c6b9d12119694dfc7977ec357784))
- **rules:** Added new variants of the existing collection rules for seasons and episodes, these will include collection data of the parent season/show as well ([#813](https://github.com/jorenn92/Maintainerr/issues/813)) ([9d91b4a](https://github.com/jorenn92/Maintainerr/commit/9d91b4addcc1e4d675c9125daf52f479bf532274))
- **rules:** Introduced Radarr & Sonarr rules to retrieve file locations ([#814](https://github.com/jorenn92/Maintainerr/issues/814)) ([5963c74](https://github.com/jorenn92/Maintainerr/commit/5963c7459fe3ea9a44120a1b8b84e99d5db8bd51))
- Run application as non-root ([006a122](https://github.com/jorenn92/Maintainerr/commit/006a122ac391c29fe5c6440c37cb0b4d4f954dbe))
- **settings:** Added the ability to find and load available Plex servers from the settings menu ([#811](https://github.com/jorenn92/Maintainerr/issues/811)) ([9c75917](https://github.com/jorenn92/Maintainerr/commit/9c75917f8c5db472bf7d4481e90a980f36edef7a))
- **ui:** Added a version indicator ([#807](https://github.com/jorenn92/Maintainerr/issues/807)) ([a126561](https://github.com/jorenn92/Maintainerr/commit/a12656197e4222028beaf9582e57c5fcccda471b))
- Upgraded to Yarn modern, improved the docker image size and added a contribution guide ([#770](https://github.com/jorenn92/Maintainerr/issues/770)) ([6233b71](https://github.com/jorenn92/Maintainerr/commit/6233b71f333ae83b26269c01e00d9072a18ea818))

### BREAKING CHANGES

- The container now runs as an unprivileged user. It is essential to ensure that the exposed data directory is read/writeable by either the user specified in the 'user' directive or, if no directive is provided, by the default UID:GID 1000:1000.
- Previously, the UI port was set to port 80, which is privileged. This has been updated to non-privileged port 6246. Ensure to adjust your Dockerfile or docker run command to reflect this change.

## [1.7.1](https://github.com/jorenn92/Maintainerr/compare/v1.7.0...v1.7.1) (2024-01-06)

### Bug Fixes

- **maintenance:** Extended the maintenance task with an action to remove orphaned collection objects ([f5826cc](https://github.com/jorenn92/Maintainerr/commit/f5826cc1f4e2997586ec1fa2cc704d7a85d01e8e))
- **plex:** Fixed an issue where fetching Plex users would fail if connection to plex.tv failed ([2458a8f](https://github.com/jorenn92/Maintainerr/commit/2458a8f62797d3122e2577493f73948c85ab4c9b))
- **rules:** Extended the Plex - rating rule ([ef95481](https://github.com/jorenn92/Maintainerr/commit/ef95481d8653d0d84bf3c00a92bf046b8abc50e6))
- **rules:** Fixed an issue where 'Plex - Present in amount of other collections' wouldn't work as expected ([1c4accd](https://github.com/jorenn92/Maintainerr/commit/1c4accdacf17738878cb60bde60bd176b3dc6426))
- **rules:** Fixed an issue where an item would be stuck inside the internal collection when it was removed manually ([1eae15f](https://github.com/jorenn92/Maintainerr/commit/1eae15f094ad081d20829db638f3cb44789f2137))
- **rules:** Fixed an issue where the "Plex - Last episode added at" rule order was affected by the library's Plex Episode Sorting setting ([67299c4](https://github.com/jorenn92/Maintainerr/commit/67299c4d6f94aa2f104694e4fab265fe4767af70))
- **rules:** Resolved an issue where a nullpointer could occur when fetching playlists. ([a0400b8](https://github.com/jorenn92/Maintainerr/commit/a0400b865999a986cfdcef6bb8603f8f0483e62b))

# [1.7.0](https://github.com/jorenn92/Maintainerr/compare/v1.6.10...v1.7.0) (2023-12-21)

### Bug Fixes

- **api:** added a 10s cancellation signal for outgoing status API calls ([3766b34](https://github.com/jorenn92/Maintainerr/commit/3766b3484b30310be64ce472adab502b1b08d2cd))
- **collection handler:** Improved handling of movies without Tmdb ID's in Plex metadata. ([9df2cd4](https://github.com/jorenn92/Maintainerr/commit/9df2cd4da6e9bd8b322fc262297744f493af09aa))
- **collectionHandler:** Fixed an issue where a media item without a tvdb id could crash te server ([c70bead](https://github.com/jorenn92/Maintainerr/commit/c70beadb6e5bd8b84220affeeb53861b8ccb94b4))
- **overview:** Reworked the overview add popup. It's now possible to manually add & remove seasons and episodes ([99329b2](https://github.com/jorenn92/Maintainerr/commit/99329b259dfc69832672ad03a8d471daeb90f383))
- **Plex:** Add container-size header to API calls that missed it ([069c281](https://github.com/jorenn92/Maintainerr/commit/069c281cd778b00f25aa9650eadda51ba18ba9ee))
- **rules:** Fixed an issue where errors would be printed in the log when handling a show without a valid tvdb id ([e2ad5e1](https://github.com/jorenn92/Maintainerr/commit/e2ad5e195b1d1c844f15cfb3442a30f68b01ec41))
- **rules:** Fixed an issue where Plex & Overseerr would use different usernames when the Plex display name was edited or contains special characters ([39c9529](https://github.com/jorenn92/Maintainerr/commit/39c952936cbeab8d9d43c4fe2e5fc531915c8e17))
- **settings:** Resolved an issue where resetting the Plex authentication token would fail ([17333e4](https://github.com/jorenn92/Maintainerr/commit/17333e4f8a70e36ec64bfd0a0f614b643084dcd0))
- **sonarr:** Fixed an issue where fetching series by TVDB ID could fail ([9866534](https://github.com/jorenn92/Maintainerr/commit/986653481735536d803d2c1dd373937d83451169))
- **tmdb:** Fixed an issue where an error could occur while trying to fetch the TMDB ID from an item ([bc5b918](https://github.com/jorenn92/Maintainerr/commit/bc5b91882919e73feb83d119493bff405c867d13))

### Features

- **maintenance:** Added a job that performs system maintenance tasks ([15b0b19](https://github.com/jorenn92/Maintainerr/commit/15b0b19837d411ea56d9c5758c3ede2a8c3b8286))
- **overview:** Reworked the exclusion feature to support season and episodes from the UI ([ee59907](https://github.com/jorenn92/Maintainerr/commit/ee59907e2a4478ee1f718237b9b2403dcc2feeb0))

## [1.6.10](https://github.com/jorenn92/Maintainerr/compare/v1.6.9...v1.6.10) (2023-11-23)

### Bug Fixes

- **settings:** Fixed an issue where initial Radarr & Sonarr configuration would crash the client ([94dfcff](https://github.com/jorenn92/Maintainerr/commit/94dfcffe5cd74ecde13585506374b23ceb5873a9))
- **ui:** Collection backdrop images now also leverage the configured caching option ([d28b530](https://github.com/jorenn92/Maintainerr/commit/d28b5303b2f7d2a13748f6a5ee4fc93f475ad4f8))
- **ui:** Replace leftover Image components with CachedImage ([c8d172f](https://github.com/jorenn92/Maintainerr/commit/c8d172ff82fe212ff3968c79b431720d0ea77335))

## [1.6.9](https://github.com/jorenn92/Maintainerr/compare/v1.6.8...v1.6.9) (2023-11-21)

### Bug Fixes

- **api:** Enhanced the external API caching mechanism to minimize redundant calls to external applications ([478da57](https://github.com/jorenn92/Maintainerr/commit/478da57a9f6d828e34b9f2a5fcf527a61df09529))
- **rules:** Added 2 rules for filtering Plex playlists ([e6f6621](https://github.com/jorenn92/Maintainerr/commit/e6f662174123fc6715ebd701dea0336027606f1c))
- **settings:** Added the ability to configure arr's with base URL ([5a94ac6](https://github.com/jorenn92/Maintainerr/commit/5a94ac6c2d6164aec2fe4c08a248bfa92dd1b8dc))
- **settings:** Added the ability to configure the cron rule & collection handler jobs ([3121cf6](https://github.com/jorenn92/Maintainerr/commit/3121cf6f1b54988e39ad9e356807466fe6ab1765))
- **settings:** Implemented the capability to customize the image caching behavior ([126881b](https://github.com/jorenn92/Maintainerr/commit/126881b2b9f234620272d3d451f7cf124d824606))

## [1.6.8](https://github.com/jorenn92/Maintainerr/compare/v1.6.7...v1.6.8) (2023-11-14)

### Bug Fixes

- **rules:** Added new rule 'Is part of latest aired/airing season' ([2f78a54](https://github.com/jorenn92/Maintainerr/commit/2f78a540c3e2806a5ee24c904136782aba71d040))
- **rules:** Alter the CONTAINS behavior so it now validates for partial matches ([a04fec2](https://github.com/jorenn92/Maintainerr/commit/a04fec238eaa364d428bbeb179d17a0a1c29167f))
- **rules:** Introduced the capability to detect partial text matches within text lists through the newly added 'Contains (Partial list match)' operator. ([5ee4c69](https://github.com/jorenn92/Maintainerr/commit/5ee4c6952a7f6f4ff8a86f57023df381d974a479))
- **rules:** Introduced the capability to include text lists in custom values using JSON notation ([aa0b229](https://github.com/jorenn92/Maintainerr/commit/aa0b229762862f49e6d3aa2b16c696a51d6607c8))

## [1.6.7](https://github.com/jorenn92/Maintainerr/compare/v1.6.6...v1.6.7) (2023-10-29)

### Bug Fixes

- **settings:** Fixed an issue where initial configuration could fail ([3bec671](https://github.com/jorenn92/Maintainerr/commit/3bec6713b38d64ef4d6ee5ba4d614008eef4bfb4))
- **ui:** Collection cards now scale correctly ([829e8a1](https://github.com/jorenn92/Maintainerr/commit/829e8a1ab17dd1c4547998fed86aed1314ab30ac))

## [1.6.6](https://github.com/jorenn92/Maintainerr/compare/v1.6.5...v1.6.6) (2023-10-27)

### Bug Fixes

- **rules:** Added Sonarr rules: 'Has unaired episodes', 'Number of monitored seasons / episodes' & 'Season has unaired episodes' ([71c3b25](https://github.com/jorenn92/Maintainerr/commit/71c3b25de162250f4af551364be4dd8b9d801bc6))
- **ui:** Improve media card spacing on different screen sizes ([8bd6f97](https://github.com/jorenn92/Maintainerr/commit/8bd6f9746772a4cef9ffb08df38fda5bdd9e0416))
- **ui:** The back button & searchbar now have a glass background ([6fcee47](https://github.com/jorenn92/Maintainerr/commit/6fcee47f85b43053d39c8a3ee70a2c1d0f095749))
- **ui:** The header back button is now the global return button. And the temporary collection detail 'rewind' button is gone ([1042de6](https://github.com/jorenn92/Maintainerr/commit/1042de6b9e736cb8e9a2e8174e88799f5793f161))

## [1.6.5](https://github.com/jorenn92/Maintainerr/compare/v1.6.4...v1.6.5) (2023-10-24)

### Bug Fixes

- **docker:** Added all components to a supervisor so component crashes are mitigated ([2ccc73d](https://github.com/jorenn92/Maintainerr/commit/2ccc73d8970541c0ea8e756f1354b02400b3f5b1))
- **rules:** Fixed an issue where 'OR' would not work as expected when used in rules (instead of sections) ([ef191b3](https://github.com/jorenn92/Maintainerr/commit/ef191b3dc03846533b27f714d37f3c2d6ec20428))
- **rules:** Fixed an issue where switching first values of the same type would not keep the previous second value, and could cause a corrupt rule ([e4fe5c1](https://github.com/jorenn92/Maintainerr/commit/e4fe5c108b1bd3e31e70f8f35368a19844892f71))
- **rules:** Fixed an issue where undefined return values during rule execution could crash the server ([a152251](https://github.com/jorenn92/Maintainerr/commit/a152251380897526c1da77915495aa736a33fbcd))
- **rules:** Improved Sonarr log messages ([c944e2d](https://github.com/jorenn92/Maintainerr/commit/c944e2d435c2f51497df0e0e0461ece69e49a760))
- **rules:** Improved the tvdb ID fallback mechanism for Sonarr rule values in case the tvdb ID is missing from Plex ([abd3dc8](https://github.com/jorenn92/Maintainerr/commit/abd3dc8bab4d86c2268220b39dc6fb08d2b7915c))
- **settings:** Fixed an issue where uppercase characters in hostname settings could cause a failure in communication ([a7f6351](https://github.com/jorenn92/Maintainerr/commit/a7f6351bdd05bd5c5980a2f63dd1b0d3a5200f6e))

## [1.6.4](https://github.com/jorenn92/Maintainerr/compare/v1.6.3...v1.6.4) (2023-10-10)

### Bug Fixes

- **rules:** Added clarification to the 'show on home' flag during rule creation ([2d4792d](https://github.com/jorenn92/Maintainerr/commit/2d4792d82524da5919a9a8bd141c31d4c9c772ca))
- **rules:** Fetching the watchHistory could throw an error when using the 'People that view show/season' rule ([9a1a3d6](https://github.com/jorenn92/Maintainerr/commit/9a1a3d6c47aabc4aeb57ac38e1190998652d3445))
- **rules:** Fixed some minor issues with NOT_CONTAINS & NOT_EQUALS ([fa08cbc](https://github.com/jorenn92/Maintainerr/commit/fa08cbc005fbd57fdf97292b13a275a964a03101))

## [1.6.3](https://github.com/jorenn92/Maintainerr/compare/v1.6.2...v1.6.3) (2023-10-05)

### Bug Fixes

- **rules:** Fixed an issue where contains would not work as expected when comparing 2 lists ([fd640e9](https://github.com/jorenn92/Maintainerr/commit/fd640e96019c8a605e228ddc9e4a6efcddec1fe1))

## [1.6.2](https://github.com/jorenn92/Maintainerr/compare/v1.6.1...v1.6.2) (2023-09-22)

### Bug Fixes

- **collections:** Added a 7 second timeout to the availability-sync trigger ([a662eda](https://github.com/jorenn92/Maintainerr/commit/a662eda76002390f5e88d35670767f11fb9d8e35))
- **rules:** Changed the default Overseer behavior to rely more on availability-sync. Added the option to trigger the old behavior (force remove requests) ([39f890c](https://github.com/jorenn92/Maintainerr/commit/39f890ce5cc90859084c3947fe656532c91c9a30))
- **rules:** Fixed an issue where not all rules would be available in the rule dropdown ([5f589e6](https://github.com/jorenn92/Maintainerr/commit/5f589e69d0fa3fb266da59a904c7b2cc6f6734f1))
- **rules:** Improved 'amount of collections' & added the 'Collections media is present in' rule values ([1ffb69b](https://github.com/jorenn92/Maintainerr/commit/1ffb69b4e98eaa7df06ab2a5aa0a67f62fcb7c3e))

## [1.6.1](https://github.com/jorenn92/Maintainerr/compare/v1.6.0...v1.6.1) (2023-09-19)

### Bug Fixes

- **rules:** Fixed an issue where list exclusions would always be checked ([9280100](https://github.com/jorenn92/Maintainerr/commit/92801004a8efe87dcf93a2919d0e30fa7159c8b3))

# [1.6.0](https://github.com/jorenn92/Maintainerr/compare/v1.5.0...v1.6.0) (2023-09-18)

### Bug Fixes

- **rules & collections:** Fixed rule & collection handling issues when not all apps were configured ([54a25d5](https://github.com/jorenn92/Maintainerr/commit/54a25d5354bc974058ca829fc2098f3ef043a61e))
- **rules:** Fix a problem where Sonarr's date rules don't work as expected ([d271fb0](https://github.com/jorenn92/Maintainerr/commit/d271fb050e66b787a28fff41b01e7e12bb789e58))
- **rules:** Fixed an issue where rule handling would fail when the Plex collection was manually removed. The collection will now get recreated. ([65f551d](https://github.com/jorenn92/Maintainerr/commit/65f551d412cb6c5c480114ed2d71e196607d803d))
- **settings:** Disabled configuration of apps while Plex is not yet configured ([69def0c](https://github.com/jorenn92/Maintainerr/commit/69def0cef289b5f2dbc3a5a87a408e05ce0be02e))

### Features

- **rules:** Added the possibility to add removed media to \*arr's list exclusion ([37b511a](https://github.com/jorenn92/Maintainerr/commit/37b511aed262ac8d6957d6045e0b8932f1634d6f))

# [1.5.0](https://github.com/jorenn92/Maintainerr/compare/v1.4.2...v1.5.0) (2023-09-15)

### Features

- **rules:** Add possibility to unmonitor shows & movies without removing the files ([f41c2e8](https://github.com/jorenn92/Maintainerr/commit/f41c2e87c1c4ab6c0a2f339049f6995684321c11))
- **rules:** added the ability to create rules for seasons & episodes ([#474](https://github.com/jorenn92/Maintainerr/issues/474)) ([b6e8a6c](https://github.com/jorenn92/Maintainerr/commit/b6e8a6ccaf31f2be6ba389db64fbabb0ee40d263))

## [1.4.2](https://github.com/jorenn92/Maintainerr/compare/v1.4.1...v1.4.2) (2023-08-09)

### Bug Fixes

- **rules:** Fixed an issue where 'all episodes seen by' would not always work correctly after PR [#438](https://github.com/jorenn92/Maintainerr/issues/438) ([9862b48](https://github.com/jorenn92/Maintainerr/commit/9862b483128d20ab27119a9550ae61b720a79724))

## [1.4.1](https://github.com/jorenn92/Maintainerr/compare/v1.4.0...v1.4.1) (2023-08-01)

### Bug Fixes

- **plex-api:** fixed a problem where the initial creation of a Plex collection would fail ([a06f261](https://github.com/jorenn92/Maintainerr/commit/a06f26191d8313826103447372200726feec46f6))
- **rules:** fix a problem where "all available episodes seen by" not returned correctly when episode 1 of season 1 is not present ([2d890cc](https://github.com/jorenn92/Maintainerr/commit/2d890cc81b16d19dfe33e833cd0d130d5d18872b))
- **rules:** Fix a problem where booleans would always default to 'true' when editing rules ([bd6a68e](https://github.com/jorenn92/Maintainerr/commit/bd6a68e03b463fed24b3c94e6db8fd9c3d54b29b))
- **rules:** Fix a problem where the sonarr action would always default to the first option when editing rules ([811ef66](https://github.com/jorenn92/Maintainerr/commit/811ef6693016947f96536d536bd42dfa272ee243))
- **ui:** fixed an issue where the collection's library picker would behave wrong ([b6c5f83](https://github.com/jorenn92/Maintainerr/commit/b6c5f83786c1084034af5322b0f7a6376a4fd2a6))

# [1.4.0](https://github.com/jorenn92/Maintainerr/compare/v1.3.2...v1.4.0) (2023-02-21)

### Bug Fixes

- **docs:** fixed some documentation typo's ([331261f](https://github.com/jorenn92/Maintainerr/commit/331261f7e6b83f470586e57ac893a3c2aeebe581))
- **rules & collections:** improve error handling ([9746045](https://github.com/jorenn92/Maintainerr/commit/9746045579a1de884f0297bec3cf517b9cdb9f1c))
- **rules:** fix a problem where media couldn't get added anymore when something unexpected had happened to the Plex collection ([f0dcea7](https://github.com/jorenn92/Maintainerr/commit/f0dcea7e444505f2e953624ea439782b5b3cceeb))

### Features

- **rules & collections:** Manual Plex collections now auto sync with Maintainerr ([2a52436](https://github.com/jorenn92/Maintainerr/commit/2a52436ab000f31bd5d736617b6e3ad6669a17ab))
- **rules:** add the possibility to bypass Maintainerr's rule system. ([b037d11](https://github.com/jorenn92/Maintainerr/commit/b037d11aa176a285da6b911eb60179f48bbba5fa))

## [1.3.2](https://github.com/jorenn92/Maintainerr/compare/v1.3.1...v1.3.2) (2023-01-21)

### Bug Fixes

- app doesn't crash anymore on some raddar/sonnarr api errors ([f1a25e1](https://github.com/jorenn92/Maintainerr/commit/f1a25e1de59976bcee6ffc8ec40e69d8d8f01580))
- **collections:** Add extra add / removal logs in case of failure ([1d2a6e2](https://github.com/jorenn92/Maintainerr/commit/1d2a6e2eb0316e0c64eae3ceec6159f028979391))
- **collection:** Set machineId when needed if it wasn't set during boot (e.g. Plex wasn't available) ([0189670](https://github.com/jorenn92/Maintainerr/commit/01896707427b44802c63380a04e4877cb5d489bd))
- **docs:** added the need to disable Overseer's 'Enable CSRF Protection' setting to the docs ([256bd48](https://github.com/jorenn92/Maintainerr/commit/256bd4811e1d1df8f21e4b8ccee90079fe8489d5))
- **modal:** fix a problem where a missing image symbol could be shown in some modals ([4738732](https://github.com/jorenn92/Maintainerr/commit/4738732bc98b0cd1316c3373d1e653fc25a56b01))
- **overseerr:** fix a problem where Overseerr media would only be cleared if a request exists ([b31e68d](https://github.com/jorenn92/Maintainerr/commit/b31e68d3f7aa9c8024409813a344b94deb1155b0))
- **ui:** collection background images are now correctly shown again ([5b5e182](https://github.com/jorenn92/Maintainerr/commit/5b5e182eb0887ddecac8f5dfcb27e859cf93f7e2))

## [1.3.1](https://github.com/jorenn92/Maintainerr/compare/v1.3.0...v1.3.1) (2022-11-19)

### Bug Fixes

- **collections:** Fix an issue where collections might not be deleted when empty. This results in a failure to add new media ([e3c6e1f](https://github.com/jorenn92/Maintainerr/commit/e3c6e1f93d20d413977caa730dd9f48441ff06bc))
- **collections:** fix log errors when trying to remove media from an already empty collection ([b7f89f2](https://github.com/jorenn92/Maintainerr/commit/b7f89f27fe99203e9932615ec43e93971993a04a))

# [1.3.0](https://github.com/jorenn92/Maintainerr/compare/v1.2.3...v1.3.0) (2022-09-30)

### Bug Fixes

- **community rules:** Close modal after upload ([473e732](https://github.com/jorenn92/Maintainerr/commit/473e732c217a792cbe064d393299fe97fa93c100))
- **community rules:** Improve spacing on community upload modal ([9cf575a](https://github.com/jorenn92/Maintainerr/commit/9cf575af54006598d59b42eb2d025e8cfde87803))
- **community rules:** Only show rules matching the selected library type ([c485a98](https://github.com/jorenn92/Maintainerr/commit/c485a98804d4efa7cd59a25257af10e9e35786ce))
- **docs:** docker compose yml spaces ([5b18322](https://github.com/jorenn92/Maintainerr/commit/5b18322b8c87204948527d5fdc36593237998055))

### Features

- **community rules:** Add the possibility to load & upload rules made by the community ([6eebeac](https://github.com/jorenn92/Maintainerr/commit/6eebeac4177772a457c58cc9a178b08aae4150d1))

## [1.2.3](https://github.com/jorenn92/Maintainerr/compare/v1.2.2...v1.2.3) (2022-06-29)

### Bug Fixes

- **build:** fix armv7 build issues ([073378c](https://github.com/jorenn92/Maintainerr/commit/073378cecc9341ec7cd35838395407f242f1b145))

## [1.2.2](https://github.com/jorenn92/Maintainerr/compare/v1.2.1...v1.2.2) (2022-06-10)

### Bug Fixes

- **ui:** searchbar too wide after latest tailwind update ([db0cd88](https://github.com/jorenn92/Maintainerr/commit/db0cd883f7729617151434208e3cdbdfc460a85b))

## [1.2.1](https://github.com/jorenn92/Maintainerr/compare/v1.2.0...v1.2.1) (2022-05-09)

### Bug Fixes

- **rules:** selecting boolean now auto sets value to 'true' ([39b90f0](https://github.com/jorenn92/Maintainerr/commit/39b90f0393e33a959aeb32865b274b16aacf907f))
- **settings:** obfuscate api keys ([1ad9b0a](https://github.com/jorenn92/Maintainerr/commit/1ad9b0a4972705474b33cbd38b86bcf2a08b133e))
- **ui:** hide navbar on initial load ([1c551a2](https://github.com/jorenn92/Maintainerr/commit/1c551a269614deffc47fbb65ebd588a463ba93ad))

# [1.2.0](https://github.com/jorenn92/Maintainerr/compare/v1.1.2...v1.2.0) (2022-05-06)

### Bug Fixes

- **settings:** fix missing plex auth key when saved after authentication ([d64fa8c](https://github.com/jorenn92/Maintainerr/commit/d64fa8cbcc14154d503792f6abe9767f28ac24e6))
- **ui:** docs button on each setting page ([a58cc85](https://github.com/jorenn92/Maintainerr/commit/a58cc855c561954405cce949afd5141bf647b091))
- **ui:** white background on input fields after tailwind upgrade ([3c27c24](https://github.com/jorenn92/Maintainerr/commit/3c27c24f92da85fdfe24e1101d9cfb4924c78d2f))

### Features

- **rules:** add 'is requested in overseerr' option ([2c3d469](https://github.com/jorenn92/Maintainerr/commit/2c3d469967533e7aab61d1a1ff3f86a21c4504cd))
- **rules:** new boolean custom type ([5a08fae](https://github.com/jorenn92/Maintainerr/commit/5a08fae75bb06821afd0191bb1fa5d0e9323fd71))

## [1.1.2](https://github.com/jorenn92/Maintainerr/compare/v1.1.1...v1.1.2) (2022-05-04)

### Bug Fixes

- **migration:** remove logic to move db from old location ([1da6474](https://github.com/jorenn92/Maintainerr/commit/1da6474555dc73cf9c221df33da60100a5fac438))
- **overview:** suppress image not found error ([7390a50](https://github.com/jorenn92/Maintainerr/commit/7390a50748de79aacb06b7642963f37086ad2f05))

## [1.1.1](https://github.com/jorenn92/Maintainerr/compare/v1.1.0...v1.1.1) (2022-05-04)

### Bug Fixes

- **docker:** add ormconfig during build step ([97d4411](https://github.com/jorenn92/Maintainerr/commit/97d4411c24205574852b983d8a4233fa0b5f348d))
- **docker:** add sharp during build step ([7887612](https://github.com/jorenn92/Maintainerr/commit/78876124c1eb3ed827983fc6ab795908c4e58424))
- **docker:** fix sharp install during docker build ([f54cb2a](https://github.com/jorenn92/Maintainerr/commit/f54cb2af2f2112ada8b52a7d620a494b5d20a84e))
- **docker:** set timeout during yarn install to unlimited ([71a61f8](https://github.com/jorenn92/Maintainerr/commit/71a61f84a9d01eeb28ac53574684cf0b0cc2cda6))

# [1.1.0](https://github.com/jorenn92/Maintainerr/compare/v1.0.0...v1.1.0) (2022-05-03)

### Bug Fixes

- **babel:** inconsistency in .babelrc ([f92fb5a](https://github.com/jorenn92/Maintainerr/commit/f92fb5a60a1710e3d94e7edc051c6de82e079d39))
- **deps:** remove semantic-release-docker-buildx dep ([b97e13c](https://github.com/jorenn92/Maintainerr/commit/b97e13ce436a6c97485886661e5321fd14947e32))
- **release:** Remove buildx build steps from release ([6c19466](https://github.com/jorenn92/Maintainerr/commit/6c19466a272ef70cc6411aa7a8f4f05cd061ae7b))
- Use force on npm install of UI ([bf5f933](https://github.com/jorenn92/Maintainerr/commit/bf5f9339195315a8011f6900d87b8b7dbe1a11e8))

### Features

- **release:** add multibranch build step ([b993dd2](https://github.com/jorenn92/Maintainerr/commit/b993dd24eefde6de4f17bae0f24a9983a67024cb))
