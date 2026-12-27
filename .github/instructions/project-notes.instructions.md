---
applyTo: "**"
---

# Maintainerr - Project Notes & Handoff Knowledge

Hard-won, non-obvious knowledge about this codebase that isn't derivable from the
code, git history, or [ARCHITECTURE.md](../../ARCHITECTURE.md). Accumulated while
working on the rule engine, media-server integrations, the Tailwind v4 migration,
and the build/migration toolchain. Agent-neutral - meant to be read by Claude,
GitHub Copilot, and Codex.

Read [ARCHITECTURE.md](../../ARCHITECTURE.md) for the system map and
[AGENTS.md](../../AGENTS.md) for the command/workflow reference first; this file
covers the "why" and the traps those don't.

---

## Conventions (apply to all committed artifacts)

These are project conventions, established through review feedback. They apply to
code, comments, tests, fixtures, docs, commit messages, and PR bodies - not to
conversational chat.

- **Call the request service "Seerr" - never "Overseerr" or "Jellyseerr".**
  Maintainerr abstracts both behind a single "Seerr" layer
  (`modules/api/seerr-api/`, `SeerrApiService`). Naming one leaks implementation
  and implies favoritism. Even when verifying behavior against a specific
  upstream's source, write "Seerr" in the output. Use a product-specific name
  only in code provably specific to it (none exists today).

- **Never use real media titles** (movies, shows, books, games) in any committed
  artifact. Use generic placeholders: "Sample Series", "Franchise A Collection",
  "a movie collection". Brand/franchise names create IP-association noise and
  date the code.

- **Prefer manual string ops over regex.** Default to `charCodeAt`, `slice`,
  `startsWith`/`endsWith`, `.toLowerCase()`, char-index while-loops. Use regex
  only when manual ops would be materially more complex (multi-line, lookahead).
  For trailing/leading slashes or whitespace, write a small char-by-char helper
  rather than `.replace(/\/+$/, '')`. Rationale: explicit, no hidden engine cost,
  no surprises on empty input or unicode.

- **Never use em or en dashes; always use a plain hyphen `-`.** This applies to
  every committed artifact: code, comments, log and UI strings, tests, commit
  messages, and docs. Do not paste `—` (U+2014) or `–` (U+2013); type `-`
  (U+002D). Disable any "smart dash" autocorrect in your editor. Rationale:
  a single ASCII dash keeps logs, diffs, and greps consistent and copy-paste
  safe. To find stragglers: `git ls-files | xargs grep -lP '[\x{2013}\x{2014}]'`.

- **Prefer the codebase's existing idiom over adding a dependency.** When a
  feature request or issue names a specific library (e.g. `p-limit` for bounded
  concurrency), check first whether the repo already solves it. It does for
  bounded concurrency: chunk + `Promise.all` (see `addBatchToCollection` and the
  metadata-refresh loop). Only add a dep when the existing idiom genuinely can't
  do the job, and say why. Such library suggestions in issues are often
  AI-sourced - don't take them at face value.

Scope, regression preservation, validation, and PR completion follow the
[PR workflow](implementation.instructions.md#pr-workflow). For data changes,
preserve existing evaluation semantics unless changing them is the requirement.

### Working-style preferences of the prior maintainer

Kept for continuity; the next maintainer may adjust these.

- **PRs:** brief body (what changed and why, a few bullets). No "Test plan"
  section. No Claude Code attribution footer or `Co-Authored-By: Claude`.
  Validation is done manually + via CI.
- **Updating a PR branch:** rebase onto latest origin first (PR branches drift -
  one was 20 commits behind by the time edits finished), fold into one clean
  commit (`git reset --soft` then a single commit), run the **full** repo suite
  (`yarn test`, not just affected specs), then push. Verify
  `git rev-list --left-right --count origin/<branch>...HEAD` is `0 N` (clean
  fast-forward, no force-push). Keep diffs minimal - don't rename existing
  variables without cause.

---

## UI (apps/ui)

### Tailwind CSS v4 (CSS-first)

The UI is on **Tailwind v4, CSS-first** - there is **no `tailwind.config.js`**.

- Built via the `@tailwindcss/vite` plugin (not PostCSS). No `postcss.config`,
  no `autoprefixer`, no `@tailwindcss/aspect-ratio`.
- `apps/ui/styles/globals.css` is the single source of truth: `@import
'tailwindcss'`, `@plugin "@tailwindcss/forms" { strategy: base; }`,
  `@plugin "@tailwindcss/typography";`, and a `@theme` block defining the custom
  palettes (error, success, info→zinc, warning→amber, maintainerr,
  maintainerrdark), `--font-sans`, `--breakpoint-xs`. Custom transition
  utilities: `@utility transition-width` / `transition-max-height`.
- Prettier uses `tailwindStylesheet: './styles/globals.css'` (not
  `tailwindConfig`).

**v4 constraints (apply whenever you write UI):**

- `bg-opacity-*` / `text-opacity-*` don't exist → use the `/<n>` slash syntax
  (`bg-zinc-900/80`). The old opacity classes render fully opaque, silently.
- `@tailwindcss/forms` is loaded with `strategy: base` on purpose - its default
  strategy registers a `.form-input` utility that collides with (and, under v4
  layer ordering, beats) the app's own `.form-input` component class. Don't
  change the strategy.
- Checkbox focus ring = blue ring + **white offset ring**; `focus:ring-0` alone
  leaves the white offset - you also need `focus:ring-offset-0`.
- `@tailwindcss/typography` prose colors must be set via `--tw-prose-*` vars in an
  **unlayered** `.prose` rule (layered rules lose to the plugin's own `.prose`).
- v4 class names: `shadow-sm` (not `shadow`), `rounded-sm` (not `rounded`),
  `outline-hidden` (not `outline-none`), `bg-linear-to-*` (not `bg-gradient-to-*`).
- **Checkbox standard:** there is one `.checkbox` class in globals.css
  (`@layer components`). Every `<input type="checkbox">` uses
  `className="checkbox"` and nothing else - it bundles size/rounding/maintainerr
  fill/zinc border + the no-ring focus fix. Don't reintroduce per-checkbox inline
  styling.

**v4.x features in use:**

- `color-scheme: dark` is set on `html` (base layer) - native controls render
  dark; don't re-add per-control dark hacks.
- The `ul.cards-vertical` grid breakpoint is a **`@container` query** (440px);
  Overview/Content wraps the grid in `<div className="@container">`. It sizes to
  the wrapper, not the viewport.
- `field-sizing-content` on the rule-group Description (AddModal) and overlay Text
  (PropertiesPanel) textareas (auto-grow).
- `text-shadow-sm` on MediaCard poster-overlaid year/title/summary.
- **Default border color is `currentColor`** (v4 Preflight `border:0 solid`;
  there is no compat shim). If you add a bordered element, give it an explicit
  `border-*` color - the app standard divider is `border-zinc-700`.

### UI implementation conventions

- **Always prefer the shared UI primitives first.** Before building bespoke form
  or settings chrome, check `apps/ui/src/components/Forms/` and
  `apps/ui/src/components/Common/`. Today that means using shared field
  components such as `Input`, `InputGroup`, `InputAdornment`, `FieldJoin`,
  `Select`, `SelectGroup`, `SelectAdornment`, plus shared action controls like
  `SaveButton` and `TestingButton`, instead of recreating equivalent markup and
  Tailwind classes inline. If something is missing, extend the shared primitive
  rather than introducing a one-off version in a page component.
- **Service card layout:** keep names, URLs and tag labels full width. Pair
  short fields such as Base Path and API key in two-column rows, stacked on
  mobile. Use the shared form inputs and global field styles.
- **DRY** - no one-off duplicated feedback/loading patterns. Use
  `apps/ui/src/components/Settings/useSettingsFeedback.tsx` for inline page
  feedback (not toasts) on normal settings saves. For joined field layouts and
  prefix/suffix adornments, compose the `FieldJoin` / `SelectGroup` /
  `*Adornment` components above rather than repeating their Tailwind classes
  inline.
- **Avoid `useEffect` and `useCallback`** - prefer derived values, event
  handlers, and library-native reactive APIs (e.g. react-hook-form's `values`
  option to sync a form to loaded data instead of `useEffect(reset)`). An effect
  that resets/derives state from an unstable reference (a hook returning a fresh
  object each render) causes infinite render loops → vitest OOM/SIGTERM in CI.
- **Loading spinners:** full `LoadingSpinner` = delayed (only when a wait is
  expected); `SmallLoadingSpinner` = immediate inline feedback.
- **Layout stability:** reserve space for late-loading UI; keep tab/card structure
  stable; placeholders must not change active state or shift surrounding UI.
- Favor reusable, consistent components and solid React patterns; avoid
  unnecessary abstraction; match existing patterns to avoid regressions.

---

## Rule engine (apps/server, modules/rules)

### Comparator: keep EXISTS / value-comparison orthogonal

Value-comparison operators (BEFORE, AFTER, EQUALS, NOT_EQUALS, …) stay
**fail-closed** when the operand is missing. Existence is handled separately by
**EXISTS / NOT_EXISTS**. Do **not** silently expand a comparison to also mean
"never happened."

Why it matters: special-casing BEFORE-on-null for temporal properties
(`lastViewedAt`, `sw_lastWatched`) makes `NOT_EQUALS <date>` match every
never-watched item - a semantic expansion, not a fix. The correct layer for
"never watched" is the **getter contract** (null = confirmed absent,
undefined = error), not the comparator.
Users get "never watched OR older than X days" by composing
`NOT_EXISTS OR BEFORE X` explicitly. Push back on rule-engine fixes that change
what BEFORE/AFTER/EQUALS/NOT_EQUALS do for null/undefined inputs.

### Section operator semantics

Each rule section combines with the previous via the operator on the section's
**first** rule. An unset operator is stored as `null`, so the comparator must
null-guard before coercing - `+null === 0` is `true` in JS, which would
otherwise read an unset operator as AND. Within-section default is OR;
section-boundary default is AND. YAML export/import must use a **null check**
(not a truthy check) for the operator, since AND is `0` and would be dropped.

### Rule evaluation performance

- **Operand resolution runs in bounded-parallel batches.**
  `rule.comparator.service.executeRule` resolves firstVal/secondVal for all items
  in chunks via `Promise.all` (the codebase idiom - not `p-limit`), then runs the
  mutation loop. Knob: `RULE_EVALUATION_CONCURRENCY` in `rules.constants.ts`
  (default **8**). Keep this as a **single global batching layer** - do not nest
  it inside getters, or you get N×N fan-out.
- **Don't raise the concurrency.** 8 is deliberate: higher values over-drive a
  constrained all-in-one NAS's Tautulli history queries past the request timeout,
  triggering axios retries that pin CPU and stall the run. There is intentionally
  no user-facing knob.
- **`ArrLookupCache`** (`modules/rules/helpers/arr-lookup-cache.ts`): a run-scoped
  memo created in the executor for the eval loop only, never passed to
  `handleCollection`/actions, so empty-show cleanup still reads fresh. The
  handling loop has a separate instance that memoizes only list reads: the
  full-library listings the id fallback reads (#3787) and a series' episode
  and episode-file lists (#3857, #3896). Single-item lookups stay fresh there.
  Many getters use it for reads that many of a run's items share. An API-layer
  response cache does not replace it: it stores an answer only once it arrives,
  so it neither shares the first reads of items evaluated at the same time nor
  keeps a failure (#4256). The \*arr lookups themselves stay `getWithoutCache`.
- **Do not retain full comparison stats for every scanned item.**
  `RuleExecutorService` should keep detailed `IComparisonStatistics` only for
  items that may be newly added to a collection. Holding per-item stats across
  the full library can OOM large runs, and removal paths do not need fully
  populated reasons.
- All rule caches are in-memory and `cacheManager.flushAll()` runs at every
  rule-group run start (the persistent caches are exempt: tmdb, tvdb,
  sportarrmetadata, tracearr and the two watch-history snapshots, which the job
  manager drops at the end of each batch) - every other cache starts cold each run;
  nothing in memory survives a restart, only SQLite does.

### Streamystats watchlist rules - Jellyfin only

`Application.STREAMYSTATS` (enum id **8**, see `packages/contracts/src/rules/`)
is the Jellyfin analog of Tautulli-for-Plex. Two properties:
`isInWatchlist` (BOOL) and `watchlistedByUsers` (TEXT_LIST). There is
intentionally no `isPromoted` property - promoted-only-private lists are
unreachable with the auth Maintainerr has (see below).

Non-obvious facts:

- A Streamystats "watchlist" is a user-created **named curated list** (tables
  `watchlists` / `watchlist_items`), NOT a Plex-style personal want-to-watch
  flag. Its `itemId` equals the Jellyfin item ID, so membership maps directly.
  Do not reuse the Plex watchlist property semantics.
- The watchlist endpoints authenticate with
  `Authorization: MediaBrowser Token="<jellyfin_api_key>"`, **not** `Bearer`
  (only the item-details endpoint accepts Bearer). `getWatchlistMembership()`
  overrides the Authorization header per request.
- Maintainerr authenticates with a Jellyfin **server API key**, which Streamystats
  resolves to a `system-api-key` pseudo-user → **only PUBLIC watchlists are
  reachable**. Private/promoted-only lists are intentionally invisible.
- The membership snapshot is cached in the shared `streamystats` NodeCache (key
  `watchlist-membership`), which is `flushAll()`'d between rule-group runs - the
  correct lifecycle (no hand-rolled `Date.now()` memo). TTL/key constants live in
  `modules/api/streamystats-api/streamystats-api.constants.ts`.
- The getter returns `undefined` (transient skip) when membership is null;
  `false`/`[]` only when genuinely fetched. This prevents a failed lookup from
  flipping negative list comparisons and matching protected items.
- Streamystats user ids ARE the Jellyfin user ids (verified live), while its
  copy of the display name is nullable and can lag a rename. Rules store the
  media-server username; the getter resolves that name against the Jellyfin
  user list and then matches statistics rows **by id**, never by
  Streamystats' name column.
- Gating mirrors Tautulli: UI gate folded into the Jellyfin line in RuleInput
  `shouldFilterApplication`; server gate in `getRuleConstants()` removes the
  Application when `streamystats_url` / `jellyfin_api_key` are unset. Emby stays
  unsupported (Streamystats is Jellyfin-only).

### Rule regression harness

`apps/server/test/rules-test-matrix.e2e.ts` boots a real Nest app + real
`RuleComparatorServiceFactory` / `RulesController` / `RulesService` and POSTs to
`/api/rules/test`, with `MediaServerFactory` + `ValueGetterService` mocked so the
app behaves as if the media server is live and returning values. Each scenario
lists `rules` (sections + operators) and `values` (shifted per getter call, in
rule order). It is a **script that prints JSON** (`yarn workspace
@maintainerr/server test:e2e`), meant for cross-refactor comparison - add
scenarios here to regression-test comparator / section-combine behavior end-to-end
through the HTTP path. This verifies the rule engine with mocked providers;
it does not establish real media-server integration coverage.

### Testing YAML import/export and community-rule import

Two distinct import paths - they do **not** share code, so test both:

- **YAML file export/import** → `POST /api/rules/yaml/encode` and `/yaml/decode`.
  `decode` runs `getCustomValueFromIdentifier` (`encode` does not).
- **Community rules** → fetched from `https://community.maintainerr.info`, served
  by `GET /api/rules/community` as `JsonRules` (an **array**, already parsed - not
  a string; `repr()` just makes it look Python-styled). Imported via the
  cross-server converter `POST /api/rules/migrate` (`migrateImportedRuleDtos`).
  This path never touches the YAML decoder.

No media server is required for either (both are parse + migrate, no live getter
calls); just `yarn dev`. `mediaType` is the **string** union (`"movie"`/`"show"`,
from `@maintainerr/contracts`), not a number - encode/decode reject a mismatch.

Quick checks (Jellyfin server configured):

- **Round-trip:** `GET /api/rules/<id>/rules` → parse each row's `ruleJson` →
  `encode` → `decode` and assert the rule count is preserved and the YAML has no
  `App.undefined`.
- **AND survives export (#2971):** encode a 2-section group whose section-1 first
  rule has `operator: 0` and assert the YAML contains `operator: AND`.
- **Unresolved property is skipped, not rejected (#2976):** corrupt one
  `firstValue` in encoded YAML, decode, assert `code:1` with `skipped: 1`.
- **Cross-server remap (#2976):** `POST /api/rules/migrate` with a rule mixing a
  Plex media-server prop (`[0, …]`) and a Seerr value (`[3, …]`); assert the
  media-server field remaps to the configured app and the Seerr field is left
  untouched (firstVal/lastVal migrate independently).
- **All v2.0.0+ community rules import:** fetch `/api/rules/community`, filter
  `appVersion >= 2.0.0`, POST each rule's `JsonRules` array to `/api/rules/migrate`,
  assert every one returns `code:1` (incompatible props for the configured server
  come back as `skipped > 0`, which is correct, not a failure).

---

## Cross-server media abstraction

- **Emby/Jellyfin set a movie's `parentId` to its library-folder id** (Emby's
  `getParentId` falls back to `item.ParentId`); Plex leaves a top-level movie's
  parent empty. So any logic that infers "this item is a season/episode" from
  `parentId`/`grandparentId` **presence** misclassifies Emby/Jellyfin movies.
  **Always switch on the server-agnostic `item.type`**
  (`'movie' | 'show' | 'season' | 'episode'`), never on
  `parentId`/`grandparentId` truthiness. (`notifications.service.ts` `getTitle`
  is one place this matters.)
- **Emby user-scoped reads differ from writes.** Collection metadata reads and
  full-library size scans should prefer `/Users/{userId}/Items...` when
  `emby_user_id` is configured; the plain `/Items/...` path can miss or 404 in
  user-authenticated flows even though the update write endpoint remains
  `POST /Items/{itemId}`.
- **"Is this item gone?" → use `IMediaServerService.itemExists`, never
  `getMetadata` falsiness.** `getMetadata` returns `undefined` for both a
  genuinely-absent item _and_ a transient error (network / 5xx / auth) on all
  three servers, so keying a deletion/cleanup off `!getMetadata()?.id` can drop
  live data on a blip. `itemExists` returns `false` only on a confirmed
  404/empty result and **throws** on anything inconclusive; callers default to
  "present" on throw (`let exists = true; try { … } catch { logger.debug }`) so
  uncertainty never deletes. It's the single existence primitive on the shared
  interface - consumed by the collection handler, `removeStaleCollectionMedia`
  and the overlay processor, among others - so don't reintroduce a per-subsystem
  copy.
- **"Is this _collection_ gone?" → `getCollection(id, true)`.** Same rule one
  level up: `undefined` means the server answered 404, a throw means the lookup
  failed. Unlinking on a failed lookup is what produces a duplicate collection
  beside the real one, because the next add recreates it and the original is
  orphaned with its poster, sort and members (#3344). All three adapters
  implement it that way; `CollectionsService.probeMediaServerCollection` is the
  single caller-side helper.
- **`instanceof AxiosError` never matches errors thrown by `@jellyfin/sdk`.**
  The SDK is ESM-only and resolves axios's ESM build, while the compiled server
  is CommonJS and resolves axios's CJS build - two module instances, two
  `AxiosError` classes. Use `isAxiosError(error)` (duck-types on the error's own
  flag) anywhere an SDK failure can arrive: the Jellyfin adapter and
  `utils/connection-error.ts`. A spec that builds a local `new AxiosError()`
  will pass while production silently takes the wrong branch, so
  `jellyfin-adapter.service.spec.ts` fabricates SDK-shaped errors instead
  (`createSdkAxiosError`). Emby is unaffected - its axios instance comes from
  the server's own import.
- **Jellyfin 12 reports `Version: 12.0.0`, and nothing may compare that
  string.** Upstream dropped the leading `10.`, so `10.12` became `12.0`. The
  adapter stores and logs the version as an opaque string
  (`verifyConnection`, `initialize`, `testConnection` and `getStatus` in
  `jellyfin-adapter.service.ts`) and no code path compares it,
  which is the only reason 12 works unchanged. Keep it that way: a naive
  comparison against `"10.11"` reads `12.0.0` as older. `getLibrariesStorage`
  is the shape to copy - it decides on the response status of
  `GET /System/Info/Storage`, not on a version number.
- **Jellyfin 12 rejects `X-Emby-Token` and `?api_key=` with 401.** Only
  `Authorization: MediaBrowser Token="<key>"` is accepted, while 10.11 still
  honours all three, so a script that works against one server 401s against the
  other. `@jellyfin/sdk` sends the header form and no Jellyfin call in this repo
  builds its own URL (images go through `getImageApi`), so this reaches users'
  own scripts rather than Maintainerr, and it is worth naming in a support
  reply. Checked against 12.0-rc5 with 10.11.11 as a control: public system
  info, users, media folders, item listings and `GET /System/Info/Storage` all
  answer on both, on `@jellyfin/sdk` 0.13.0; re-checked on 1.0.0 against 12.0.0.
- **Collection collapsing is where 12 does behave differently, and
  `collapseBoxSetItems=false` is what makes that safe.**
  `Folder.CollapseBoxSetItems` is identical on both branches and short-circuits
  on an explicit parameter, so `false` beats the server's own grouping setting
  everywhere - which is the only reason a grouped library does not feed
  collections into rule matching. Without the parameter the two diverge: 10.11
  collapses in memory and only when `EnableGroupingMoviesIntoCollections` is on,
  while 12 collapses in the new database query path, where the empty
  collapse-type list you get with grouping off reads as "collapse everything"
  and only name filters are re-applied after the substitution, never the type
  filter. So on 12 a Movie-typed listing can answer with BoxSet rows on a
  default-configured server. Send the parameter on every library-scoped query;
  never rely on the server's grouping setting being off (#3550).

---

## Contracts migration direction (@maintainerr/contracts)

When extracting transport shapes (Zod schemas, request/response DTOs) into
`@maintainerr/contracts`, **design fresh contract-owned DTOs** that describe the
actual API payload. Do **not** promote server-side interfaces verbatim - contracts
must stay transport-only.

- Server interfaces (e.g. `ICollection` in
  `modules/collections/interfaces/collection.interface.ts`) carry server-only
  concerns (entity refs, `media?: CollectionMedia[]`). Hoisting those into
  contracts would force contracts to depend on server concerns - wrong direction.
- Audit referenced types before moving a schema. If they pull in entity classes or
  ORM-shaped fields, don't promote as-is; define a plain DTO/Zod schema in
  contracts capturing only the payload, then adapt the server type to map into or
  extend it.
- Types already transport-oriented (e.g. `CollectionMediaChange` in
  `modules/collections/interfaces/collection-media.interface.ts`) are clean
  promotion candidates. This is a multi-PR effort - untangle ownership first, then
  migrate schemas.
- **Build contracts before trusting downstream errors.** When shared types change
  in `packages/contracts`, run the contracts build first. Server/UI diagnostics
  can disagree while one side still resolves generated `dist` types and the
  other resolves source files.

---

## Build, test & migrations

### Writing tests

A test records behaviour we approved: what the app deletes or keeps, what a
rule matches, what it writes to a media server, an \*arr or the database, what
the API returns and what a user can do. If that behaviour changes, a test has to
fail, so the change is noticed and approved again by updating the test on
purpose. Tests check outcomes at the boundary, the way an end-to-end check
would, not how the code gets there.

Keep it strict: add a test only when changing the behaviour it pins would break
something in the app, and no other test already catches that change. The suite
once passed 3,600 tests and a server run needed over 4 GB; about 2,500 is the
size to hold.

**What earns a test**

- A data-safety guard (deletions, collection membership, manual-member
  adoption, \*arr file deletes, fail-closed reads), a rule-value mapping, a
  security contract, or a fixed bug (name the issue in a comment).
- One test per behaviour. Another input on the same branch is an `it.each` row,
  and only when it can fail differently. A negated action is one test over the
  positive table (see the `NOT_*` test in
  `rule.comparator.service.doRuleAction.spec.ts`).
- Not worth a test: constants and static labels, log text and log levels, class
  names and layout, argument or prop pass-through, which repository instance was
  called, call counts that only measure performance, a library's own behaviour
  (Zod schema shape, `Map`/`Set` semantics), and anything a required CI check
  already runs (`validate-catalogs` over the translation catalogs).
- Do not export a helper only to test it; test it through the unit that uses it.

**Keep it honest**

- A guard test must fail without its guard. Delete the guard once and watch the
  test go red before trusting it. A "not called" assertion on a method the code
  no longer uses passes forever.
- Assert a rejection with `await expect(...).rejects`, never only inside `.catch`.
- Tests must pass in any order (`jest --randomize`, `vitest run --sequence.shuffle`).
  `jest.clearAllMocks()` keeps a `mockReturnValue`, so reset module-level mock
  functions in `beforeEach` or one test's setup answers the next.

**Keep it cheap**

- No real network. The shared \*arr test clients in
  `apps/server/test/utils/servarr-mock.ts` reject at the transport; stub what
  the test needs.
- No real time. Use fake timers for retries, backoff and debounce. Start the
  call, advance the timers, then assert:
  `const failure = call().catch((error) => error)`, then
  `await jest.runAllTimersAsync()`, then `expect(await failure)...`. A deferred
  `expect(call()).rejects` gets an `await` added by the server's
  `eslint --fix` (`jest/valid-expect`), which then waits on timers nothing
  advances.
- No writes outside a temp folder: `mkdtempSync` under `os.tmpdir()`, removed in
  `afterAll`, and mock `app/config/dataDir` when the code writes there. Do not
  read host files such as `/etc/hosts`.
- Use the smallest fixture that crosses the boundary: mock a ceiling such as
  `MAX_RECORDS` down instead of building 500,000 rows.

**One command everywhere**

- `yarn test` from the root runs the server and UI suites at the same time,
  and each runner uses half the cores, at most 4 workers. Do not add shards,
  `--runInBand` chains or machine-specific flags.
- Server: `apps/server/jest.config.ts` restarts a worker whose heap passes
  256 MB after a spec file, and `apps/server/test/jest.setup.ts` closes the
  module-level `cacheManager` caches, whose node-cache timers otherwise keep
  every spec file's module graph in memory. Keep both.
- `jest.config.ts` is excluded in `tsconfig.build.json` because `rootDir` is
  `src`. Any new `.ts` file at the app root needs the same exclusion, or
  `nest build` and the dev watcher fail.
- UI: `findBy`/`waitFor` get 5 s and each test 20 s
  (`apps/ui/src/test-utils/react-cleanup.ts`, `apps/ui/vite.config.ts`), because
  heavy renders under parallel load pass the defaults. Fix a slow test rather
  than raising its budget.
- The UI reports unused imports through `tsc` (`yarn check-types`), not ESLint.
  Run it after removing tests.

### Jest transform & circular imports

Server tests run through **`@swc/jest`** (not ts-jest). The codebase has
bidirectional TypeORM entity relations, kept SWC-safe via TypeORM `Relation<>`
wrappers on relation props; no `forwardRef` injection is left. **If you add a
cross-module import that closes a cycle, make it type-only or wrap it the same
way**, or SWC's strict CommonJS live bindings
will turn it into a runtime TDZ `ReferenceError: Cannot access 'X' before
initialization`.

**Every `@nestjs/*` package is pure ESM from v12 on** (`"type": "module"`, no
CJS entry). Node 26 loads them from the CommonJS build through `require(esm)`,
so the app, `nest build` and the e2e harness are unaffected - but Jest's own
CommonJS runtime cannot, and skipping the transform gives
`SyntaxError: Cannot use import statement outside a module` on the first
`@nestjs/common` import. That is why `@nestjs` is listed in the server's
`transformIgnorePatterns` negative lookahead: it has to be transpiled, not
ignored. Any future Nest package added there needs the same treatment.

Yarn uses the **node-modules linker** (`.yarnrc.yml` → `nodeLinker: node-modules`,
not PnP), so `node_modules/.bin/jest` and `node_modules/jest/bin/jest.js` exist and
standard Jest-under-Node entrypoints work without a PnP shim.

### TypeORM repository conventions

The server is on **TypeORM 1.x** (`better-sqlite3`). Two conventions to follow
when writing repository code:

- **`relations` and `select` use the object form** -
  `relations: { ruleGroup: true }`, not the array form. `find`/`findOne` only
  accept objects.
- **Never put a bare `null`/`undefined` in a `where`.** TypeORM 1.x throws on
  them (the default `invalidWhereValuesBehavior` is `throw`, and we keep that
  default rather than masking it). To match SQL `NULL`, use `IsNull()` -
  e.g. `where: { ruleGroupId: IsNull() }`, `where: { sizeBytes: Not(IsNull()) }`.
  For an optional value that may be absent, omit the key (conditional spread:
  `...(x !== undefined ? { x } : {})`) or guard before querying - don't pass it
  through. `where: {}` (no keys) is fine for the settings-singleton lookups.
  Note: a bare `null` does **not** mean "ignore the filter" - older code that
  relied on that was a latent bug (it matched everything); use `IsNull()`.

### Writing DATA migrations (backfills, no schema change)

- `migration:generate` **cannot** produce them - it diffs entity metadata vs DB
  and reports "No changes in database schema were found." Scaffold with
  `migration:create src/database/migrations/<Name>`.
- Write `up()` using TypeORM's **QueryBuilder**
  (`queryRunner.manager.createQueryBuilder()…`), **not** raw
  `queryRunner.query('SELECT/UPDATE…')` - the implementation rules forbid manually
  crafted SQL.
- Migration **spec files must NOT live under `src/database/migrations/`** - the
  datasource glob (`src/database/migrations/**/*.ts`) makes the `migration:run`
  CLI compile them with ts-node and fail on jest globals. Put them in a sibling
  dir like `src/database/migration-tests/` (jest rootDir=src still finds them).
- Test data migrations with **in-memory SQLite**: `new DataSource({
type:'better-sqlite3', database:':memory:', entities:[], synchronize:false })`,
  create the table, run `migration.up(queryRunner)`, assert. QueryBuilder-on-table-
  name needs no entity registration.
- `apps/server/.gitignore` ignores `/dist-test` (output of `test:e2e` tsc) - don't
  `git add -A` blindly after `test:e2e`.

### TypeORM migration CLI workaround

`yarn workspace @maintainerr/server migration:run` / `migration:generate` (the
`typeorm-ts-node-commonjs` CLI) does **not** run out-of-the-box: ts-node errors
with `TS5011` (`apps/server/tsconfig.json` sets `declaration:true`/`outDir` but no
explicit `rootDir`) and "Cannot find name 'process'" (no node types for ts-node).
Workaround:

```jsonc
// apps/server/tsconfig.migrate.json (throwaway; safe to delete, gitignore-able)
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "declaration": false,
    "declarationMap": false,
    "composite": false,
    "incremental": false,
    "sourceMap": false,
    "rootDir": "./",
    "types": ["node"],
  },
}
```

Then: `cd apps/server && TS_NODE_PROJECT=./tsconfig.migrate.json yarn migration:run`
(or `migration:generate <path>`).

**Verifying a migration:** the app uses `synchronize:false` + `migrationsRun:true`
(`typeOrmConfig.ts`), so `migration:run` ≡ `yarn dev` for schema. Definitive sync
check: the CLI always opens `data/maintainerr.sqlite` (`datasource-config.ts`), so
stop `yarn dev`, copy that database to a new `mktemp` file under `data/backups/`
(no later copy can reuse the name), remove it only once the copy succeeded, run
`migration:run` on the empty one the CLI creates, then `migration:generate` must
report **"No changes in database schema were found."**; then copy the backup back.
Never remove it without that copy.

---

## Local dev: seeded DB + mock media servers

These mocks supplement real-stack validation with deterministic data, or serve
as a reported fallback when a real service is unavailable. Full workflow is in
[AGENTS.md](../../AGENTS.md); the scripts live in `tools/dev/`:

- `tools/dev/fake-jellyfin.mjs` - stateless mock Jellyfin (`:8096`). Answers the
  real `@jellyfin/sdk` paths the adapter calls: `GET /System/Info/Public`,
  `GET /Users` (must include a `Policy.IsAdministrator` user), `GET
/Library/MediaFolders` (library ids must be `jellyfin-movies`/`jellyfin-shows`
  to match the seed), and `GET /Items?…&ids=<id>` (the LIST form - getMetadata
  hydration uses this, not `/Items/{id}`). Item images 302-redirect to picsum.
- `tools/dev/fake-plex.mjs` - stateless mock Plex (`:32400`); covers the Plex-only
  getter paths.
- `tools/dev/fake-radarr.mjs` - mock Radarr v3 (`:7878`). The media-server mocks
  don't cover \*arr, so the collection-handler → RadarrActionHandler flow
  (DELETE / UNMONITOR / add-import-list-exclusion) needs this. Resolves any
  `tmdbId` to a movie (movie id == tmdbId), and faithfully replicates Radarr's
  exclusion semantics: both `POST /exclusions` and `POST /exclusions/bulk` answer
  HTTP 400 on a duplicate, which Maintainerr treats as already excluded (#3084).
  The seed's "Stale Movies" collection is UNMONITOR + listExclusions with
  `tmdbId`s set, so `POST /api/collections/handle` exercises this path
  end-to-end.
- `tools/dev/fake-emby.mjs` (`:8097`), `fake-sonarr.mjs`, `fake-seerr.mjs` and
  `fake-sportarr.mjs` - mock Emby, Sonarr v3, Seerr v1 and Sportarr's native
  API for their getter paths.
- `tools/dev/seed-db.mjs` - the only DB-touching script. Resets and seeds
  collections / rule groups (with rules covering ~all properties) / settings /
  notifications / exclusions / overlays. Set `MAINTAINERR_DB` to an isolated
  application database; the default is the shared `data/maintainerr.sqlite`.
  Target a server with `MEDIA_SERVER=plex|jellyfin|emby` (default jellyfin). Stop the
  application using that database before seeding, then restart it.

**Key limitation:** a DB-only seed does **not** populate the collection-detail
media grid or Overview - `CollectionsService.hydrateCollectionMediaWithMetadata`
hydrates each row against the **live** media server and drops any id it can't
resolve. You need the matching mock running for grids to render and for rule
evaluation to run end-to-end via `POST /api/rules/test {rulegroupId, mediaId}`.

After a `yarn install`, **restart `yarn dev`** - its watcher keeps the old module
resolution. Watchlist / plex.tv user enrichment can't be mocked locally
(they hit plex.tv) and degrade gracefully.

---

## Tooling: MCP servers

The workspace configures MCP servers (kept in sync across `.codex/config.toml`,
`.mcp.json`, and `.vscode/mcp.json`):

- **github** (HTTP, read-only): use for GitHub queries (issues, PRs, repo
  metadata) instead of shelling out to `gh` when an MCP tool is available.
- **playwright** (stdio, `--headless --isolated`): often fails to connect, so
  drive browser checks through the global `playwright` library instead (see
  AGENTS.md). Save screenshots under `.playwright-mcp/`.
