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
