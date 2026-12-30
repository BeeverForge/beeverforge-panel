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

USER root

# THE BASE'S PACKAGES, BROUGHT UP TO DATE (PANEL-22). The base's tag was last built on 19 October 2026:
# it holds nginx 1.30.6, below the fixes of 1.30.7, and Alpine packages that have had fixes since. So
# every build takes the newest of both, and the scan (scripts/image-scan.bash) refuses an image that
# still has a HIGH or CRITICAL vulnerability with a fix.
#
# Alpine's packages from Alpine's repositories, nginx left out: those carry an nginx of their own,
# built with another prefix (/var/lib/nginx), and a later revision of it would replace nginx.org's.
# Then nginx from nginx.org's repository for this Alpine release ALONE (no other repository is read),
# within the base's line (1.30 for 1.30.6), signed with the key the base keeps in /etc/apk/keys.
# `apk add` only warns when it cannot read a repository's index, and goes on with what is installed;
# `apk update` fails then, so the build stops when nginx.org cannot be read, and the add installs
# from the index it fetched, where a package it cannot download is an error.
#
# The build stops unless the nginx it ends with is nginx.org's, and at or above 1.30.7, the first of
# the line with the fixes of CVE-2026-113425, -118899, -121810, -123007, -123633 and -123634. apk's
# world then names that version exactly, as the base's named its own, so an `apk upgrade` in an image
# built from this one cannot exchange it for Alpine's either.
#
# apk keeps a file the base changed (nginx.conf: no `user`, the pid and temporary files in /tmp) and
# writes the package's own beside it as `.apk-new`, which goes. It replaces the files the base did not
# change, as root: they are given back to nginx's user and group root, group-writable, as the base
# gives them. The base image's own site goes too: were the panel's configuration not written, nothing
# answers in its place.
RUN set -eu; \
    apk upgrade --no-cache --ignore nginx; \
    nginx_org="https://nginx.org/packages/alpine/v$(cut -d. -f1,2 /etc/alpine-release)/main"; \
    apk update --repositories-file /dev/null --repository "$nginx_org"; \
    apk add --upgrade --repositories-file /dev/null --repository "$nginx_org" "nginx~${NGINX_VERSION%.*}"; \
    rm -rf /var/cache/apk/*; \
    if ! nginx -V 2>&1 | grep -q -e ' --prefix=/etc/nginx '; then \
        nginx -V; echo "the nginx installed is not nginx.org's build: see docker/Dockerfile" >&2; exit 1; \
    fi; \
    nginx="$(awk '/^P:nginx$/ { found = 1 } found && /^V:/ { print substr($0, 3); exit }' /lib/apk/db/installed)"; \
    case "$(apk version -t "$nginx" 1.30.7)" in \
        ">" | "=") ;; \
        *) echo "nginx $nginx is older than 1.30.7, which has the fixes: see docker/Dockerfile" >&2; exit 1 ;; \
    esac; \
    apk add --no-cache --repositories-file /dev/null "nginx=$nginx"; \
    find /etc -name '*.apk-new' -print -delete; \
    chown -R 101:0 /etc/nginx; \
    chmod -R g+w /etc/nginx; \
    rm /etc/nginx/conf.d/default.conf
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
