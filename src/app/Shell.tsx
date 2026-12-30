// The frame every page shares: the brand, inside a line the line and its pages, whether this page
// is live, and — on the floor — the factory's one-sentence verdict, said by the server and never
// computed here.
import { Link, Navigate, Outlet, useMatch, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { deploymentOf } from "../api/deployment";
import { q } from "../api/queries";
import { useScope } from "../api/scope";
import { useMay, useRoles } from "../api/useMay";
import { useWords } from "../api/words";
import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { endedWord } from "../live/gate";
import { useLive, STALE_AFTER_MS } from "../live/status";
import { useFloorHeard } from "../live/heard";
import { useEngine, useFloor, useProjects } from "../live/useLiveQueries";
import { ago, exactly, useNow } from "../live/clock";
import { Dot, Skeleton } from "../ui/Button";
import { Icon, Mark } from "../ui/Icon";
import { Said } from "../ui/text";
import { safeHref } from "../ui/safeHref";
import { Toaster } from "../ui/toast";
import { usePickup } from "../features/answer/useAnswer";
import { Budget } from "../features/floor/Budget";
import { AlsoCauses, CensusStrip, Command, commandBeside, FactoryCauses, Meta, MoreCauses, OnTheirLines } from "../features/floor/Verdict";
// Loaded the first time somebody opens it: most visits never do.
const CommandPalette = lazy(() => import("./CommandPalette").then((m) => ({ default: m.CommandPalette })));
import type { FloorRead } from "../api/types";
import { AskingAgain } from "./AskingAgain";
import { BackLink } from "./BackLink";
import { MayUnread } from "./MayUnread";
import { useLandingFocus, usePageTitle } from "./arrival";
import { Narration } from "./Narration";
import { dockReadsProducts, fillsTheScreen, isBoardAddress, isProductAddress, sessionChanged, isProductRoom, productDockOffered, roomLine } from "./lines";
import { LineBar } from "./LineBar";
import { ProductDock } from "./ProductDock";
import { RoleChip } from "./RoleChip";
import { AskTheProductContext } from "./askTheProductContext";
import { useDockOpen } from "./useDockOpen";
import { useProducts } from "./useProducts";
import { MoreMenu } from "./MoreMenu";
import { ProductRefused } from "./ProductRefused";
import { Refused } from "./Refused";
import { SignOut } from "./SignOut";
import { WhoUnread } from "./WhoUnread";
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
  const deployment = deploymentOf(me.data, brand);
  const themeLabel = theme === "light" ? "Switch to the dark theme" : "Switch to the light theme";
  const scopes = me.data?.scopes as string[] | null | undefined;
  // A credential for the product area alone has no floor to show: its page is the product room, and
  // nothing in this frame asks the floor for it or says how the floor's streams are (#247).
  const scope = useScope();
  const productOnly = scope.productOnly;
  // The address the page on screen was opened for. While a move is loading the next page the router
  // has the new address and still draws the page it leaves: sent from the floor to the product
  // room, the floor drew once more and asked for everything it shows (#247).
  const shown = useRouterState({ select: (st) => st.matches.at(-1)?.pathname ?? st.location.pathname });
  // The name first: a tab cuts the end of its title, and two panels have one brand.
  usePageTitle(path, [deployment.name, brand].filter(Boolean).join(" · "));
  useLandingFocus(shown);
  // The line page states its own line's verdict in its header; the bar is the whole floor's.
  const onFloor = path === "/" && scope.floor;
  const who = me.data ? String(me.data.display ?? me.data.id ?? "") : "";
  const narrowed = Array.isArray(scopes) ? scopes : undefined;
  // On a line's pages the person's roles there stand in the place of the areas, once the server has said
  // them (#339); where it has not, the areas are all that is known of what this credential enters. The chip is
  // what asks, and only on a line the floor lists: a removed one still opens its runs and costs, and nobody
  // has a role on it.
  const lines = useProjects(scope.floor && line !== undefined);
  const stands = line !== undefined && scope.floor && (lines.data ? lines.data.some((p) => p.name === line) : lines.isError);
  const known = useRoles(line ?? "", false);
  const roles = stands ? known : undefined;
  const identity = who ? (narrowed && !roles ? `${who} · ${narrowed.join(", ") || "no area"}` : who) : "";
  // A line's bar runs out of room sooner than the floor's, which needs "More" only on a phone: to
  // keep signing out in words, and to say who is signed in where the bar has no room for it.
  const more = line !== undefined ? "line" : logout !== undefined || identity || deployment.back ? "floor" : undefined;

  // A credential replaced under this page (another tab) that moves the person says so.
  // A board it leaves the person on turns read only under them, and says that instead (#435), as the
  // core's page says the floor was replaced by "the board, read only".
  const seen = useRef<string | undefined>(undefined);
  const wasProductOnly = useRef(false);
  const [moved, setMoved] = useState<{ who: string; to: "room" | "board" } | undefined>();
  const moves = productOnly && !isProductAddress(path);
  const narrowsBoard = productOnly && isBoardAddress(path);
  // THE PRODUCT DOCK (#96): on a project's pages, not the floor and not the product room, and only where
  // the credential has the product area and the project a product role. A list not read hides nothing,
  // as on the line's own bar.
  const products = useProducts(dockReadsProducts({ line, known: scope.known, noProduct: scope.noProduct, path }));
  const dockOffered = productDockOffered({ line, known: scope.known, noProduct: scope.noProduct, path, products: products.names });
  const [dockOpen, setDockOpen] = useDockOpen(dockOffered);
  const openDock = useCallback(() => setDockOpen(true), [setDockOpen]);
  useEffect(() => {
    if (!me.data) return;
    const now = JSON.stringify([me.data.id, scopes ?? null]);
    const before = seen.current;
    seen.current = now;
    const was = wasProductOnly.current;
    wasProductOnly.current = productOnly;
    const to = moves ? "room" : narrowsBoard && !was ? "board" : undefined;
    if (before !== undefined && before !== now && to) setMoved({ who: identity, to });
  }, [me.data, scopes, moves, narrowsBoard, productOnly, identity]);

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
      <header className={s.top} data-line={line === undefined ? undefined : true} data-more={more} data-named={Boolean(deployment.name || deployment.back) || undefined}>
        {deployment.back && <BackLink back={deployment.back} className={`${s.nav} ${s.wide} ${s.back}`} />}
        <Link to="/" className={s.brand} data-named={deployment.name ? true : undefined} aria-label={`${[brand, deployment.name].filter(Boolean).join(" ")} — the floor`}>
          <Mark size={28} />
          {/* Inside a line the mark is the way back, and says so; a product credential has no floor
              to go back to. The deployment's own name, where it has one, says whose floor that is (#365). */}
          {line === undefined ? <span className={s.brandName}>{brand}</span> : !deployment.name && !productOnly && !scope.unread && <span className={s.floorWord}>Floor</span>}
          {deployment.name && (
            <>
              {" "}
              <span className={s.deployment} data-testid="deployment" title={deployment.name}>
                {deployment.name}
              </span>
            </>
          )}
        </Link>
        {line === undefined ? <span className={s.spacer} /> : <LineBar line={line} path={path} productOnly={productOnly} />}
        {stands && <RoleChip key={line} line={line} />}
        {dockOffered && <ProductDock project={line!} open={dockOpen} onOpen={() => setDockOpen(true)} onClose={() => setDockOpen(false)} />}
        {scope.floor && <LiveState />}
        {identity && (
          <span className={`${s.who} ${s.wide}`} data-testid="signed-in-as">
            {identity}
          </span>
        )}
        {logout !== undefined && (
          <SignOut href={logout} className={`${s.nav} ${s.wide}`} title={`Signed in as ${who}`}>
            <Icon name="user" size={15} />
            <span>{deployment.signOut}</span>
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
        {more && <MoreMenu themeLabel={themeLabel} onTheme={toggleTheme} logout={logout} identity={identity} floor={more === "line" && !productOnly && !scope.unread} deployment={deployment} onProduct={dockOffered ? () => setDockOpen(true) : undefined} className={s.moreBtn} />}
      </header>
      {/* A PAGE THAT IS READ STOPS AT ONE WIDTH (#103), centred under the bar; the floor, the board and the product room fill the screen, and say so (`fillsTheScreen`). */}
      <div className={s.page} data-fill={fillsTheScreen(path) || undefined}>
        {onFloor && <FloorBar project="" />}
        {scope.floor && <BuildSplit />}
        {moved !== undefined && (
          <div className={s.split} role="alert">
            <Icon name="alert" size={15} />
            <span>{sessionChanged(moved.who, moved.to)}</span>
            {logout !== undefined && <SignOut href={logout}>{deployment.signOut}</SignOut>}
            <button type="button" onClick={() => setMoved(undefined)}>
              Stay here
            </button>
          </div>
        )}
        <AskingAgain />
        <MayUnread frame />
        <main id="main" className={s.main} aria-busy={(!scope.known && !scope.unread) || undefined}>
          {/* NO PAGE BEFORE THE SERVER SAYS WHO THIS IS: a page opened first asks for what it shows,
              and for a product credential on the floor's address that was a column of 403s before
              the move to the product room. `whoami` is asked beside the words (main.tsx), so this
              is seldom seen. NOR WHEN IT COULD NOT SAY (#456): the page tells it, and stays while it is
              asked again. The board alone is drawn, read only: a floor and a product credential
              both read one, and it says the same itself (#302). */}
          {scope.unread && !isBoardAddress(path) ? (
            <WhoUnread so="so this page is not opened until it is read again: what it may show depends on it." />
          ) : (!scope.known && !(scope.unread && isBoardAddress(shown))) || (productOnly && isProductAddress(path) && !isProductAddress(shown)) || (scope.noProduct && !isProductRoom(path) && isProductRoom(shown)) ? (
            <Skeleton w="100%" h={300} />
          ) : productOnly && !isProductAddress(path) ? (
            <Navigate to="/product" replace />
          ) : scope.noProduct && isProductRoom(path) ? (
            // Refused before the room is drawn: none of its reads, actions or its socket is asked (#249).
            <ProductRefused project={roomLine(path)} board={scope.board} />
          ) : (
            // A card's or a pull request's drawer offers the dock itself (#416): it is modal, and
            // this bar, the dock's button with it, is inert under it.
            <AskTheProductContext.Provider value={dockOffered ? openDock : null}>
              <Outlet />
            </AskTheProductContext.Provider>
          )}
        </main>
      </div>
      {paletteUsed && (
        <Suspense fallback={null}>
          <CommandPalette open={palette} onOpenChange={setPalette} productOnly={productOnly} />
        </Suspense>
      )}
      {/* No clock in the product room: its page reads nothing on one while its streams are up (#269). */}
      {scope.floor && <Narration clock={!isProductRoom(path)} />}
      <Toaster />
    </div>
  );
}

/** The halves of the deployment run different code, so nothing on any page can be trusted (the
 *  core's #135). Said only when the server proved it (`agree: false`); it cannot always tell, and a
 *  banner on a working stack teaches people to scroll past banners. Every half that differs is
 *  named with when it was built, never one that matches, and the way out is the server's: the
 *  commands its verdict sends with the split (`builds_disagree`), in the core's current wording. */
// DRAWN ONLY FOR A CREDENTIAL THAT READS THE FLOOR (#247): the builds are known from the engine's
// read, which the core refuses a product credential (`app._scope_of_path` at `contract/core-ref`),
// as it refuses the verdict that names the commands. The core's page painted this banner from
// engine frames only, which its product page never read.
function BuildSplit() {
  const engine = useEngine();
  const build = engine.data?.build;
  const split = build?.agree === false;
  // The floor bar and the line bar read the same entry; elsewhere it is read only while split.
  const floor = useFloor("", split);
  if (!build || !split) return null;
  const built = (at: string | null | undefined) => (at ? `, built ${exactly(at)}` : "");
  const differing = Object.entries(build.others ?? {}).filter(([, half]) => half?.stamp && half.stamp !== build.stamp);
  // The newest read of the floor failed: what it said before is not repeated (#64).
  const f = floor.isError ? undefined : floor.data;
  const fix = f?.cause === "builds_disagree" ? f : f?.also?.find((c) => c.cause === "builds_disagree");
  const detail = fix && "detail" in fix ? fix.detail : "";
  return (
    <div className={`${s.split} ${s.buildSplit}`} role="alert">
      <Icon name="alert" size={15} />
      <div className={s.splitSaid}>
        <p>
          <b>This deployment runs more than one build</b>, so nothing on this screen can be trusted until they match. The API this page reads runs <code>{build.stamp || "?"}</code>
          {built(build.built_at)}
          {differing.length
            ? differing.map(([role, half]) => (
                <span key={role}>
                  ; the <b>{role}</b> runs <code>{half.stamp}</code>
                  {built(half.built_at)}
                </span>
              ))
            : "; another half runs a different one"}
          .
        </p>
        {fix?.cmd ? (
          <>
            <Command cmd={fix.cmd} />
            {detail && (
              <p>
                <Said text={detail} />
              </p>
            )}
          </>
        ) : floor.isError ? (
          <p>The floor's verdict, which names the commands that bring the halves together, could not be read.</p>
        ) : (
          // A verdict read a moment before the split was: the next read names them.
          f && <p>The floor's verdict does not name the commands that bring the halves together yet.</p>
        )}
      </div>
      <button type="button" className={s.splitReload} onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}

/** The floor's sentence, held to a few lines. The server words it, and a held card's own note can
 *  be the whole of it, a paragraph at headline size; the rest is a button away, and a screen reader
 *  is given all of it either way. A new sentence starts held again. */
function Headline({ children, text }: { children: ReactNode; text: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const [whole, setWhole] = useState(false);
  const [over, setOver] = useState(false);
  const [said, setSaid] = useState(text);
  if (said !== text) {
    setSaid(text);
    setWhole(false);
  }
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOver(el.scrollHeight > el.clientHeight + 1);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [text, whole]);
  return (
    <>
      <h1 ref={ref} id={id} data-held={whole ? undefined : ""}>
        {children}
      </h1>
      {(over || whole) && (
        <button type="button" className={s.whole} aria-expanded={whole} aria-controls={id} onClick={() => setWhole((w) => !w)}>
          {whole ? "Show less" : "Show all"}
        </button>
      )}
    </>
  );
}

/** Turns a stopped line on, for whoever may (#332). It says no state, so it is not drawn for anybody else: the
 *  line's own switch, on its row, does. */
function TurnOn({ project, children }: { project: string; children: ReactNode }) {
  const pickup = usePickup(true);
  const may = useMay(project, "enable").state === "allowed";
  return (
    <>
      {may && (
        <button type="button" className={s.floorAction} onClick={() => pickup.mutate({ project, enabled: true })}>
          {children}
        </button>
      )}
      <Refused error={pickup.error} />
    </>
  );
}

/** The factory's verdict, as the server words it: the sentence, the command that fixes what it
 *  names, what the poller last did and the causes it demoted (#81); how fresh this page's view of it
 *  is, and the trackers' budget, which can hold a card in TO-DO when nothing else does. */
function FloorBar({ project }: { project: string }) {
  const floor = useFloor(project);
  const engineAt = useLive((st) => st.engineAt);
  const link = useLive((st) => st.engine);
  const now = useNow();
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

  // The command that fixes what the verdict names, written once: not again where the sentence or
  // its detail already carries it.
  const cmd = commandBeside(f?.cmd, f?.clause, f?.detail);

  return (
    <section className={s.floor} aria-label="The floor" data-level={level}>
      <div className={s.said}>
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
            <Headline text={`${f.word} — ${f.clause ?? ""}`}>
              <span className={s.word}>{f.word}</span> — <Said text={f.clause ?? ""} />
            </Headline>
          )}
          {cmd && <Command cmd={cmd} />}
          {(heard?.detail ?? f?.detail) && (
            <p className={s.detail}>
              <Said text={(heard?.detail ?? f?.detail)!} />
            </p>
          )}
        </div>
        {/* Outside the live region: it changes with every read, and is evidence, not news. */}
        <Meta meta={f?.meta} />
        {f?.actions?.some((a) => a.key === "enable") && (
          <div className={s.floorActions}>
            {f.actions
              .filter((a) => a.key === "enable" && a.project)
              .map((a) => (
                <TurnOn key={a.project} project={a.project!}>
                  {a.label}
                </TurnOn>
              ))}
          </div>
        )}
      </div>
      {census && !project && <CensusStrip census={census} className={s.census} />}
      <div className={s.status}>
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
        <Budget />
      </div>
      {/* The factory's own causes are said here in full; a line's are on its row below, so here
          they are only the lines they name (#81). On a line's page every cause is that line's. */}
      {project ? (
        <AlsoCauses also={f?.also} more={f?.also_more} className={s.also} />
      ) : (
        <>
          <FactoryCauses also={f?.also} className={s.also} />
          <OnTheirLines also={f?.also} className={s.onLines} />
          <MoreCauses more={f?.also_more} className={s.onLines} />
        </>
      )}
    </section>
  );
}
