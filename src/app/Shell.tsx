// The frame every page shares: the brand, inside a line the line and its pages, whether this page
// is live, and — on the floor — the factory's one-sentence verdict, said by the server and never
// computed here.
import { Link, Navigate, Outlet, useMatch, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { q } from "../api/queries";
import { useWords } from "../api/words";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { endedWord } from "../live/gate";
import { useLive, STALE_AFTER_MS } from "../live/status";
import { useFloorHeard } from "../live/heard";
import { useEngine, useFloor } from "../live/useLiveQueries";
import { ago, useNow } from "../live/clock";
import { Chip, Dot, Skeleton } from "../ui/Button";
import { Icon, Mark } from "../ui/Icon";
import { Said } from "../ui/text";
import { safeHref } from "../ui/safeHref";
import { Toaster } from "../ui/toast";
import { usePickup } from "../features/answer/useAnswer";
// Loaded the first time somebody opens it: most visits never do.
const CommandPalette = lazy(() => import("./CommandPalette").then((m) => ({ default: m.CommandPalette })));
import type { FloorRead } from "../api/types";
import { AskingAgain } from "./AskingAgain";
import { Narration } from "./Narration";
import { isProductAddress } from "./lines";
import { LineBar } from "./LineBar";
import { MoreMenu } from "./MoreMenu";
import { SignOut } from "./SignOut";
import s from "./shell.module.css";

function useTheme() {
  const [theme, setTheme] = useState(() => (document.documentElement.dataset.theme === "light" ? "light" : "dark"));
  useEffect(() => {
    if (theme === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    try {
      if (theme === "light") localStorage.setItem("bf_theme", "light");
      else localStorage.removeItem("bf_theme");
    } catch {
      /* private mode: the choice lasts this visit */
    }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "light" ? "dark" : "light"))] as const;
}

/** A first connection is quick. Past this long without being live, "connecting" is told in words
 *  even where the bar shows a live page as a dot alone. */
const OPENING_MS = 2000;

function LiveState() {
  const engine = useLive((st) => st.engine);
  const floor = useLive((st) => st.floor);
  const engineEnded = useLive((st) => st.engineEnded);
  const floorEnded = useLive((st) => st.floorEnded);
  // What the server said of the ending, not a guess: "signed out" only when it was.
  const endedAs = engineEnded ?? (floor === "ended" ? floorEnded : null);
  const word =
    engine === "live" ? "live" : engine === "ended" ? endedWord(endedAs) : engine === "offline" ? "offline — reading every 20s" : engine === "connecting" ? "connecting" : "reconnecting";
  const tone = engine === "live" ? "ok" : engine === "connecting" ? "idle" : "alarm";
  // Counted from when the page stopped being live, not from each new attempt: a retry must not
  // hide the words again.
  const live = engine === "live";
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (live) return;
    const timer = window.setTimeout(() => setLate(true), OPENING_MS);
    return () => {
      window.clearTimeout(timer);
      setLate(false);
    };
  }, [live]);
  const opening = engine === "connecting" && !late;
  return (
    <span className={s.live} data-tone={tone} data-opening={opening || undefined} title={`Jobs stream: ${engine} · project stream: ${floor}`} role="status">
      <Dot tone={tone === "ok" ? "ok" : tone === "alarm" ? "alarm" : "idle"} pulse={engine === "live"} />
      <span className={s.liveWord}>{word}</span>
    </span>
  );
}

export function Shell() {
  const { brand } = useWords();
  const [theme, toggleTheme] = useTheme();
  const [palette, setPalette] = useState(false);
  const [paletteUsed, setPaletteUsed] = useState(false);
  if (palette && !paletteUsed) setPaletteUsed(true);
  const path = useRouterState({ select: (st) => st.location.pathname });
  const line = useMatch({ from: "/p/$project", shouldThrow: false, select: (m) => m.params.project });
  const me = useQuery(q.whoami());
  // The server's sign-out page: undefined when it names none, null when the address it names is
  // neither on the web nor on this deployment, and so is said rather than followed (#228).
  const logout = me.data?.logout ? safeHref(me.data.logout) : undefined;
  const themeLabel = theme === "light" ? "Switch to the dark theme" : "Switch to the light theme";
  const scopes = me.data?.scopes as string[] | null | undefined;
  // A credential for the product area alone has no floor to show: its page is the product room.
  const productOnly = Array.isArray(scopes) && scopes.includes("product") && !scopes.includes("floor");
  // The line page states its own line's verdict in its header; the bar is the whole floor's.
  const onFloor = path === "/" && !productOnly;
  const who = me.data ? String(me.data.display ?? me.data.id ?? "") : "";
  const narrowed = Array.isArray(scopes) ? scopes : undefined;
  const identity = who ? (narrowed ? `${who} · ${narrowed.join(", ") || "no area"}` : who) : "";
  // A line's bar runs out of room sooner than the floor's, which needs "More" only on a phone: to
  // keep signing out in words, and to say who is signed in where the bar has no room for it.
  const more = line !== undefined ? "line" : logout !== undefined || identity ? "floor" : undefined;

  // A credential replaced under this page (another tab) that moves the person says so.
  const seen = useRef<string | undefined>(undefined);
  const [moved, setMoved] = useState<string | undefined>();
  const moves = productOnly && !isProductAddress(path);
  useEffect(() => {
    if (!me.data) return;
    const now = JSON.stringify([me.data.id, scopes ?? null]);
    const before = seen.current;
    seen.current = now;
    if (before !== undefined && before !== now && moves) setMoved(identity);
  }, [me.data, scopes, moves, identity]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={s.app}>
      <a href="#main" className={s.skip}>
        Skip to the floor
      </a>
      <header className={s.top} data-line={line === undefined ? undefined : true} data-more={more}>
        <Link to="/" className={s.brand} aria-label={`${brand} — the floor`}>
          <Mark size={28} />
          {/* Inside a line the mark is the way back, and says so; a product credential has no floor
              to go back to. */}
          {line === undefined ? <span>{brand}</span> : !productOnly && <span className={s.floorWord}>Floor</span>}
        </Link>
        {line === undefined ? <span className={s.spacer} /> : <LineBar line={line} path={path} productOnly={productOnly} />}
        <LiveState />
        {identity && (
          <span className={`${s.who} ${s.wide}`} data-testid="signed-in-as">
            {identity}
          </span>
        )}
        {logout !== undefined && (
          <SignOut href={logout} className={`${s.nav} ${s.wide}`} title={`Signed in as ${who}`}>
            <Icon name="user" size={15} />
            <span>Sign out</span>
          </SignOut>
        )}
        <button type="button" className={`${s.iconBtn} ${s.wide}`} onClick={toggleTheme} aria-label={themeLabel} title="Theme">
          <Icon name="theme" size={15} />
        </button>
        <button type="button" className={s.search} onClick={() => setPalette(true)}>
          <Icon name="search" size={14} />
          <span className={s.searchText}>{line === undefined ? "Find a card or project" : "Find"}</span>
          <kbd>{navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        {more && <MoreMenu themeLabel={themeLabel} onTheme={toggleTheme} logout={logout} identity={identity} floor={more === "line" && !productOnly} className={s.moreBtn} />}
      </header>
      {onFloor && <FloorBar project="" />}
      <BuildSplit />
      {moved !== undefined && (
        <div className={s.split} role="alert">
          <Icon name="alert" size={15} />
          <span>This browser's session changed{moved ? ` — now ${moved}` : ""}, so this page moved to the product room.</span>
          {logout !== undefined && <SignOut href={logout}>Sign out</SignOut>}
          <button type="button" onClick={() => setMoved(undefined)}>
            Stay here
          </button>
        </div>
      )}
      <AskingAgain />
      <main id="main" className={s.main}>
        {productOnly && !isProductAddress(path) ? <Navigate to="/product" replace /> : <Outlet />}
      </main>
      {paletteUsed && (
        <Suspense fallback={null}>
          <CommandPalette open={palette} onOpenChange={setPalette} productOnly={productOnly} />
        </Suspense>
      )}
      <Narration />
      <Toaster />
    </div>
  );
}

function BuildSplit() {
  const engine = useEngine();
  const build = engine.data?.build;
  if (build?.agree !== false) return null;
  const other = Object.entries(build.others ?? {})[0];
  return (
    <div className={s.split} role="alert">
      <Icon name="alert" size={15} />
      This page was served by build {build.stamp ?? "?"}; the {other?.[0] ?? "other half"} runs {other?.[1]?.stamp ?? "a different one"}, so nothing here can be trusted until they match.
    </div>
  );
}

/** The factory's verdict, as the server words it, and how fresh this page's view of it is. */
function FloorBar({ project }: { project: string }) {
  const floor = useFloor(project);
  const engineAt = useLive((st) => st.engineAt);
  const link = useLive((st) => st.engine);
  const now = useNow();
  const pickup = usePickup();
  // The newest read of the floor failed: the verdict the server gave before is not repeated, whether
  // it is still in hand or not. After a refusal it was given to somebody else (#64).
  const heard = useFloorHeard(floor);
  const f = heard ? undefined : (floor.data as FloorRead | undefined);
  // A quiet floor sends nothing: while the stream is open, silence is "nothing changed". Only a
  // stream that is down, with the last read old, makes what is shown stale.
  const lastRead = Math.max(engineAt ?? 0, floor.dataUpdatedAt || 0);
  const stale = link !== "live" && lastRead > 0 && now - lastRead > STALE_AFTER_MS;
  const census = f?.census;
  const level = heard ? heard.level : (f?.level ?? "unknown");

  return (
    <section className={s.floor} aria-label="The floor" data-level={level}>
      <div className={s.sentence} aria-live="polite">
        {floor.isPending ? (
          <Skeleton w={420} h={22} />
        ) : heard ? (
          <h1>
            <span className={s.word}>{heard.word}</span> — {heard.clause}
          </h1>
        ) : !f ? (
          <h1>Unknown — this page could not read the floor.</h1>
        ) : (
          <h1>
            <span className={s.word}>{f.word}</span> — {f.clause}
          </h1>
        )}
        {(heard?.detail ?? f?.detail) && (
          <p className={s.detail}>
            <Said text={(heard?.detail ?? f?.detail)!} />
          </p>
        )}
      </div>
      {census && !project && (
        <div className={s.chips}>
          {(["working", "needs", "clock", "armed", "stopped"] as const)
            .filter((k) => census[k] || k === "working" || k === "needs")
            .map((k) => (
              <Chip key={k}>
                <Dot tone={k === "working" ? "run" : k === "needs" || k === "stopped" ? "alarm" : k === "clock" ? "clock" : "idle"} />
                <b>{census[k] ?? 0}</b> {{ working: "working", needs: "need you", clock: "waiting", armed: "armed", stopped: "stopped" }[k]}
              </Chip>
            ))}
        </div>
      )}
      <div className={s.fresh} data-stale={stale || undefined}>
        {stale
          ? `Not live — last read ${ago(new Date(lastRead).toISOString(), now)}`
          : link === "live"
            ? engineAt
              ? `Last change ${ago(new Date(engineAt).toISOString(), now)}`
              : "Live"
            : lastRead
              ? `Read ${ago(new Date(lastRead).toISOString(), now)} · reconnecting`
              : ""}
      </div>
      {f?.actions?.some((a) => a.key === "enable") && (
        <div className={s.floorActions}>
          {f.actions
            .filter((a) => a.key === "enable" && a.project)
            .map((a) => (
              <button key={a.project} type="button" className={s.floorAction} onClick={() => pickup.mutate({ project: a.project!, enabled: true })}>
                {a.label}
              </button>
            ))}
        </div>
      )}
      {f?.also && f.also.length > 0 && (
        <ul className={s.also}>
          {f.also.map((c) => (
            <li key={`${c.cause}${c.project}${c.clause}`} data-level={c.level}>
              <Dot tone={c.level === "err" || c.level === "warn" ? "alarm" : c.level === "clock" ? "clock" : "idle"} />
              Also — {c.clause}
              {c.cmd && <code>{c.cmd}</code>}
            </li>
          ))}
          {(f.also_more ?? 0) > 0 && <li className={s.more}>and {f.also_more} more</li>}
        </ul>
      )}
    </section>
  );
}
