// The way into the product role from a project's other pages (#96): a button in the top bar that
// opens the same conversation in a drawer, following the page's project. Closed, it costs one read
// (what waits for the person, which the button's dot says) and no socket.
import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { act } from "../api/actions";
import { Icon } from "../ui/Icon";
import s from "./shell.module.css";

const DockDrawer = lazy(() => import("../features/product/DockDrawer"));

export function ProductDock({ project }: { project: string }) {
  const [open, setOpen] = useState(false);
  // The room's own read of what waits, under its own key: one request serves both.
  const agenda = useQuery({
    queryKey: ["product-act", "product_agenda", project, {}],
    queryFn: () => act("product_agenda", { project }),
    staleTime: 10_000,
  });
  const items = (agenda.data?.data as { items?: unknown[] } | undefined)?.items;
  const waiting = Array.isArray(items) ? items.length : 0;
  // What waits that could not be read is not "nothing waits", as the room says.
  const unread = agenda.isError || (agenda.isSuccess && !Array.isArray(items));
  return (
    <>
      <button
        type="button"
        className={`${s.nav} ${s.dock}`}
        aria-haspopup="dialog"
        aria-label={`Ask the product${waiting ? `, ${waiting} waiting` : unread ? ", what waits could not be read" : ""}`}
        onClick={() => setOpen(true)}
      >
        <Icon name="product" size={15} />
        <span className={s.dockWord}>Ask the product</span>
        {unread ? <Icon name="alert" size={13} /> : <i className={s.dockDot} data-waiting={waiting > 0 || undefined} aria-hidden="true" />}
      </button>
      {open && (
        <Suspense fallback={null}>
          <DockDrawer project={project} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
