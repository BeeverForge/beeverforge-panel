// Nothing is drawn until the server's words are read: the panel keeps no copy to fall back to.
import { useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Refusal } from "../api/http";
import { offersOf, OffersContext, sayUnknown, wordRefusals } from "../api/offers";
import { q } from "../api/queries";
import { WordsContext } from "../api/words";
import { Button } from "../ui/Button";
import { useServedLanguage } from "./language";
import { useServedTheme } from "./theme";
import s from "./gate.module.css";

const statusOf = (error: unknown) => (error instanceof Refusal ? error.status : 0);

export function WordsGate({ children }: { children: ReactNode }) {
  const read = useQuery({
    ...q.vocabulary(),
    // An API that is not up yet is asked again. A refusal is its answer until somebody signs in or
    // upgrades, and asking again would only reopen the sign-in over whoever closed it.
    refetchInterval: (query) => {
      const status = statusOf(query.state.error);
      return query.state.status === "error" && (status === 0 || status >= 500) ? 5000 : false;
    },
  });
  // Taken as soon as it is answered, which may be before the words are. Never asked from here: the panel's start
  // asks it, and each page (`enabled`).
  const me = useQuery({ ...q.whoami(), enabled: false }).data;
  useServedTheme(me !== undefined, me?.theme);
  useServedLanguage(me?.language);
  const words = read.data;
  const offered = useMemo(() => words && offersOf(words, me), [words, me]);
  useLayoutEffect(() => {
    if (words) sayUnknown(words, me);
    wordRefusals((text) => offered?.said(text) ?? text);
  }, [words, me, offered]);
  const brand = words?.brand;
  // Before the page's own title (`usePageTitle`), which is set in an effect and puts the page first.
  useLayoutEffect(() => {
    if (brand) document.title = brand;
  }, [brand]);

  // A read with nothing yet forgets its error as it starts again: the page keeps saying why while
  // it asks, rather than blinking back to "opening" every few seconds.
  // A gateway's failure is asked again before it is an error (#62): while it is, `failureReason`
  // is what the gateway said, and it is said at once rather than after the last try.
  const failing = read.error ?? read.failureReason;
  const [last, setLast] = useState<Error | null>(null);
  if (failing && failing !== last) setLast(failing);
  const error = failing ?? last;

  if (words && offered)
    return (
      <WordsContext.Provider value={words}>
        <OffersContext.Provider value={offered}>{children}</OffersContext.Provider>
      </WordsContext.Provider>
    );

  const status = statusOf(error);
  const [title, said] = !error
    ? ["Opening the factory floor…", ""]
    : status === 401
      ? ["Sign in to see the factory", "This deployment asks for a credential."]
      : status === 404
        ? [
            "This server is older than the panel",
            "GET /api/v1/vocabulary answered 404, so the panel cannot read the server's words. Upgrade the server to the version this panel is built for, then reload.",
          ]
        : ["The panel could not read the server's words", error.message];
  return (
    <main className={s.gate}>
      <div role={error ? "alert" : "status"}>
        <h1>{title}</h1>
        {said && <p>{said}</p>}
      </div>
      {error && (
        <Button tier="primary" busy={read.isFetching} onClick={() => void read.refetch()}>
          {status === 401 ? "Sign in" : "Try again"}
        </Button>
      )}
    </main>
  );
}
