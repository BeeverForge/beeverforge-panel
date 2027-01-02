// Find anything by typing: a line, any page of a line, a card on any board, or something to do.
import { Command } from "cmdk";
import * as D from "@radix-ui/react-dialog";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { rememberOpener, restoreFocus, type Opener } from "../ui/returnFocus";
import { keys, q } from "../api/queries";
import { useScope } from "../api/scope";
import { useMayOn } from "../api/useMay";
import { scanOffered, useJobsRead } from "../live/jobsRead";
import { laneOf } from "../live/lane";
import { useFloor, useProjects } from "../live/useLiveQueries";
import { Icon } from "../ui/Icon";
import { keepOpenForToasts } from "../ui/toastPlace";
import { useScan } from "../features/answer/useAnswer";
import { LINE_PAGES, linePage, mayHaveProduct } from "./lines";
import { useProducts } from "./useProducts";
import s from "./palette.module.css";

/** What the product owner's room was called before (#367): typed, it still finds the room. */
const FOUND_BY = ["product"];

export function CommandPalette({ open, onOpenChange, productOnly }: { open: boolean; onOpenChange: (o: boolean) => void; productOnly: boolean }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  // The lines and the jobs are the floor's: a product credential is offered its products alone,
  // and neither is asked for it (#247).
  const scope = useScope();
  const asked = scope.floor;
  const projects = useProjects(asked);
  // A credential refused the product area is offered no product room, and its list is not asked (#249).
  const products = useProducts(open && scope.known && !scope.noProduct);
  // Whether a line's product room, and so its requirements, may be offered. One answer for both: a
  // credential refused the product area is offered neither, though an unread list hides nothing.
  const offersRoom = (line: string) => !scope.noProduct && mayHaveProduct(line, products.names);
  const names = productOnly ? [] : (projects.data ?? []).map((p) => p.name ?? "").filter(Boolean);
  const boards = useQueries({ queries: names.map((n) => ({ ...q.board(n), enabled: open, staleTime: 15_000 })) });
  const scan = useScan();
  const jobsRead = useJobsRead(asked);
  // Each line's lane, as the server says it beside its verdict; a newest read that failed says none. Asked
  // while the box is open, as the offers are.
  const floor = useFloor("", asked && open);
  const laneSize = (line: string) => (floor.isError ? undefined : laneOf(floor.data?.per_project?.[line])?.size);
  // Only where a scan could start something: over a job list the engine answered, on a line whose lane has room.
  // And only where the server lets this person ask for one (#337): it is asked of those lines, once the box is open.
  const scannable = useMayOn(open ? names.filter((n) => scanOffered(jobsRead, n, false, laneSize(n))) : [], "scan");
  const [term, setTerm] = useState("");
  const opener = useRef<Opener | null>(null);

  const change = (next: boolean) => {
    if (!next) setTerm("");
    onOpenChange(next);
  };
  const go = (to: string) => {
    change(false);
    void navigate({ to });
  };
  const at = (line: string, path = "") => go(`/p/${encodeURIComponent(line)}${path}`);

  return (
    <D.Root open={open} onOpenChange={change}>
      <D.Portal>
        <D.Overlay className={s.scrim} />
        <D.Content
          className={s.box}
          aria-label="Find"
          onOpenAutoFocus={() => {
            opener.current = rememberOpener();
          }}
          onCloseAutoFocus={(e) => {
            const back = opener.current;
            opener.current = null;
            e.preventDefault();
            restoreFocus(back);
          }}
          onInteractOutside={keepOpenForToasts}
        >
          <D.Title className="sr-only">Find a card, a line, a page or an action</D.Title>
          <D.Description className="sr-only">Type to filter; Enter opens the highlighted result.</D.Description>
          <Command label="Find" loop>
            <div className={s.inputRow}>
              <Icon name="search" size={15} />
              <Command.Input className={s.input} placeholder="Find a card, a project or an action…" value={term} onValueChange={setTerm} />
            </div>
            <Command.List className={s.list}>
              <Command.Empty className={s.empty}>{scope.unread ? "Nothing is looked for: who you are could not be read." : 'Nothing matches. Card numbers work too: try “#3”.'}</Command.Empty>
              {/* Neither the floor nor the products are offered on a guess (#456): only the way to ask again, which the page behind shows being asked. */}
              {scope.unread && (
                <Command.Item
                  className={s.item}
                  onSelect={() => {
                    change(false);
                    void client.refetchQueries({ queryKey: keys.whoami });
                  }}
                >
                  <Icon name="refresh" size={14} /> Read who you are again
                </Command.Item>
              )}
              {!productOnly && !scope.unread && (
                <Command.Group heading="Pages" className={s.group}>
                  <Command.Item className={s.item} onSelect={() => go("/")}>
                    <Icon name="board" size={14} /> The floor
                  </Command.Item>
                  <Command.Item className={s.item} keywords={["logs"]} onSelect={() => go("/logs")}>
                    <Icon name="logs" size={14} /> All runs
                  </Command.Item>
                </Command.Group>
              )}
              <Command.Group heading="Lines" className={s.group}>
                {names.map((n) => (
                  <Command.Item key={n} className={s.item} value={`line ${n}`} onSelect={() => at(n)}>
                    <Icon name="chevronRight" size={14} /> {n}
                  </Command.Item>
                ))}
                {/* A line's other pages are offered once something is typed: unasked, they would bury the lines. */}
                {term.trim() &&
                  names.flatMap((n) =>
                    // The requirements are offered below, wherever the room is, at their own address.
                    LINE_PAGES.filter((p) => p.page !== "line" && p.page !== "requirements" && (p.page !== "product" || offersRoom(n))).map((p) => (
                      <Command.Item key={`${n} ${p.page}`} className={s.item} value={`${n} ${p.label}`} keywords={p.page === "product" ? FOUND_BY : undefined} onSelect={() => at(n, `/${p.page}`)}>
                        <Icon name={p.icon} size={14} /> {n} · {p.label}
                      </Command.Item>
                    )),
                  )}
                {productOnly &&
                  (products.names ?? []).map((n) => (
                    <Command.Item key={n} className={s.item} value={`${n} ${linePage("product").label}`} keywords={FOUND_BY} onSelect={() => at(n, "/product")}>
                      <Icon name="product" size={14} /> {n} · {linePage("product").label}
                    </Command.Item>
                  ))}
                {/* The product's requirements, a page of the product's own, wherever its room is offered. */}
                {term.trim() &&
                  (productOnly ? (products.names ?? []) : names.filter(offersRoom)).map((n) => (
                    <Command.Item key={`${n} requirements`} className={s.item} value={`${n} Requirements`} onSelect={() => at(n, "/product/requirements")}>
                      <Icon name="requirements" size={14} /> {n} · Requirements
                    </Command.Item>
                  ))}
              </Command.Group>
              <Command.Group heading="Cards" className={s.group}>
                {boards.flatMap((b, i) =>
                  (b.data?.cards ?? []).map((c) => (
                    <Command.Item
                      key={`${names[i]}#${c.ref}`}
                      className={s.item}
                      value={`#${c.ref} ${c.title} ${names[i]}`}
                      onSelect={() => go(`/p/${encodeURIComponent(names[i]!)}/board?card=${encodeURIComponent(c.ref ?? "")}`)}
                    >
                      <span className={s.ref}>#{c.ref}</span>
                      <span className={s.cardTitle}>{c.title}</span>
                      <span className={s.meta}>
                        {names[i]} · {c.column}
                      </span>
                    </Command.Item>
                  )),
                )}
              </Command.Group>
              {scannable.length > 0 && (
                <Command.Group heading="Do" className={s.group}>
                  {scannable.map((n) => (
                    <Command.Item
                      key={`scan ${n}`}
                      className={s.item}
                      value={`scan to-do ${n}`}
                      onSelect={() => {
                        change(false);
                        scan.mutate(n);
                      }}
                    >
                      <Icon name="scan" size={14} /> Pick up the next card on {n} now
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
