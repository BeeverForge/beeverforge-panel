// What a message to the product role says about the page it was written on (#96, E88): the core's
// `pageContext` (`panel.html`, tests/test_the_panel_is_a_chat.py), read from the panel's addresses.
// The role is handed what the person is looking at, so "why did this stop?" asked on a card is about
// that card. Two rules come from the server:
//  - a card is named only when it is this chat's project's: the server refuses a card of another
//    project, so naming one would have the message refused instead of answered;
//  - a pull request is named by its page alone; the core's page sends no number with it.
export interface Where {
  pathname: string;
  /** The address's query, as the router parsed it. */
  search?: Record<string, unknown>;
}

export type PageContext = { page: string; project?: string; card?: string };

const PRODUCT_ROOM = /^\/(p\/[^/]+\/)?product(\/|$)/;
const LOGS = /^\/(p\/[^/]+\/)?logs(\/|$)/;
const BOARD = /^\/(p\/[^/]+\/)?board\/?$/;
const LINE = /^\/p\/([^/]+)/;

const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The context of a message written at `where` to the chat of `project`'s product. */
export function pageContext(where: Where, project: string): PageContext {
  const { pathname, search = {} } = where;
  if (PRODUCT_ROOM.test(pathname)) return { page: "product", project };
  if (LOGS.test(pathname)) return { page: "logs" };
  const board = BOARD.test(pathname);
  const here = decoded(LINE.exec(pathname)?.[1] ?? "");
  if (here !== project) return { page: board ? "board" : here ? "project" : "index" };
  const card = search.card === undefined || search.card === null ? "" : String(search.card);
  if (board && card) return { page: "card", project, card };
  if (board && search.pr !== undefined && search.pr !== null && search.pr !== "") return { page: "pr", project };
  if (board) return { page: "board", project };
  return { page: "project", project };
}

/** The address the person is on as this moment's message is sent, read where it is sent from, so the
 *  conversation needs no router of its own. A query value is read as the router writes it: a number
 *  or a string, as JSON. */
export function addressNow(): Where {
  const search: Record<string, unknown> = {};
  for (const [key, raw] of new URLSearchParams(window.location.search)) {
    try {
      search[key] = JSON.parse(raw);
    } catch {
      search[key] = raw;
    }
  }
  return { pathname: window.location.pathname, search };
}
