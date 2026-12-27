// The top bar inside a line: which line this is, every other one a keystroke away, and the line's
// pages. Where they do not fit side by side, the pages are a list under the current one's name.
import { lazy, Suspense } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useScope } from "../api/scope";
import { useFloor, useProjects } from "../live/useLiveQueries";
import { Dot, Note, Skeleton } from "../ui/Button";
import { Drop } from "../ui/Drop";
import { Icon } from "../ui/Icon";
import { isProductPage, LINE_PAGES, linePage, linePageOf, mayHaveProduct, samePageOn, type LinePage } from "./lines";
import { useProducts } from "./useProducts";
import { toneOfVerdict } from "./tone";
import s from "./linebar.module.css";

const LinePicker = lazy(() => import("./LinePicker"));

export function LineBar({ line, path, productOnly }: { line: string; path: string; productOnly: boolean }) {
  const page = linePageOf(path);
  const scope = useScope();
  // A credential refused the product area is offered no product room, and the list of the lines
  // that have one is not asked for it, nor before the credential is known (#249).
  const products = useProducts(scope.known && !scope.noProduct);
  // A product credential is refused the floor, so its lines carry no word and are its products;
  // neither the floor nor its list is asked for it, nor before the credential is known (#247).
  const asked = scope.floor;
  const floor = useFloor("", asked);
  // Who this is could not be read (#456): the board, which a floor and a product credential both read,
  // and the page the address names. The others are neither offered nor refused on a guess; the page says why.
  const offered = LINE_PAGES.filter((p) =>
    scope.unread
      ? p.page === "board" || p.page === page
      : isProductPage(p.page)
      ? !scope.noProduct && (productOnly || isProductPage(page) || mayHaveProduct(line, products.names))
      : !productOnly || p.page === "board",
  );
  const current = page ? linePage(page) : undefined;
  const projects = useProjects(asked);
  const lines = productOnly ? products.names : projects.data?.map((p) => p.name ?? "").filter(Boolean);
  // With nowhere else to go there is nothing to choose: the name alone says where this is.
  const alone = lines?.length === 1 && lines[0] === line;
  const name = (
    <>
      <Dot tone={toneOfVerdict(floor.data?.per_project?.[line])} />
      <span className={s.pickerName}>{line}</span>
    </>
  );
  return (
    <div className={s.bar}>
      <Icon name="chevronRight" size={14} className={s.crumb} />
      {alone ? (
        <span className={`${s.picker} ${s.alone}`}>{name}</span>
      ) : (
        <Drop
          label="Choose a line"
          width={340}
          trigger={
            <button type="button" className={s.picker} aria-label={`${line} — choose another line`}>
              {name}
              <Icon name="chevronDown" size={13} />
            </button>
          }
        >
          {(close) => <Lines current={line} page={page} productOnly={productOnly} close={close} />}
        </Drop>
      )}
      <span className={s.rule} aria-hidden="true" />
      <nav className={s.tabs} aria-label={`Pages of ${line}`}>
        {offered.map((p) => (
          <PageLink key={p.page} line={line} page={p.page} className={s.tab} />
        ))}
      </nav>
      <Drop
        label={`Pages of ${line}`}
        width={220}
        trigger={
          <button type="button" className={s.pages} data-page={current?.page} aria-label={`${current?.label ?? "Pages"} — choose another page`}>
            {current && <Icon name={current.icon} size={14} />}
            <span>{current?.label ?? "Pages"}</span>
            <Icon name="chevronDown" size={13} />
          </button>
        }
      >
        {(close) => (
          <nav className={s.menu} aria-label={`Pages of ${line}`}>
            {offered.map((p) => (
              <PageLink key={p.page} line={line} page={p.page} className={s.menuItem} onClick={close} />
            ))}
          </nav>
        )}
      </Drop>
    </div>
  );
}

function PageLink({ line, page, className, onClick }: { line: string; page: LinePage; className?: string; onClick?: () => void }) {
  const p = linePage(page);
  return (
    // Exact for the pages another lies under: the requirements are not the product room, which
    // would otherwise be marked current beside them.
    <Link to={p.to} params={{ project: line }} className={className} onClick={onClick} activeOptions={{ exact: page === "line" || page === "product", includeSearch: false }} activeProps={{ "aria-current": "page" }}>
      <Icon name={p.icon} size={15} />
      <span>{p.label}</span>
    </Link>
  );
}

/** The picker's list: the floor's lines, or the product's for a credential that may read only those. */
function Lines({ current, page, productOnly, close }: { current: string; page: LinePage | undefined; productOnly: boolean; close: () => void }) {
  const navigate = useNavigate();
  const scope = useScope();
  const asked = scope.floor;
  const projects = useProjects(asked);
  const products = useProducts(scope.known && !scope.noProduct);
  const floor = useFloor("", asked);
  const read = productOnly ? products.read : projects;
  const names = productOnly ? products.names : projects.data?.map((p) => p.name ?? "").filter(Boolean);
  if (scope.unread) {
    return (
      <div className={s.unread}>
        <Note tone="alarm">The lines are not asked for - who you are could not be read.</Note>
      </div>
    );
  }
  if (!names) {
    return read.isError ? (
      <div className={s.unread}>
        <Note tone="alarm">The lines could not be read — {read.error.message}</Note>
      </div>
    ) : (
      <Reading />
    );
  }
  const pick = (line: string) => {
    close();
    if (line === current) return;
    // From the refusal of a product room, the next line opens on its own page, not on another refusal.
    void navigate({ to: linePage(scope.noProduct && page === "product" ? "line" : samePageOn(page, line, products.names)).to, params: { project: line } });
  };
  return (
    <Suspense fallback={<Reading />}>
      <LinePicker current={current} lines={names.map((name) => ({ name, verdict: floor.data?.per_project?.[name] }))} onPick={pick} />
    </Suspense>
  );
}

function Reading() {
  return (
    <div className={s.unread}>
      <Skeleton w="100%" h={32} />
      <Skeleton w="70%" h={14} style={{ marginTop: 12 }} />
    </div>
  );
}
