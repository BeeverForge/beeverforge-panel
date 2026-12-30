// A change running before it goes in (ADR-0050): start it, try it, take it down. Read again while
// it starts, and only then. Everything else it says is the server's and is drawn when it is there:
// who started it, the images it runs, what it no longer shows or left out, which shape it ran,
// where its logs are, and what would make a change previewable at all.
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { noAnswer } from "../../api/http";
import { useOffers } from "../../api/offers";
import { q, keys } from "../../api/queries";
import { previewVerb } from "../../api/actions";
import { useAllowed, useMay } from "../../api/useMay";
import { sayNotDone } from "../../app/notDone";
import { Refused } from "../../app/Refused";
import { ago, useNow } from "../../live/clock";
import { Button, Dot, Note } from "../../ui/Button";
import { Dialog, DialogActions } from "../../ui/Dialog";
import { capitalise, Said } from "../../ui/text";
import { toast } from "../../ui/toast";
import { leave } from "../product/leave";
import type { PreviewRead } from "../../api/types";
import { AskAgain } from "./AskAgain";
import { RereadNote } from "./RereadNote";
import { tryAddress } from "./tryAddress";
import { safeHref } from "../../ui/safeHref";
import s from "./board.module.css";

/** How long a start the server accepted is waited for before the record is believed again. */
const WAIT_MS = 120_000;

/** A start the server accepted, with the start it replaces (`started_at`). The engine answers
 *  `starting` before the worker has written a word, so the record still says what it said before the
 *  click, `offered` or the last start's `failed`; until it names a newer start, is up, or says
 *  it is starting itself, the section says it is starting and reads again. */
interface Accepted {
  was: number;
  until: number;
}
const waitingFor = (a: Accepted | null, p: PreviewRead | undefined) =>
  Boolean(a && p && Date.now() <= a.until && !p.live && p.state !== "starting" && (p.started_at ?? 0) === a.was);

/** A service that was only started has not been health-checked: that is not a failure. */
const healthTone = (health: string | null | undefined) => (health === "healthy" ? "ok" : health === "started" || !health ? "idle" : "alarm");
const healthWords = (health: string) => (health === "started" ? "started, not health-checked" : health);

interface Previewed {
  project: string;
  unit: string;
  /** The card it is of, as the board names it: `unit` may be only its number. */
  card?: string;
  autoOpen?: boolean;
  walk?: boolean;
}

/** Neither drawn nor asked for where the deployment offers no previews (#364). A link to one opens its card. */
export const Preview = (of: Previewed) => (useOffers().offers("preview") ? <OfferedPreview {...of} /> : null);

function OfferedPreview({ project, unit, card = unit, autoOpen, walk = false }: Previewed) {
  const client = useQueryClient();
  const { shell, said } = useOffers();
  // EACH VERB ASKS FOR ITS OWN ACTION (#336), and is absent where the server does not say yes. What the
  // preview says, and the way into one that runs, are for everybody who reads the card.
  const on = { card };
  const start = useMay(project, "preview_start", on).state;
  const rebuilds = useAllowed(project, "preview_rebuild", on);
  const stops = useAllowed(project, "preview_stop", on);
  const shapes = useAllowed(project, "preview_own_shape", on);
  const now = useNow();
  const [askingShape, setAskingShape] = useState(false);
  // While the digest is read again for the dialog, its button cannot allow the one read before.
  const [rechecking, setRechecking] = useState(false);
  // Why that read failed, when it did: the read before still holds its data, so without this the
  // dialog would offer the earlier digest as if it had been confirmed.
  const [recheckFailed, setRecheckFailed] = useState("");
  const [accepted, setAccepted] = useState<Accepted | null>(null);
  // A link walks into the preview once for each entry of the history: the entry that walked is
  // marked, so Back from the preview, or a reload, lands on the card and does not walk in again. The
  // address keeps asking for the preview while the card stays open.
  const [walkAsked] = useState(() => walk && !(window.history.state as { previewWalked?: boolean } | null)?.previewWalked);
  const walked = useRef(false);
  const read = useQuery({
    ...q.preview(project, unit),
    ...(walkAsked ? { staleTime: 0 } : {}),
    refetchInterval: (query) => (query.state.data?.state === "starting" || waitingFor(accepted, query.state.data) ? 3000 : false),
  });
  const waiting = waitingFor(accepted, read.data);
  // The wait ends on its own: the section is drawn again when its window has gone.
  useEffect(() => {
    if (!accepted) return;
    const left = accepted.until - Date.now();
    const t = setTimeout(() => setAccepted(null), Math.max(0, left) + 1);
    return () => clearTimeout(t);
  }, [accepted]);
  const to = tryAddress(read.data);
  useEffect(() => {
    if (!walkAsked || walked.current || !read.isFetchedAfterMount || read.isFetching) return;
    walked.current = true;
    if (!to) return;
    window.history.replaceState({ ...(window.history.state as object | null), previewWalked: true }, "");
    leave(to);
  }, [walkAsked, read.isFetchedAfterMount, read.isFetching, to]);
  const verb = useMutation({
    mutationFn: (v: "start" | "stop" | "rebuild" | "own_shape") => previewVerb(project, unit, v),
    onSuccess: (out) => {
      toast.ok("Preview", out.message);
      // The start was accepted; the record may not show it yet (see `Accepted`).
      if (out.state === "starting") setAccepted({ was: read.data?.started_at ?? 0, until: Date.now() + WAIT_MS });
      void client.invalidateQueries({ queryKey: keys.preview(project, unit) });
    },
    onError: (e) => {
      sayNotDone(e, "Preview — not done", "Preview", "The preview is read again: see what it says before you do it again.", true);
      if (noAnswer(e)) void client.invalidateQueries({ queryKey: keys.preview(project, unit) });
    },
  });
  // A read that failed is said, never drawn as no preview at all: a run's briefing and a card both
  // rely on this section to say whether the change can be tried.
  if (read.isPending) {
    return (
      <section className={s.preview} aria-labelledby={`pv-${unit}`}>
        <h3 id={`pv-${unit}`} className={s.h3}>
          Preview
        </h3>
        <p className={s.sub} role="status">
          Reading the preview…
        </p>
      </section>
    );
  }
  if (read.isError && !read.data) {
    return (
      <section className={s.preview} aria-labelledby={`pv-${unit}`}>
        <h3 id={`pv-${unit}`} className={s.h3}>
          Preview
        </h3>
        <Note tone="alarm">The preview could not be read — {read.error.message}
          <AskAgain read={read} />
        </Note>
      </section>
    );
  }
  const real = read.data;
  if (!real) return null;
  // While a start the server accepted waits for the record, the record is not drawn as it stands:
  // not the failure the click replaced, nor the offer to start.
  const p: PreviewRead = waiting ? { ...real, state: "starting", live: false, why: "", can_start: false, services: [], headline: real.starting || real.headline } : real;
  const web = to;
  const starting = p.state === "starting";
  const failed = p.state === "failed";
  // What is up or on its way answers to Rebuild and Take it down; the wait does not.
  const running = real.live || real.state === "starting";
  // What to know before trying it, each kind under its own name so none reads as another: what is
  // up that no longer shows the pull request's head, what was left out, a base that moved since the
  // change branched from it, and the notes its start wrote. The sentences are the server's.
  const warnings: { kind: string; name: string; said: string; repo?: string }[] = [
    ...(p.stale ?? []).map((said) => ({ kind: "stale", name: "Stale", said })),
    ...(p.missing ?? []).map((said) => ({ kind: "missing", name: "Missing", said })),
    ...Object.entries(p.base_moved ?? {}).map(([repo, said]) => ({ kind: "base-moved", name: "Base moved", said, repo })),
    ...(p.notes ?? []).map((said) => ({ kind: "note", name: "Note", said })),
  ];
  const images = Object.entries(p.images ?? {});
  // `shape_from` says which shape ran; `own_shape` is the digest of the change's own when the change
  // edits it, so with none there is only the base's and nothing to tell apart.
  const ranOwn = p.shape_from === "change";
  // A card of a requirement is previewed as the requirement: the server says which unit it is.
  const previewed = p.unit || unit;
  // The proposal is a pull request on the forge: followed only at a web address (#228).
  const proposal = safeHref(p.proposal_url, { rooted: false });
  // The digest a person agrees to is read again as they are asked: the read is not repeated once a
  // preview is up, and a start since then, somebody else's included, records another one. The core
  // allows the one on the record, so the dialog names that one, and closes if it is no longer
  // offered. A read that fails is said in the dialog, and nothing can be allowed from it.
  const askShape = () => {
    verb.reset();
    setAskingShape(true);
    setRechecking(true);
    setRecheckFailed("");
    void read.refetch().then((again) => {
      setRechecking(false);
      if (again.isError) setRecheckFailed(again.error.message);
      else if (!again.data?.can_allow_shape) setAskingShape(false);
    });
  };
  return (
    <section className={s.preview} data-state={p.state} aria-labelledby={`pv-${unit}`}>
      <h3 id={`pv-${unit}`} className={s.h3}>
        Preview
      </h3>
      <p>
        <Dot tone={p.live ? "ok" : starting ? "run" : failed ? "alarm" : "idle"} pulse={starting} label={failed ? "Preview failed" : undefined} /> {failed ? <b>{p.headline}</b> : p.headline}
      </p>
      {p.why && <p className={s.sub}>{said(p.why)}</p>}
      {/* A link asked to walk in, and the server's sentence may only be that a preview can be started: said
          to a person who is not offered that, as the product room says it (`PreviewWalk`). */}
      {walkAsked && start === "refused" && !p.live && !starting && <p className={s.sub}>The preview is not running, so it was not opened.</p>}
      <RereadNote read={read} what="preview" />
      {/* Who started it, in the project's language, while it starts as much as once it is up. */}
      {(p.live || starting) && p.who && (
        <p className={s.sub} data-part="who">
          {capitalise(p.who)}
        </p>
      )}
      {!!p.services?.length && (
        <ul className={s.services}>
          {p.services.map((svc) => {
            const href = safeHref(svc.url);
            return (
              <li key={svc.name}>
                <Dot tone={healthTone(svc.health)} />
                <b>{svc.name}</b>
                {svc.health && <span className={s.sub}>{healthWords(svc.health)}</span>}
                {href && svc.url ? (
                  <a href={href} target="_blank" rel="noreferrer">
                    {svc.url.replace(/^https?:\/\//, "")}
                  </a>
                ) : svc.url ? (
                  // An address that is not a web one is said, never followed (#228).
                  <span className={s.sub}>its address could not be read, so it cannot be opened from here</span>
                ) : (
                  <span className={s.sub}>internal</span>
                )}
                {!svc.from_change && <span className={s.sub}>as it is on the base</span>}
              </li>
            );
          })}
        </ul>
      )}

      {images.length > 0 && (
        <div className={s.previewPart}>
          <span className={s.partName} id={`pv-${unit}-images`}>
            Images
          </span>
          <dl className={s.images} aria-labelledby={`pv-${unit}-images`}>
            {images.map(([service, image]) => (
              <div key={service}>
                <dt>{service}</dt>
                <dd>
                  <code>{image}</code>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {warnings.length > 0 && (
        <ul className={s.warnings} aria-label="What to know before trying it">
          {warnings.map((w, i) => (
            <li key={`${w.kind}-${i}`} data-warn={w.kind}>
              <b>{w.name}</b>
              <span>
                {w.repo && <code>{w.repo}</code>} <Said text={w.said} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className={s.controls}>
        {p.can_start && start === "allowed" && (
          <Button size="sm" tier={autoOpen ? "primary" : "plain"} busy={verb.isPending && verb.variables === "start"} onClick={() => verb.mutate("start")}>
            {p.state === "ended" ? "Start it again" : failed ? "Start again" : "Start a preview"}
          </Button>
        )}
        {p.live && web && (
          <a className={s.open} href={web} target="_blank" rel="noreferrer">
            Try it
          </a>
        )}
        {running && rebuilds && (
          <Button size="sm" busy={verb.isPending && verb.variables === "rebuild"} onClick={() => verb.mutate("rebuild")}>
            Rebuild from the latest change
          </Button>
        )}
        {running && stops && (
          <Button size="sm" tier="quiet" busy={verb.isPending && verb.variables === "stop"} onClick={() => verb.mutate("stop")}>
            Take it down
          </Button>
        )}
        {p.live && (p.expires_at ?? 0) > 0 && <span className={s.sub}>up until {new Date((p.expires_at ?? 0) * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · started {ago(p.started_at ? new Date(p.started_at * 1000).toISOString() : undefined, now)}</span>}
      </div>

      {!askingShape && <Refused error={verb.error} />}

      {(p.own_shape || p.can_allow_shape) && (
        <div className={s.previewPart} data-part="shape">
          <p className={s.sub}>
            {ranOwn ? "Shape: this change's own" : "Shape: the base's, though this change edits it"}
            {p.own_shape && (
              <>
                {" "}
                (<code>{p.own_shape}</code>)
              </>
            )}
            .
          </p>
          {/* Offered only when the server says this viewer may: a product admin, while the base's
              shape is the one running (#348). The panel never works that out for itself. */}
          {p.can_allow_shape && shapes && (
            <div className={s.controls}>
              <Button size="sm" busy={verb.isPending && verb.variables === "own_shape"} onClick={askShape}>
                Run this change's own shape
              </Button>
              <span className={s.sub}>
                Only after reading the compose files and the <code>preview:</code> block it changes, on its pull request.
              </span>
            </div>
          )}
        </div>
      )}
      {p.log_dir && (
        <p className={s.sub} data-part="logs">
          {/* The core's own command for them (`beeverforge preview logs`, its docs/reference/cli.md):
              they are kept before every stop, so a failed preview still says why. */}
          Its logs are kept in <code>{p.log_dir}</code>{shell === null && <>; <code>{`beeverforge preview logs ${project} ${previewed}`}</code> reads them</>}.
        </p>
      )}
      {p.proposal_url &&
        (proposal ? (
          <a className={s.proposal} href={proposal} target="_blank" rel="noreferrer">
            What would make this previewable
          </a>
        ) : (
          // An address that is not a web one is said, never followed (#228).
          <span className={s.sub}>What would make this previewable is proposed at an address that could not be read, so it cannot be opened from here.</span>
        ))}

      {askingShape && (shapes || verb.isError) && (
        <Dialog
          open
          onOpenChange={(o) => !o && setAskingShape(false)}
          title="Run this change's own shape?"
          description={
            <>
              The preview will run the services, builds and settings that this pull request's compose files and <code>preview:</code> block declare
              {p.own_shape && (
                <>
                  , at shape <code>{p.own_shape}</code>
                </>
              )}
              , admitted key by key as the base's are, and is built again now. Read them on the pull request first: a push that changes them goes back to the base's shape.
            </>
          }
        >
          {recheckFailed && (
            <Note tone="alarm">
              The shape could not be read again, so it cannot be allowed from here now — {recheckFailed}. Close this and ask again in a moment.
            </Note>
          )}
          <Refused error={verb.error} />
          <DialogActions>
            <Button tier="quiet" onClick={() => setAskingShape(false)}>
              Cancel
            </Button>
            {/* The button names the digest it allows: the core allows exactly the one the last start
                read, never one the request names, so this is what a person agrees to. */}
            <Button
              tier="primary"
              busy={(verb.isPending && verb.variables === "own_shape") || rechecking}
              disabled={Boolean(recheckFailed) || !shapes}
              onClick={() => verb.mutate("own_shape", { onSettled: (_out, e) => (!e || noAnswer(e)) && setAskingShape(false) })}
            >
              {p.own_shape ? `Run shape ${p.own_shape}` : "Run this change's own shape"}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </section>
  );
}
