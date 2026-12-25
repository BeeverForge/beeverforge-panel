// Which cards of the synthetic world (stage/world/world.json) the simulator plays as delivered. The
// rig runs no job, so scripts/seed.ts writes a card of the world's Done to Backlog, and the
// simulator, which plays the factory, shows it in Done with a finished run behind it.
import { WORLD } from "../stage/world/world.ts";

const SHIPPED = new Set(WORLD.flatMap((p) => p.cards.filter((c) => c.column === "Done").map((c) => `${p.name}\u0000${c.title}`)));

export const isShipped = (project: string, title: string) => SHIPPED.has(`${project}\u0000${title}`);
