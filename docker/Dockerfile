# The panel's image (the core's ADR-0059 D4): the built files, served by nginx in front of the core
# on the same origin, so the credential cookie and the sockets work as they do on the core's own
# page. Node is needed only to build them; the image that runs has none.
#
#   docker build -f docker/Dockerfile -t beeverforge-panel .

# ON THE BUILDER'S OWN PLATFORM: what this stage writes is the same for every platform the image is
# built for, so a build for several runs Node once, natively.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /panel

# The dependency policy (ADR-0059 D3): `npm ci` from the lockfile with every install script blocked
# by .npmrc, then only the reviewed ones. `npm run setup` is the one spelling of that.
COPY .npmrc package.json package-lock.json ./
COPY scripts/install-scripts.mjs scripts/
RUN npm run setup

COPY index.html vite.config.ts ./
COPY scripts/licences.ts scripts/notices.ts scripts/
COPY public public/
COPY src src/
# The typecheck is CI's step; this is the bundle. The manifest is the budget check's, not the browser's.
# The build writes the notices of every package it holds (scripts/notices.ts, #275): they go beside the
# panel's own LICENSE and NOTICE, not among the files it serves.
RUN npx vite build && rm -rf dist/.vite && mkdir doc && mv dist/THIRD-PARTY-NOTICES doc/

FROM nginxinc/nginx-unprivileged:1.30-alpine-slim
LABEL org.opencontainers.image.title="BeeverForge panel" \
      org.opencontainers.image.source="https://github.com/BeeverForge/beeverforge-panel" \
      org.opencontainers.image.licenses="Apache-2.0"

# The base image's own site goes: were the panel's configuration not written, nothing answers in
# its place.
USER root
RUN rm /etc/nginx/conf.d/default.conf
USER 101

COPY LICENSE NOTICE /usr/share/doc/beeverforge-panel/
COPY --from=build /panel/doc/ /usr/share/doc/beeverforge-panel/
COPY --from=build /panel/dist /usr/share/beeverforge-panel/
COPY docker/panel.conf.template /etc/nginx/templates/default.conf.template
COPY docker/nginx/ /etc/nginx/panel/
COPY --chmod=0755 docker/panel-settings.envsh /docker-entrypoint.d/18-panel-settings.envsh

# BEEVERFORGE_CORE_URL: where the core is. The default is the core's compose service, `core`, and
# its port. Not `panel`: the core had that name until BeeverForge/beeverforge-oss#1117 gave it to
# this image's own service, so an image on the core's network asking for it reaches itself.
# BEEVERFORGE_PREVIEW_DOMAIN: the core's own setting, with the default its compose file gives it;
# every request under it goes to the core whole. Empty turns that routing off.
ENV BEEVERFORGE_CORE_URL=http://core:8787 \
    BEEVERFORGE_PREVIEW_DOMAIN=preview.localhost \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER=^PANEL_

EXPOSE 8080
