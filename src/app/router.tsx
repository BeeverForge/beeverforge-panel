// The panel's addresses. Every page of one line lives under `/p/<project>`. The default panel's
// own paths keep working (`/p/<project>/card/<ref>` and friends open the board, or for a product
// credential its product room, and the earlier `/logs/<project>` and `/product/<project>` redirect
// into the line), so a link anybody kept still lands.
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, redirect } from "@tanstack/react-router";
import { Shell } from "./Shell";
import { NotFound } from "./NotFound";
import { LineLayout } from "./LineLayout";
import { BoardLanding, CostsLanding } from "./LineLanding";
import { LinkLanding } from "./LinkLanding";
import { requirementsSearch } from "../features/requirements/requirements";
import { tasksSearch } from "../features/tasks/search";

const root = createRootRoute({ component: Shell, notFoundComponent: NotFound });

// LOADED ON DEMAND, as every other page is (#205). The floor and the motion it animates with came
// to about 17 KiB gzip of the initial JavaScript, which left the 165 KiB budget no room; a page
// that opens on another address never needs it, and `/` fetches it right after the entry.
const floor = createRoute({
  getParentRoute: () => root,
  path: "/",
  component: lazyRouteComponent(() => import("../features/floor/FloorPage"), "FloorPage"),
});

const line = createRoute({ getParentRoute: () => root, path: "/p/$project", component: LineLayout });
const lineHome = createRoute({
  getParentRoute: () => line,
  path: "/",
  component: lazyRouteComponent(() => import("../features/line/LinePage"), "LinePage"),
});

type BoardSearch = { card?: string; pr?: string; preview?: boolean; create?: boolean };
const boardSearch = (s: Record<string, unknown>): BoardSearch => ({
  card: typeof s.card === "string" || typeof s.card === "number" ? String(s.card) : undefined,
  pr: typeof s.pr === "string" || typeof s.pr === "number" ? String(s.pr) : undefined,
  preview: s.preview === true || s.preview === "1" || s.preview === "true" ? true : undefined,
  // `?create=1` reaches this as a number: the router reads each value as JSON first.
  create: s.create === true || s.create === 1 || s.create === "1" || s.create === "true" ? true : undefined,
});

const projectBoard = createRoute({
  getParentRoute: () => line,
  path: "board",
  validateSearch: boardSearch,
  component: lazyRouteComponent(() => import("../features/board/BoardPage"), "BoardPage"),
});
// Not redirected before loading, as the other old addresses are: where these open depends on who
// follows them, which is known only once the page has asked (`LinkLanding`, #248).
const oldCard = createRoute({ getParentRoute: () => line, path: "card/$ref", component: () => <LinkLanding kind="card" /> });
const oldPr = createRoute({ getParentRoute: () => line, path: "pr/$ref", component: () => <LinkLanding kind="pr" /> });
const oldPreview = createRoute({ getParentRoute: () => line, path: "preview/$ref", component: () => <LinkLanding kind="preview" /> });

const lineLogs = createRoute({
  getParentRoute: () => line,
  path: "logs",
  staticData: { outlivesItsLine: true },
  component: lazyRouteComponent(() => import("../features/logs/LogsPage"), "LogsPage"),
});
const lineRun = createRoute({
  getParentRoute: () => line,
  path: "logs/$issue",
  staticData: { outlivesItsLine: true },
  component: lazyRouteComponent(() => import("../features/logs/LogsPage"), "LogsPage"),
});
const lineCosts = createRoute({
  getParentRoute: () => line,
  path: "costs",
  staticData: { outlivesItsLine: true },
  component: lazyRouteComponent(() => import("../features/costs/CostsPage"), "CostsPage"),
});
// UNDER THE COSTS' ADDRESS, so the top bar marks the page the numbers were read on: the tasks
// behind them (#19).
const lineTasks = createRoute({
  getParentRoute: () => line,
  path: "costs/tasks",
  validateSearch: tasksSearch,
  component: lazyRouteComponent(() => import("../features/tasks/TasksPage"), "TasksPage"),
});
const lineTask = createRoute({
  getParentRoute: () => line,
  path: "costs/tasks/$ref",
  validateSearch: tasksSearch,
  component: lazyRouteComponent(() => import("../features/tasks/TaskPage"), "TaskPage"),
});
/** The card a link opened the room on, and whether it asked to walk into its preview (#248). */
type ProductSearch = { card?: string; preview?: boolean };
const productSearch = (s: Record<string, unknown>): ProductSearch => ({
  card: typeof s.card === "string" || typeof s.card === "number" ? String(s.card) : undefined,
  preview: s.preview === true || s.preview === "1" || s.preview === "true" ? true : undefined,
});

const lineProduct = createRoute({
  getParentRoute: () => line,
  path: "product",
  validateSearch: productSearch,
  component: lazyRouteComponent(() => import("../features/product/ProductPage"), "ProductRoute"),
});
// UNDER THE PRODUCT'S ADDRESS, so the top bar marks the room and a product credential, which
// may open the product's addresses only, opens it too (`isProductAddress`).
const lineRequirements = createRoute({
  getParentRoute: () => line,
  path: "product/requirements",
  validateSearch: requirementsSearch,
  component: lazyRouteComponent(() => import("../features/requirements/RequirementsPage"), "RequirementsPage"),
});

const board = createRoute({ getParentRoute: () => root, path: "/board", component: BoardLanding });

const logs = createRoute({
  getParentRoute: () => root,
  path: "/logs",
  component: lazyRouteComponent(() => import("../features/logs/LogsPage"), "LogsPage"),
});
const oldLogs = createRoute({
  getParentRoute: () => root,
  path: "/logs/$project",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/p/$project/logs", params: { project: params.project } });
  },
});
const oldRun = createRoute({
  getParentRoute: () => root,
  path: "/logs/$project/$issue",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/p/$project/logs/$issue", params: { project: params.project, issue: params.issue } });
  },
});

const costs = createRoute({
  getParentRoute: () => root,
  path: "/costs",
  validateSearch: (s: Record<string, unknown>): { project?: string } => ({ project: typeof s.project === "string" ? s.project : undefined }),
  beforeLoad: ({ search }) => {
    if (search.project) throw redirect({ to: "/p/$project/costs", params: { project: search.project } });
  },
  component: CostsLanding,
});

const product = createRoute({
  getParentRoute: () => root,
  path: "/product",
  component: lazyRouteComponent(() => import("../features/product/ProductPage"), "ProductIndex"),
});
const oldProduct = createRoute({
  getParentRoute: () => root,
  path: "/product/$project",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/p/$project/product", params: { project: params.project } });
  },
});

export const routeTree = root.addChildren([
  floor,
  line.addChildren([lineHome, projectBoard, oldCard, oldPr, oldPreview, lineLogs, lineRun, lineCosts, lineTasks, lineTask, lineProduct, lineRequirements]),
  board,
  logs,
  oldLogs,
  oldRun,
  costs,
  product,
  oldProduct,
]);

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultPreloadDelay: 80,
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface StaticDataRouteOption {
    /** The page reads what is kept on disk, so it opens for a name no longer registered. */
    outlivesItsLine?: boolean;
  }
}
