# The image

How the panel reaches a deployment (the core's ADR-0059 D4): nginx serving the built files, in
front of the core on the same origin, so the credential cookie and both sockets work as they do on
the core itself. Node builds it; the image that runs has none.

```bash
npm run image            # docker build -f docker/Dockerfile -t beeverforge-panel .
docker run --network <the core's> -p 127.0.0.1:8787:8080 beeverforge-panel
```

| setting | what it is | default |
|---|---|---|
| `BEEVERFORGE_CORE_URL` | where the core is: `http://<host>[:<port>]`, a name the container's DNS answers with an IPv4 address (a compose service), or an address | `http://core:8787`, the core's compose service |
| `BEEVERFORGE_PREVIEW_DOMAIN` | the core's own setting, and it must be the same value: every request under it goes to the core whole. Empty turns that off | `preview.localhost` |

A setting it cannot read stops the container with a sentence naming it.

| request | answered by |
|---|---|
| any host under the preview domain, every path | the core, whose answer comes back as it was |
| `/`, `/board`, `/costs`, `/logs…`, `/product…`, `/p/{project}` and its `board`, `logs`, `costs`, `product`, `card`, `pr` and `preview` paths | the image: the page, never stored |
| `/assets/*` | the image, kept for a year |
| `/layer-order.css`, `/theme.js`, `/favicon.svg` | the image, asked about every time |
| everything else (the API, the streams, the sockets, the sign-in) | the core, with the path, the `Host` and the `X-Forwarded-Proto` as they arrived |

Nothing on the deployment's host may be framed. The page's policy is `default-src 'self'` and allows
no inline script or style, except the `<style>` elements two of the panel's libraries write, let in
by a nonce minted for each response. No request leaves the deployment. An image named in a card, a
pull request or an agent's message is never drawn: it is a link to follow, or text. TLS is the
deployment's to put in front, as it is for the core: the image passes on the `X-Forwarded-Proto` it
receives and sets none.

Dictation needs the panel to be opened over https (or on `localhost`), because a browser gives the microphone to
no other page. The image sends no `Permissions-Policy`: by default the microphone is for the panel's own pages
and for nothing they would frame, and a preview is a page of its own, on its own host. A proxy in front that sends
`microphone=()` or `on-device-speech-recognition=()` turns dictation off. The voice never leaves the person's
computer; a language the browser does not have yet it fetches itself, from its maker, once the person presses
Dictate.

The image's log leaves out every query string, because the core reads a credential from `?token=`
on any request. nginx quotes a request whole in an error line, so the image writes none below
`crit` (nginx logs a few request failures at `crit` itself, a full disk among them, and those can
still quote one). A request the core did not answer is in the access log instead, with the core's
address that was tried (`core=`, `-` when the name did not resolve) and what came back
(`core_status=`).

A new page route needs its address in `docker/panel.conf.template`; `npm run test:image` asks the
image for every route the router has.

The image carries the panel's `LICENSE` and `NOTICE` in `/usr/share/doc/beeverforge-panel/`, and
beside them `THIRD-PARTY-NOTICES`: every package whose code or files are in the build, the Archivo
font's among them, with the licence it states and the text of each licence and notice file it
ships. The build writes it from what it bundles (`scripts/notices.ts`), so a new dependency's notice
is there from its first build; `npm run test:image` holds it to the source maps of the bundle the
image serves.

## Where its packages come from

The image is built on `nginxinc/nginx-unprivileged:1.30-alpine-slim`: nginx.org's build of nginx on
Alpine Linux, run as user 101 on port 8080. That tag is built less often than its packages are fixed:
on 30 December 2026 it was last built on 19 October, with nginx 1.30.6. So every build of the image
brings its packages up to date ([`docker/Dockerfile`](../docker/Dockerfile)):

- **Alpine's packages** come from Alpine's repositories for the image's Alpine release, nginx left out.
- **nginx comes from nginx.org's repository** for that release, and from no other: the newest of the
  base's line (1.30), signed with nginx.org's key, which the base holds. Alpine's own repository has a
  package named `nginx` too, built with another prefix (`/var/lib/nginx`), and a later revision of it
  would otherwise replace nginx.org's. The build stops when nginx.org's repository cannot be read (apk
  alone would only warn, and keep the base's nginx), when the nginx it ends with is not nginx.org's, and
  when that nginx is older than 1.30.7, the first of the line with the fixes the base lacks. apk's world
  then names its version exactly, as the base's did.
- **The base's files stay the base's.** apk keeps a file the base changed (`nginx.conf`), and the
  package's own copy it writes beside it is removed. The files it replaces are given back to user 101
  and group root, writable by the group, as in the base. The image's user, entrypoint, command, port,
  settings and configuration do not change.

`NGINX_VERSION` in the image's environment is the base's, so it still says 1.30.6; `nginx -v` says
which nginx runs. A new line of nginx is a change of the base's tag, made in a pull request of its own.
`npm run test:image` holds the image to all of this.

Two builds of one commit can hold different packages when a repository moved between them. CI tests
and scans its own build; the release scans the build it publishes ([RELEASING.md](RELEASING.md)).
Here, Docker reuses the layer of an earlier build of the same Dockerfile, packages and all: to take the
packages the repositories hold now, build without its cache, from the newest base:

```bash
docker build --pull --no-cache -f docker/Dockerfile -t beeverforge-panel .
```

## The scan

`scripts/image-scan.bash` runs Trivy on an image of the panel and fails on any **HIGH or CRITICAL
vulnerability that has a fix** (`--scanners vuln --severity HIGH,CRITICAL --ignore-unfixed`). One that
nobody has fixed yet does not fail it: there is nothing to take. Trivy is pinned in the script by its
version and by the SHA-256 of its release's archive, which Trivy's own release attests; to move it,
change the three together, from archives checked with
`gh attestation verify <archive> --repo aquasecurity/trivy`. The archives pinned are Linux's, for x86_64
and aarch64, so the script runs there (and in WSL) and refuses anywhere else.

Trivy is given only what it needs of the environment: where its database is kept, which Docker holds
the image, and how the machine reaches the network (`KEEP` in the script). No token, and not the means
the release's job holds to ask for the workflow's identity (`id-token: write`). That hands it nothing;
it does not fence it in, since a program a job runs can reach what the job holds by other ways (on
GitHub's runners the job's user has `sudo` and Docker). What makes this Trivy one to run is the pin.

```bash
npm run image
bash scripts/image-scan.bash beeverforge-panel
```

- **CI** scans the image its job `image` builds, for every pull request and every push to `main`, after
  the image's tests; `check` requires the job.
- **The release** scans each architecture of the build it is about to publish, by its digest, before it
  signs in to the registry, and publishes that same digest ([RELEASING.md](RELEASING.md)).

The scan in CI is the release's own, run earlier, on the architecture of CI's runner (`amd64`). So
`main` never holds an `amd64` image the release would refuse, and the nightly release, which starts
only from a commit whose CI passed, stops on a red `main` where everybody sees it. A release can still
stop at its own scan, when an advisory came out between the merge and the release, and **`arm64` is
first scanned by the release**: a finding in it alone (an advisory for that architecture, or packages
that reach Alpine's or nginx.org's `aarch64` repository later than `x86_64`'s) stops the release before
anything is published, and uses up its version, as any failed release check does. The price of
scanning in CI: an advisory published today turns a pull request red that changed nothing of the
image, until the repositories carry the fix and a build takes it.

### When the scan fails

Trivy's table names each package, the vulnerability, the version installed and the version with the
fix.

1. **Run the job again.** Every build in CI takes the newest packages, so a fix the repositories
   received since the last build is in the next one. Here, build with `--pull --no-cache` (above).
2. **nginx, with a fix nginx.org has not published for the base's line.** Trivy judges nginx.org's
   package by Alpine's advisories, by version, so Alpine's own nginx can have the fix first. Wait for
   nginx.org's next release of the line, or move the base to a line that has the fix, in a pull request
   that says so.

**Nothing is ignored.** The scan reads no `.trivyignore`, no `trivy.yaml` and no `TRIVY_` variable, so
neither a file in a checkout nor a setting of a job can list a finding away. A vulnerability in code
the image's configuration never reaches fails it like any other. If one ever has to be accepted, the
way to accept it (named, with its reason and an end date, and reviewed like any change) is proposed in
an issue first, not added with the pull request that needs it.
