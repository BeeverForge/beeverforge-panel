// The tech lead's narration — picked up, opened a pull request, merged, deployed, stopped — said
// once each, as it happens. What was said before this page opened is history, not news.
import { useEffect, useRef } from "react";
import { useCoordinator } from "../live/useLiveQueries";
import { toast } from "../ui/toast";
import { newsOf, toneOf, type Marks } from "./news";

/** `clock` is whether the feed is also read on a clock (`useCoordinator`). The product room says no: its page reads
 *  nothing on a clock while its streams are up, and what the engine stream moves still asks again. */
export function Narration({ clock = true }: { clock?: boolean }) {
  const coordinator = useCoordinator(clock);
  const marks = useRef<Marks | null>(null);
  useEffect(() => {
    const list = coordinator.data;
    if (!list) return;
    const { marks: next, fresh } = newsOf(list, marks.current);
    marks.current = next;
    for (const m of fresh) toast[toneOf(m)](m.project ?? "The factory", m.text ?? "");
  }, [coordinator.data]);
  return null;
}
