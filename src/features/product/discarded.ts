// The files discarded from a conversation while this page was open. The thread reads them as
// discarded at once, where the server's history would say it only when it is read again.
import { create } from "zustand";

interface DiscardedState {
  keys: Set<string>;
  add: (key: string) => void;
}

/** One file of one conversation: a file's id is its content's hash, so the same file sent in two
 *  conversations is two of these. */
export const discardedKey = (at: { project: string; room: boolean; session: string }, id: string) => `${at.project}|${at.room ? "#room" : at.session}|${id}`;

export const useDiscarded = create<DiscardedState>((set) => ({
  keys: new Set(),
  add: (key) => set((st) => ({ keys: new Set(st.keys).add(key) })),
}));
