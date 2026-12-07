# Plain -alpine, not -alpine3.x: Dependabot only offers tags with the same
# suffix, and a versioned one stops once the Node images drop that Alpine.
FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS base
LABEL Description="Contains the Maintainerr Docker image"

FROM base AS builder

WORKDIR /app

# Build dependencies for node-canvas. It only draws text and shapes (sharp
# decodes the posters), so it is built without its jpeg, gif and svg loaders.
RUN apk add --no-cache \
    build-base \
    python3 \
    pkgconfig \
    cairo-dev \
    pango-dev \
    pixman-dev

RUN npm install -g corepack@latest && corepack enable

# Copy only files needed to resolve/install dependencies first (better Docker layer caching)
COPY package.json yarn.lock .yarnrc.yml turbo.json ./
RUN corepack install
COPY .yarn/releases ./.yarn/releases
COPY apps/server/package.json ./apps/server/package.json
COPY apps/ui/package.json ./apps/ui/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json

RUN yarn install --network-timeout 99999999

# Copy the rest of the repository after deps are installed
COPY . .

RUN <<EOF cat >> ./apps/ui/.env
VITE_BASE_PATH=/__PATH_PREFIX__
EOF

RUN yarn turbo build

# Only install production dependencies to reduce image size
RUN yarn workspaces focus --all --production

# When all packages are hoisted, there is no node_modules folder. Ensure these folders always have a node_modules folder to COPY later on.
RUN mkdir -p ./packages/contracts/node_modules
RUN mkdir -p ./apps/server/node_modules

FROM base AS runner

WORKDIR /opt/app

# Application code is only ever read at runtime, so 755 is enough for any uid
# the container is started with (see the `user` directive) to load it, while
# keeping it unwritable.

# copy root node_modules
COPY --from=builder --chmod=755 --chown=node:node /app/node_modules ./node_modules

# Copy standalone server
COPY --from=builder --chmod=755 --chown=node:node /app/apps/server/dist ./apps/server/dist
COPY --from=builder --chmod=755 --chown=node:node /app/apps/server/package.json ./apps/server/package.json
COPY --from=builder --chmod=755 --chown=node:node /app/apps/server/node_modules ./apps/server/node_modules

# copy UI output to API to be served statically. Read-only like the rest:
# start.sh stages a copy under the data directory and resolves the BASE_PATH
# placeholder there, so nothing rewrites this tree.
COPY --from=builder --chmod=755 --chown=node:node /app/apps/ui/dist ./apps/server/dist/ui

# Copy bundled fonts for overlay rendering
COPY --from=builder --chmod=755 --chown=node:node /app/apps/server/assets ./apps/server/dist/assets

# Copy packages/contracts
COPY --from=builder --chmod=755 --chown=node:node /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=builder --chmod=755 --chown=node:node /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=builder --chmod=755 --chown=node:node /app/packages/contracts/node_modules ./packages/contracts/node_modules

# 755 keeps these executable by whichever uid the docker user directive selects.
COPY --chmod=755 --chown=node:node docker/start.sh /opt/app/start.sh
COPY --chmod=755 --chown=node:node docker/healthcheck.sh /opt/app/healthcheck.sh

# Create required directories. World-writable on purpose: the image cannot know
# which uid the container will run as, and this is the one tree that uid has to
# write. It only applies to a fresh named volume - a bind mount keeps the host's
# own ownership and modes.
RUN mkdir -m 777 /opt/data && \
    mkdir -m 777 /opt/data/logs && \
    chown -R node:node /opt/data

# Runtime libraries for node-canvas, and curl for the health check. The base
# image only picks up Alpine's security fixes when it is next rebuilt, so the
# packages it ships are upgraded here. npm is never run here, so it and the
# packages it bundles are removed.
RUN apk --no-cache upgrade && \
    apk --update --no-cache add \
    curl \
    cairo \
    pango \
    pixman && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}

ARG DEBUG=false
ENV DEBUG=${DEBUG}

ARG UI_PORT=6246
ENV UI_PORT=${UI_PORT}

ARG UI_HOSTNAME=0.0.0.0
ENV UI_HOSTNAME=${UI_HOSTNAME}

# Hash of the last GIT commit
ARG GIT_SHA
ENV GIT_SHA=$GIT_SHA

ENV DATA_DIR=/opt/data

# Release channel: latest, main, development, or a dev image's branch
ARG VERSION_TAG=develop
ENV VERSION_TAG=$VERSION_TAG

# Some platforms copy an image's ENV into the container's own settings, where
# it overrides every later image's ENV, so start.sh exports this copy instead.
RUN printf '%s\n%s\n' "$VERSION_TAG" "$GIT_SHA" > /opt/app/build-info

ARG BASE_PATH
ENV BASE_PATH=${BASE_PATH}

# Temporary workaround for https://github.com/libuv/libuv/pull/4141
ENV UV_USE_IO_URING=0

USER node

EXPOSE 6246

# Readiness probe: 200 while the DB answers, 503 otherwise. start-period covers
# the first boot (UI base-path rewrite + Nest bootstrap + migrations).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
	CMD ["/opt/app/healthcheck.sh"]

VOLUME [ "/opt/data" ]
ENTRYPOINT ["/opt/app/start.sh"]
