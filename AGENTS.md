# Maintainerr - Custom Copilot Instructions

## Important: Workspace Commands

**When running yarn commands (build, test, etc.), always execute from the workspace root:**

```bash
cd /workspace  <--- ensure you are in the root workspace (inside the devbox container)
yarn build | tail -20
yarn test | tail -20
```

**Do NOT run from subdirectories** unless specifically needed for package-specific commands.

---

## Project Overview

Maintainerr is a media management application that helps users automatically manage their media libraries by creating rules to handle unused or unwatched content. It integrates with Plex, Jellyfin, Emby, \*arr applications (Radarr/Sonarr/Sportarr), Seerr, Ombi, Tautulli, Tracearr, Streamystats (Jellyfin only), and the qBittorrent and Transmission download clients to provide comprehensive media lifecycle management.

For the broader system architecture map, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Documentation map

**Standing rules - read before writing any code (they apply to all work):**

- [implementation.instructions.md](.github/instructions/implementation.instructions.md) - implementation rules, PR workflow, validation requirements, and API-doc references.
- [project-notes.instructions.md](.github/instructions/project-notes.instructions.md) - non-obvious project knowledge, conventions, and gotchas (rule engine, Tailwind v4, migrations, naming) that isn't derivable from the code or git history.

**Task-specific - read only when the task calls for it (don't load them every session):**

- [i18n.instructions.md](.github/instructions/i18n.instructions.md) - when adding or changing any user-facing text in the UI or a notification: which macro to use, what must never be translated, and the ICU quoting trap.
- [release-review.instructions.md](.github/instructions/release-review.instructions.md) - when auditing a release candidate before tagging.
- [ARCHITECTURE.md](ARCHITECTURE.md) - before changing cross-module boundaries.

When you add a doc, list it under the matching heading here. For how each agent
(Claude, Copilot, Cursor, Codex) loads these docs, see [README_AGENTS.md](README_AGENTS.md).

## Repository Structure

This is a **TypeScript monorepo** managed with **Turborepo** and **Yarn workspaces**:

```
├── apps/
│   ├── server/      # Nest.js backend API
│   └── ui/          # Vite + React Router frontend application
├── packages/
│   └── contracts/   # Shared TypeScript types, DTOs, and interfaces
├── package.json     # Root package with Turborepo scripts
└── turbo.json       # Turborepo configuration
```

## Technology Stack

### Backend (`apps/server/`)

- **Framework**: Nest.js v11+ with TypeScript
- **Database**: TypeORM 1.x with SQLite (`better-sqlite3` driver)
- **Testing**: Jest with @suites for dependency mocking and unit testing
- **API Documentation**: Swagger/OpenAPI
- **Validation**: Zod v4+ schemas with nestjs-zod
- **Architecture**: Event-driven with schedulers and graceful shutdown support. See [ARCHITECTURE.md](ARCHITECTURE.md) for the system-level overview.

### Frontend (`apps/ui/`)

- **Build System**: Vite 8+ for fast development and production builds
- **Framework**: React 19+ with React Router 7+ for client-side routing
- **Styling**: TailwindCSS with Headless UI components
- **State Management**: TanStack Query (React Query)
- **Forms**: React Hook Form with Zod validation
- **UI Components**: Custom components with Heroicons
- **Page Metadata**: React 19 Document Metadata support
- **Environment Variables**: Vite environment variables (import.meta.env.VITE\_\*)

### Shared (`packages/contracts/`)

- **Purpose**: Shared TypeScript types, DTOs, validation schemas
- **Technologies**: Zod schemas, class-validator decorators, Nest.js decorators

## Development Environment

The development environment runs inside **`devbox-app`** (hostname `devbox-app`, called
`devbox` below) - a rootless **podman** container managed by systemd quadlets in
`~/infra/podman/quadlet/` on the host. This IS the devcontainer for this project. There is
no docker on the host: no binary, no daemon, no socket.

- `devbox` mounts the repo at `/workspace` and has Node 26 + Yarn 4 pre-installed (the
  exact Yarn version is the `packageManager` pin in the root `package.json`, via corepack).
  Work directly inside the container at `/workspace` - open your editor/agent here,
  run all `yarn` commands here. Node is only installed in the container, not the host.
  Build, run and test from `/workspace` only: `yarn dev` serves it and reloads on change.
- Git works normally from `/workspace`: `git commit` and `git push` directly. The
  SSH key for GitHub is mounted into the container, so no host-side push relay is
  needed.
- Agent state (Claude, Copilot, VS Code server/extensions, SSH, Git config) is mounted
  into `/root` from the host, so it persists across container restarts and recreates.
  Leave those mounts as configured.
- `~/infra/podman/quadlet/devbox-app.container` (which defines `devbox`) is live server
  config on the host, outside this git repo. Treat it as operational state, not project
  code.
- **`/tmp` inside the box does not survive.** The quadlet runs `podman run --rm --replace`,
  so every restart recreates the container and wipes its writable layer. Anything you want
  to keep goes under `/workspace` (a bind mount) - never `/tmp`.
- `yarn dev` starts with the container as its own process, not from the image
  entrypoint: UI on port 3000, API on port 6246, logs at `/tmp/yarn-dev.log`. Check
  `curl localhost:6246/api/health/live` before starting another instance; a duplicate
  dies with `EADDRINUSE`.

**Dev media servers** (Plex, Jellyfin, Emby) run as separate rootless podman containers,
each its own quadlet in `~/infra/podman/quadlet/`, reachable from inside `devbox` by
hostname:

- Plex → `http://dev-plex:32400`
- Jellyfin → `http://dev-jellyfin:8096`
- Emby → `http://dev-emby:8096`

Credentials are mounted read-only into the box at `/host/dev-media-creds.env` (host path
`~/dev-media-creds.env`, not committed); some values are quoted, so strip quotes when parsing
it. Media lives on `/mnt/dev-media`.

### Security model - you are L3, the confined devbox

Three trust levels, privilege descending: **`root`@host** (everything) › **`maintainerr`**
(the podman account on the host - runs the dev media stack and every devbox, holds the
stack's secrets, controls this box) › **`devbox`** (you: dev/test only). You can reach the
media/service stack by hostname (`dev-plex`, `dev-radarr`, …) to test and seed against it,
but you **cannot break out** to the host - that boundary is enforced from above you:

- **Host egress firewall** - outbound is default-deny to an allowlist (GitHub, npm, Anthropic,
  Plex/TMDB and a few package mirrors) plus the local podman networks; a blocked host times
  out rather than refusing. The rules are installed into this box's network namespace by
  host units (`devbox-egress@<slug>`, `devbox-dnsmasq@<slug>`) before the container starts
  and re-applied every minute, so they cannot be altered from in here. DNS is equally
  confined: the only resolver you can reach is the allowlisting one.
- **`DropCapability=ALL` + `NoNewPrivileges` + rootless** - this container holds _zero_
  capabilities, bounding set included, so they cannot be regained. Even container-root is
  an unprivileged subuid, never the host user. `apt` fails on `setgroups`, not on network.
- **Sibling devboxes are unreachable** - every devbox has its own `isolate=strict` bridge and
  only `devbox-app` is also on the `dev-media` network. The other boxes' hostnames do not
  resolve from here, by design.

Read-only stack status (state, restarts, health, logs) is the text snapshot the host refreshes
about once a minute at `/host/containers/`. The quadlets are also visible read-only at
`/host/quadlet/`; do not read them - they are live host config, not project code. Get port
and mount facts from `/host/containers/` or from each service's own API instead.

**The podman socket - lab control, deliberately granted.** `/run/podman/podman.sock` is the
host account's rootless podman socket, `DOCKER_HOST`/`CONTAINER_HOST` point at it, and
`podman` (a `podman-remote` client) is installed. It is there so this box can operate the
lab: start, stop, restart, `exec` into and read logs of the `dev-*` services, and stand up
an extra lab container when a test needs one. The same handle would let you cross the L3
boundary, so here the boundary is a rule you keep, not a wall:

- Never bind-mount host paths, never `--network host`, never `--privileged` or `--cap-add`,
  never mount the socket into a container you create.
- Never touch anything named `devbox-*` (the other boxes and their `-net` netns anchors),
  and never stop or replace `devbox-app` or `devbox-app-net` yourself.
- Anything you create is ad-hoc: name it `lab-*`, attach it to `dev-media`, give it a memory
  cap, and remove it when done. It is not a quadlet, it will not survive a reboot and it is
  not in the host's audit lists. A service that should stay in the lab has to be added by
  the operator as a quadlet on the host; ask.
- For fault injection or request counting, prefer a small in-process Node reverse proxy in
  this box (listen on a spare port, forward to the service, inject the fault) over a new
  container; it needs no socket at all.

Don't fight the remaining limits (e.g. reaching a non-allowlisted host) - they're intentional,
not bugs. Operator-side detail lives in `~/infra/README.md`.

## Development Workflow

### Key Commands

```bash
# Install dependencies
yarn install

# Development (all packages)
yarn dev

# Build entire project
yarn build

# Lint all packages
yarn lint

# Format code
yarn format

# Run tests
yarn test

# Type checking
yarn check-types
```

> **`yarn test` / `yarn lint` fails with `command not found: <tool>` (exit 127)?**
> Almost always a stale `node_modules` out of sync with `yarn.lock` - yarn can't
> resolve the binary (commonly `vitest`, which is the one test binary not hoisted
> to the root `node_modules/.bin`). Run `yarn install` to resync, then retry. It
> is **not** a PATH or workspace-config problem, so don't reach for explicit
> `./node_modules/.bin/...` paths - fix the install instead.

### CI Workflow Commands

GitHub quality workflows include a separate YAML lint job:

```bash
yamllint -s .
```

The formatting, lint, type-check, test and translation-catalog workflows use Node.js
26, then run:

```bash
corepack install
corepack enable
yarn --immutable
yarn format:check
yarn lint
yarn check-node-version
yarn check-types
yarn turbo build --filter="./packages/*"
yarn turbo test
yarn workspace @maintainerr/server test:e2e
yarn workspace @maintainerr/ui i18n:check
yarn workspace @maintainerr/server i18n:check
```

The development Docker workflow builds the multi-stage `Dockerfile` for
`linux/amd64` and `linux/arm64`. The `Image vulnerabilities` workflow scans
the published `development` and `latest` images with Docker Scout every day.

The built Docker image includes `/opt/app/healthcheck.sh` as its
`HEALTHCHECK`. It probes `/api/health/ready` on `UI_PORT` and preserves
`BASE_PATH`; use `/api/health/live` for process-only liveness checks and
`/api/health/ready` for database readiness checks.

### Workspace MCP Servers

Project MCP server config lives in `.codex/config.toml` for Codex, `.mcp.json`
for Claude Code, and `.vscode/mcp.json` for VS Code. Keep all three files in
sync when adding or changing servers. The configured GitHub MCP server is
read-only.

For browser checks, always drive the globally installed `playwright` library in
devbox, not the Playwright MCP server (it often fails to connect). Require it
from `npm root -g` (`/usr/local/lib/node_modules/playwright`) and launch
Chromium with `executablePath: '/usr/bin/chromium'` and
`args: ['--no-sandbox']`. Write screenshots under `.playwright-mcp/`.

### Package-Specific Commands

```bash
# Server development
yarn workspace @maintainerr/server dev

# UI development
yarn workspace @maintainerr/ui dev

# Contracts build (required by server/ui)
yarn workspace @maintainerr/contracts build
```

## Coding Standards

### Code Style

- **ESLint**: Strict TypeScript rules across all packages
- **Prettier**: Consistent formatting (run `yarn format`)
- **Commits**: Follow [Conventional Commits](https://conventionalcommits.org/) specification. Commit types map to releases via semantic-release:
  - `feat:` → minor release
  - `fix:`, `perf:` → patch release
  - `refactor:`, `chore:`, `docs:`, `style:`, `test:` → no release
  - `BREAKING CHANGE` footer or `!` (e.g. `feat!:`) → major release
- **Import Organization**: Prefer absolute imports, group by type (external, internal, relative)
- **String Handling**: Avoid regex for simple prefix/suffix/substring checks or single-character trimming. Prefer string primitives such as `endsWith`, `startsWith`, `slice`, `substring`, or direct character inspection to reduce unnecessary regex risk; see [OWASP ReDoS guidance](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS). Example: `fix: avoid regex backtracking in disk path normalization (#2526)`.
- **Punctuation**: Never use em or en dashes in any committed artifact (code, comments, log/UI strings, tests, commit messages, docs). Always type a plain ASCII hyphen `-` (U+002D), never `—` (U+2014) or `–` (U+2013). See the convention in [project-notes.instructions.md](.github/instructions/project-notes.instructions.md).

### TypeScript Guidelines

- Use strict type checking
- Prefer `interface` for object shapes, `type` for unions/computed types
- Use Zod schemas for runtime validation (especially in contracts package)
- Leverage Nest.js decorators for API documentation and validation

### Architecture Patterns

#### Backend Patterns

- **Controllers**: Handle HTTP requests, delegate to services
- **Services**: Business logic, integrate with external APIs
- **DTOs**: Use Zod schemas from contracts package
- **Entities**: TypeORM entities for database models
- **Modules**: Feature-based module organization
- **Events**: Use Nest.js EventEmitter for decoupled communication

#### Collection links and manual membership

The same bug has been fixed **a dozen times** (e23361e1, #2440, #2663, #2766,
#3129, #3248, #3298, #3327, #3344, #3383, #3583, b5e4206a): an item is wrongly
set as **manual**. A manual member of an automatic collection is force-kept, so
the rule can never remove it, yet it still ages into that collection's
`deleteAfterDays` and is deleted from disk. Treat it as one bug class, not a
dozen incidents.

The class regenerates because the adoption decision _defaults to adopting_ and
subtracts known-innocent cases, and every subtraction is computed from
`collection_media` rows. Any bug whose symptom is a **missing** row is therefore
invisible to guards of that shape. Adding a sixth guard of the same kind is not a
fix.

Anything that clears, reassigns or skips `collection.mediaServerId` has to leave
all five guards standing:

1. Rule-removed stays removed (`collection_media_rule_removal` markers).
2. Items a sibling rule group holds are never adopted. Siblings are matched on
   _shared `mediaServerId`_, so dropping a link silently revokes this guard, and
   whatever that collection left on the media server is then adopted by the rule
   group still pointing at it.
3. The run that first links a collection must not import its existing children.
4. An unreadable child list is never read as "empty".
5. A mutation whose outcome is unknown is never recorded as refused. A media
   server that never answered may still have applied the write, so an add that
   went unanswered records a `direction: 'add'` marker instead of nothing. The
   read side has been hardened against this four times (#3211, #3248, #3344,
   #3413); the write side only once.

Reproduce with two same-titled rule groups matching DIFFERENT items. Identical
rules hide the bug, because both groups own everything and nothing looks foreign.
For the unanswered-write half, put a proxy in front of the media server that
forwards the mutation and then holds the response past the client timeout: the
server commits, the client gives up, and the two disagree.

#### Frontend Patterns

- **Routing**: React Router with `createBrowserRouter` for declarative routing
- **Routes**: Explicit route configuration in `/src/router.tsx` with nested route support
- **Lazy Loading**: Prefer route-level lazy loading for non-shell pages and lazy-load heavy optional UI dependencies such as Monaco-backed editors or markdown renderers behind shared loading boundaries
- **Components**: Reusable UI components in `/src/components`
- **Hooks**: Custom hooks for data fetching (TanStack Query) and navigation (useNavigate, useLocation)
- **Forms**: React Hook Form with Zod resolvers
- **API**: Axios client with TypeScript contracts
- **Page Metadata**: React 19 document metadata (`<title>` rendered inside components)
- **Code Splitting**: React.lazy with Suspense for dynamic imports

#### Shared Contracts

- **DTOs**: Request/response shapes with validation
- **Events**: Type-safe event definitions
- **Enums**: Shared constants and enumerations

## File Organization

### Server Structure

```
apps/server/src/
├── app/            # App module, health checks, config (data dir, TypeORM)
├── modules/        # Feature modules (collections, rules, settings, etc.)
├── database/       # TypeORM migrations and their specs
├── utils/          # Shared helpers
└── main.ts         # Application bootstrap
```

### UI Structure

```
apps/ui/src/
├── api/            # API client calls
├── components/     # Reusable UI components
├── contexts/       # React context providers
├── hooks/          # Custom React hooks
├── locales/        # Lingui translation catalogs
├── pages/          # Route page components
├── utils/          # Client-side utilities
├── test-utils/     # Vitest helpers (TanStack Query result builders, shared QueryClient)
├── router.tsx      # React Router configuration with route definitions
└── main.tsx        # Application entry point
```

Global styles (Tailwind v4, CSS-first) live in `apps/ui/styles/globals.css`.

When mocking TanStack Query hooks in specs, use the result builders in
[apps/ui/src/test-utils/queryResults.ts](apps/ui/src/test-utils/queryResults.ts)
(`buildQuerySuccessResult`, `buildQueryLoadingResult`, `buildQueryErrorResult`)
instead of casting partial objects with `as unknown as ReturnType<typeof useFoo>`.
See [apps/ui/src/test-utils/README.md](apps/ui/src/test-utils/README.md).

## Refactoring Guidelines

When modifying existing code, follow these specific refactoring priorities:

### Forms and UI Components

- **React Hook Forms Migration**: Forms that do not use React Hook Form should be refactored to use it, along with their Zod validation schemas and corresponding DTOs from the contracts package. See [PR #1871](https://github.com/Maintainerr/Maintainerr/pull/1871) as a reference example.
- **Form Components**: Use existing form components from `apps/ui/src/components/Forms/` (Input, Select, etc.) and create new ones in this directory if necessary, following the same patterns.
- **Component Naming**: New component file names should follow the exported type name(s) rather than using generic `index.tsx` files. Keep existing filenames during focused fixes unless a rename is required. For example, use `UserSettingsForm.tsx` instead of `index.tsx`.

### Server-Side Type Safety

- **Strict Typing Evolution**: Extra care should be taken in the **server** project. While strict type checking is not currently enabled (`strictNullChecks: false`, `noImplicitAny: false`), we are moving toward stricter standards.
- **Type Specifications**: When creating new code, specify explicit types including `undefined` when applicable, rather than relying on computed types.
- **Any Type Elimination**: Avoid introducing `any`; use proper types for changed logic, including external API requests and responses. Keep unrelated type cleanup out of focused fixes.
- **Gradual Migration**: Incrementally improve type safety without breaking existing functionality.
- **Logging**: In injectable server code, prefer `MaintainerrLogger` over raw Nest `Logger`. Set the context once in the constructor. For paired caught-error logs, keep `warn`/`log`/`error` messages plain and put the throwable on `logger.debug(error)`; only use `logger.error('message', error)` when the higher-level log should intentionally carry the throwable.

## External Integrations

The application integrates with several external services:

- **Plex**: Media server API for collections and metadata
- **Jellyfin/Emby**: Media server APIs through the shared media-server abstraction
- **Radarr/Sonarr**: Movie/TV show management APIs
- **Seerr**: Request management system
- **Tautulli**: Plex analytics and statistics
- **Streamystats**: Jellyfin item-level analytics surfaced on media details
- **Sportarr**: Sports league management API, plus its metadata API for league artwork
- **Tracearr**: Play history for watch rules on Plex, Jellyfin and Emby
- **qBittorrent/Transmission**: Download clients a collection action can remove items from

When working with these integrations:

- Retry through `applyHttpRetry` (`modules/api/lib/httpRetry.ts`), never a
  per-client retry interceptor: it already answers a 429 with the wait the
  server declared, capped, so hand-rolled rate-limit handling only drifts
- New service connection tests must use `connectionTestConfig` and, for API-key
  authentication, `assertApiKey` from `modules/api/lib/connectionTest.ts`. Reuse
  one config for the entire uncached test, including login and a protected API
  read, so the five-second deadline includes retries. Reject explicitly empty
  keys; only TMDB may use its built-in key. Report failures through the shared
  `formatConnectionFailureMessage` and `logConnectionTestError` helpers.
- Implement caching where appropriate (node-cache)
- Prefer one batched call per run over one per item: see the Seerr request
  prefetch (#3152), the batched collection writes, and the removal-notification
  batching (#3500)
- Use TypeScript interfaces for external API responses

## External API Documentation

Do not add API doc URLs here. Machine-readable OpenAPI specs live in `SPECS` in
[tools/api-spec-drift.mjs](tools/api-spec-drift.mjs), which fetches each one
weekly so the list stays verified. References that have no fetchable spec live in
[implementation.instructions.md](.github/instructions/implementation.instructions.md).

## Testing Guidelines

Follow the shared [PR workflow](.github/instructions/implementation.instructions.md#pr-workflow)
for real-stack coverage, behavioral tests, and final validation timing. Before
adding or changing a test, read [Writing tests](.github/instructions/project-notes.instructions.md#writing-tests):
what earns a test, how to keep guard tests honest, and why `yarn test` needs no
per-machine flags.

### Backend Testing

- **Unit Tests**: Jest with @suites for dependency mocking
- **File Pattern**: `*.spec.ts` files alongside source code
- **Coverage**: Focus on service logic and complex business rules
- **Test Database**: Use in-memory SQLite for integration tests

### Frontend Testing

- **Test Runner**: Vitest with React Testing Library
- Keep tests focused on critical user flows

### Local dev mocks & seeding (manual / Playwright testing)

Use the real Podman stack for affected integration flows. The `tools/dev/`
scripts provide deterministic supplemental coverage or a reported fallback when
real services are unavailable; they do not replace real-stack verification.
Playwright drives the UI, while these scripts provide backend data:

- `tools/dev/fake-jellyfin.mjs` - stateless mock Jellyfin (`:8096`).
- `tools/dev/fake-emby.mjs` - stateless mock Emby (`:8097`).
- `tools/dev/fake-plex.mjs` - stateless mock Plex (`:32400`); covers the Plex-only
  getter paths (smart collections, watch history, accounts, ratings,
  shows/seasons/episodes) that the Jellyfin mock can't.
- `tools/dev/fake-radarr.mjs` - mock Radarr v3 (`:7878`); covers the
  collection-handler → RadarrActionHandler flow (DELETE / UNMONITOR / "add import
  list exclusion") that the media-server mocks can't. Resolves any `tmdbId` to a
  movie, and replicates Radarr's exclusion semantics: both `POST /exclusions` and
  `POST /exclusions/bulk` answer 400 on a duplicate, which Maintainerr treats as
  already excluded (#3084).
- `tools/dev/fake-sonarr.mjs`, `fake-seerr.mjs`, `fake-sportarr.mjs` - mock Sonarr v3,
  Seerr v1 and Sportarr's native API for their getter paths.
- `tools/dev/seed-db.mjs` - the **only** DB-touching script. Seeds settings,
  collections, and rule groups **with rules** covering ~all rule properties, plus
  notifications, cron, logs, exclusions, and overlays. The "Stale Movies"
  collection is seeded as UNMONITOR + listExclusions with `tmdbId`s set, so it
  exercises the Radarr exclusion path against `fake-radarr.mjs`. Target a server
  with `MEDIA_SERVER=plex|jellyfin|emby` (default `jellyfin`).

Workflow: start the matching mock(s) and use an isolated application data directory.
Set `MAINTAINERR_DB` to that directory's database when running the seed; it resets
existing data. Stop the application using that database before seeding, then
restart it. Inspect a getter's live output with
`POST /api/rules/test {"mediaId","rulegroupId"}`, run a rule with
`POST /api/rules/:id/execute`, or run collection handling with
`POST /api/collections/handle`. Note: after a `yarn install`, **restart
`yarn dev`** - its watcher keeps the old module resolution. Watchlist
and plex.tv user enrichment can't be mocked locally (they hit plex.tv) and
degrade gracefully.

## Development Notes

### Environment Setup

- **Node.js**: 26+ (root `package.json` `engines` is the source of truth; Docker, the devcontainer and every workflow ship Node 26)
- **Package Manager**: Yarn 4, pinned by `packageManager` in the root `package.json` (managed via corepack)
- **Data Directory**: Requires `data/` folder with proper permissions for development

### Key Configuration Files

- `turbo.json`: Turborepo task configuration and caching
- `tsconfig.json`: TypeScript configuration per package
- `.yarnrc.yml`: Yarn package manager configuration
- Docker support available via `Dockerfile`

### Performance Considerations

- Use Turborepo caching for faster builds
- Leverage Vite's fast HMR and optimized production builds
- Implement proper database indexing in TypeORM entities
- Use React Query for efficient data fetching and caching
- Use React.lazy with Suspense for code splitting
- Optimize images and assets appropriately

## Contributing Guidelines

Before contributing:

1. Read `CONTRIBUTING.md` for detailed guidelines
2. Follow the branching strategy (meaningful branch names)
3. Follow the [PR workflow](.github/instructions/implementation.instructions.md#pr-workflow) for focused checks and final full-suite validation, including the PR branch update sequence.
4. Verify linting for the change; `yarn lint` checks the full workspace.
5. Format changed files; avoid unrelated formatting churn.
6. Use conventional commit messages

**Before suggesting or writing any code, you must read and follow `.github/instructions/implementation.instructions.md`.**
