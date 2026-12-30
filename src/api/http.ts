// One door to the API. A refusal is never an answer: any non-2xx rejects with the server's own
// sentence, its status and its parsed body, so a caller that prints `error.message` prints the
// remedy (the default panel learned this in #181). A request nobody answers is given up here (#344).
import { limitOf, spoken, type Limit } from "./limits";
import { refusedWith } from "./offers";

const TOKEN_KEY = "beeverforge_token";

const tokenCookie = () =>
  location.protocol === "https:" ? "__Host-beeverforge_token" : "beeverforge_token";

/** The value of each credential cookie this page can see, as it is written. */
const credentialCookies = (): string[] => {
  const name = tokenCookie();
  return document.cookie
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c.startsWith(`${name}=`))
    .map((c) => c.slice(name.length + 1));
};

/** One credential cookie or none: two (a sibling host planted one) is treated as none. */
function cookieToken(): string {
  const all = credentialCookies();
  return all.length === 1 ? decodeURIComponent(all[0]!) : "";
}

/** Whether a cookie holds this token as it is: every character one may have (RFC 6265), but for `%`, which
 *  `cookieToken` would decode. */
const cookieHolds = (value: string) => /^[\x21\x23\x24\x26-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]+$/.test(value);

/** The credential as its cookie is written. The API compares a cookie's value as it arrived and decodes
 *  nothing: encoded, a token with `+`, `/` or `=` in it (base64) was refused by every stream. One a cookie
 *  cannot hold is still encoded, for this page to read back; the API takes that one in a header alone. */
const asCookie = (value: string) => (cookieHolds(value) ? value : encodeURIComponent(value));

export function token(): string {
  return cookieToken() || localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(value: string) {
  localStorage.setItem(TOKEN_KEY, value);
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${tokenCookie()}=${asCookie(value)}; path=/; SameSite=Strict; max-age=2592000${secure}`;
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
  // A browser takes a `__Host-` cookie, the one that deletes it included, only with Secure: without
  // it the deletion was refused over TLS, and the credential a 401 dropped stayed (#13).
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${tokenCookie()}=; path=/; SameSite=Strict; max-age=0${secure}`;
}

/** Streams carry only the cookie, reads may carry storage: on load and before the floor's socket opens, a
 *  stored token with no cookie is written back so both use the one credential. So is one whose cookie an
 *  older page wrote in the form the API does not read. */
export function adoptStoredToken() {
  const stored = localStorage.getItem(TOKEN_KEY);
  if (!stored) return;
  const held = cookieToken();
  if (!held || (held === stored && credentialCookies()[0] !== asCookie(stored))) setToken(stored);
}

/** Whether there is a credential, and its cookie is written as the API reads one. */
export const cookieCarries = () => cookieHolds(token());

/** THE ONE ADDRESS THAT MAY NAME THE CREDENTIAL. Every hop writes an address in its log, and as a rule
 *  neither a header nor a cookie, so nothing calls this before the server has refused the cookie and taken
 *  the same credential in a header (`live/gate.ts::cookieRefused`).
 *  `scripts/no-credential-in-an-address.test.ts` fails for any other. */
export function nameCredentialIn(address: URL) {
  address.searchParams.set("token", token());
}

/** A browser nobody identified still gets its own product conversation, keyed by this cookie. */
export function ensureVisitor() {
  if (/(?:^|;\s*)beeverforge_visitor=/.test(document.cookie)) return;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  document.cookie = `beeverforge_visitor=${id}; path=/; SameSite=Lax; max-age=31536000`;
}

export class Refusal extends Error {
  readonly status: number;
  readonly body: unknown;
  /** Whether the server gave a sentence, and this is it. */
  readonly spoke: boolean;
  constructor(status: number, body: unknown) {
    const said =
      body && typeof body === "object"
        ? ((body as { detail?: unknown; message?: unknown }).detail ??
          (body as { message?: unknown }).message)
        : "";
    const spoke = typeof said === "string" && said !== "";
    super(spoke ? refusedWith(said) : `the API answered ${status}`);
    this.spoke = spoke;
    this.name = "Refusal";
    this.status = status;
    this.body = body;
  }
}

/** A gateway in front of the API (the panel's image, a proxy, a load balancer) answering for an API
 *  that did not: 502, 503 and 504 are not a verdict on the request, and asking again a moment later
 *  usually works (#62). The API's own 503 and 502 land here too: asking again is harmless for a
 *  read, and the sentence they carry is shown from the first answer, not only at the last. */
export const isGatewayFailure = (error: unknown): error is Refusal =>
  error instanceof Refusal && (error.status === 502 || error.status === 503 || error.status === 504);

/** No answer came: the connection failed, or none arrived in time (`Unanswered`). For an action that
 *  says nothing of what became of it (#344): the server may have done it, so the sentence says that
 *  is not known, wherever a page prints it. `why` is what happened alone. */
export class Unreachable extends Error {
  readonly why: string;
  constructor(cause: unknown, action = false, why = "the panel could not reach its API") {
    super(action ? `it is not known whether this was done: ${why}` : `${why} — check that the deployment is running`);
    this.name = "Unreachable";
    this.why = why;
    this.cause = cause;
  }
}

/** Given up after the time the panel gives this request (`limits.ts`). Never the page's own cancel,
 *  which stays an AbortError and is said to nobody. */
export class Unanswered extends Unreachable {
  /** How many times a read is asked again by itself; 0 for an action. */
  readonly again: number;
  constructor(cause: unknown, limit: Limit) {
    super(cause, !limit.reads, `the API did not answer in ${spoken(limit.ms)}`);
    this.name = "Unanswered";
    if (limit.reads) this.message = `${this.why}: check that the deployment is running`;
    this.again = limit.again;
  }
}

/** Whether an action ended with no answer from the API, so nobody knows if it was done. A 504 is a hop in
 *  front of the API saying the same: the API itself never answers one. */
export const noAnswer = (error: unknown): error is Unreachable | Refusal => error instanceof Unreachable || (error instanceof Refusal && error.status === 504);

type AuthEvent =
  | { kind: "needs-token" }
  | { kind: "login"; url: string }
  /** The server refused what this person may not do. `project` is the one an act was about, "" for an act
   *  about none; a read names none. */
  | { kind: "forbidden"; project?: string };
type AuthListener = (event: AuthEvent) => void;
const authListeners = new Set<AuthListener>();
const tell = (event: AuthEvent) => {
  for (const fn of authListeners) fn(event);
};
export const onAuth = (fn: AuthListener) => {
  authListeners.add(fn);
  return () => void authListeners.delete(fn);
};

/** What the core's policy refuses a person with, by the word a program branches on (`data.reason`,
 *  `actions/base.py` at `contract/core-ref`). Never shown. */
const OF_THE_PERSON = new Set<unknown>(["not_role", "not_admin", "out_of_scope", "not_the_installations"]);

/** Whether the server refused this for who the person is, and not for what was asked or when. The routes
 *  that are not `/api/act` send their sentence with no word (`_raise_unless_ok`), so a 403 says it alone. */
export const mayNot = (e: unknown): e is Refusal =>
  e instanceof Refusal && (e.status === 403 || OF_THE_PERSON.has((e.body as { data?: { reason?: unknown } | null } | null)?.data?.reason));

/** What an act was about, "" where it was on no project. */
export interface About {
  project: string;
}

/** `refusal`, once whoever asks again what the person may do is told of it (`refusalReread.ts`). A password that
 *  was not accepted is told of as well: its 403 is the same as the one for a right that was taken away, and to
 *  ask once more costs less than an offer that stays. */
export function told(refusal: Refusal, about?: About): Refusal {
  if (mayNot(refusal)) tell({ kind: "forbidden", project: about?.project });
  return refusal;
}

/** A message the conversation's socket refused. Its `ack` gives the sentence and not the reason
 *  (`product_chat.py::_say`), so it is told of as one that may be for who the person is. */
export const refusedOnSocket = (project: string) => tell({ kind: "forbidden", project });

export function authHeaders(): Record<string, string> {
  const t = token();
  return t ? { authorization: `Bearer ${t}` } : {};
}

/** A path segment, encoded: project names and refs reach the server exactly as written. */
export const seg = (value: string | number) => encodeURIComponent(String(value));

/** `ask`, given up after its limit with no answer (#344). One signal for both ways a request ends early,
 *  the page's cancel and the limit, joined by hand: `AbortSignal.any` is missing in Chrome before 116 and
 *  Safari before 17.4, where calling it kept the page from ever opening (#45). Giving up ends the
 *  request in this browser alone: an action the server has begun goes on. */
async function withinLimit<T>(limit: Limit, dropped: AbortSignal | null | undefined, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const asked = new AbortController();
  const cancel = () => asked.abort(dropped?.reason);
  if (dropped?.aborted) cancel();
  dropped?.addEventListener("abort", cancel);
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    asked.abort(new DOMException("the API did not answer in time", "TimeoutError"));
  }, limit.ms);
  try {
    return await ask(asked.signal);
  } catch (e) {
    if (late) throw new Unanswered(e, limit);
    if ((e as Error).name === "AbortError") throw e;
    throw new Unreachable(e, !limit.reads);
  } finally {
    clearTimeout(timer);
    dropped?.removeEventListener("abort", cancel);
  }
}

export async function request<T>(path: string, init: RequestInit = {}, about?: About): Promise<T> {
  const [res, text] = await withinLimit(limitOf(path, init.method), init.signal, async (signal) => {
    const answer = await fetch(path, {
      ...init,
      signal,
      headers: { accept: "application/json", ...authHeaders(), ...(init.headers ?? {}) },
    });
    return [answer, await answer.text()] as const;
  });
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (res.status === 401) {
    const login = (body as { login?: string } | null)?.login;
    if (login) clearToken();
    tell(login ? { kind: "login", url: login } : { kind: "needs-token" });
  }
  if (!res.ok) throw told(new Refusal(res.status, body), about);
  return body as T;
}

export const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });

/** A file's answer, for a page that draws or saves its bytes. The limit is on the answer beginning: from
 *  there the file is on its way, and is not cut however long it takes. */
export const getFile = (path: string) => withinLimit(limitOf(path), null, (signal) => fetch(path, { headers: authHeaders(), signal }));

/** What the server answers at `path` to this browser's cookies alone, with no header. */
export const statusByCookie = (path: string) => withinLimit(limitOf(path), null, async (signal) => (await fetch(path, { cache: "no-store", signal })).status);

/** A read a page makes outside the query client, asked again when nobody answered, as the client does. */
export async function askedAgain<T>(read: () => Promise<T>): Promise<T> {
  for (let asked = 0; ; asked++) {
    try {
      return await read();
    } catch (e) {
      if (!(e instanceof Unanswered) || asked >= e.again) throw e;
    }
  }
}

/** `about` is asked of every caller, so that no act forgets it: undefined for one that only reads. */
export const post = <T>(path: string, body: unknown, about: About | undefined) =>
  request<T>(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    about,
  );
