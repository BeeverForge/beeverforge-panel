// The way into the product role from a project's other pages (#96): a button in the top bar that
// opens the same conversation in a drawer, following the page's project. Closed it reads nothing and
// holds no socket, as the core's page does: the conversation reads what waits when it opens. The
// bar's room is the line's name's first, so below 1280px the way in is an entry of the More menu
// (`MoreMenu`), which opens this same drawer.
import { lazy, Suspense } from "react";
import { Icon } from "../ui/Icon";
import s from "./shell.module.css";

const DockDrawer = lazy(() => import("../features/product/DockDrawer"));

export function ProductDock({ project, open, onOpen, onClose }: { project: string; open: boolean; onOpen: () => void; onClose: () => void }) {
  return (
    <>
      {/* `wide`: the bar keeps it only where it has room beyond the line's name (below 1280px it is
          in More). The name is the icon's own. */}
      <button type="button" className={`${s.iconBtn} ${s.dock} ${s.wide}`} aria-haspopup="dialog" aria-label="Ask the product" title="Ask the product" onClick={onOpen}>
        <Icon name="product" size={15} />
      </button>
      {open && (
        <Suspense fallback={null}>
          {/* Keyed by the project: the drawer follows the page's project, with that project's own
              conversation, not the previous one's. */}
          <DockDrawer key={project} project={project} onClose={onClose} />
        </Suspense>
      )}
    </>
  );
}
