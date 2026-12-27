// What the person sent and the server has not confirmed, by conversation (#315). It outlives the
// conversation's component, so a message written while the connection was down is still there, and
// still goes, when the person comes back from another conversation. In memory alone, as a draft is:
// a reload loses it, and the offline row says to keep the page open.
import type { Turn } from "./productSocket";

export interface Unsent {
  turn: Turn;
  /** The frame as it was first made: sent again it carries the same id, and the core takes a message
   *  it already has as the same one (`runtime/temporal/conversation.py::admit`), so it is never said twice. */
  frame: string;
  /** The connection it was last sent on; null while it was never sent. */
  on: WebSocket | null;
}

const held = new Map<string, Unsent[]>();

export const conversationKey = (project: string, room: boolean, session: string) => `${project}:${room ? "#room" : session}`;

export const unsentIn = (key: string): readonly Unsent[] => held.get(key) ?? [];

/** The conversations that hold one, in the order each began to. */
export const unsentKeys = (): string[] => [...held.keys()];

export const holdUnsent = (key: string, message: Unsent) => void held.set(key, [...unsentIn(key), message]);

/** The server has answered for this one, whatever it said. */
export function settleUnsent(key: string, id: string) {
  const left = unsentIn(key).filter((m) => m.turn.id !== id);
  if (left.length) held.set(key, left);
  else held.delete(key);
}

export const forgetUnsent = (key: string) => void held.delete(key);

/** Makes a message another conversation's, because the person said so: it goes on that one's own
 *  connection, with the words it has there. */
export function moveUnsent(id: string, from: string, to: string, text: string) {
  const message = unsentIn(from).find((m) => m.turn.id === id);
  if (!message) return;
  settleUnsent(from, id);
  holdUnsent(to, { turn: { ...message.turn, text }, frame: JSON.stringify({ ...JSON.parse(message.frame), text }), on: null });
}
