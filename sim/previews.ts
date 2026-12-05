// A change's preview (ADR-0050): started from a card, built, served, and taken down. Simulated in
// full, because a real one needs a container runtime the rig does not run.
import { Refused, type Factory } from "./factory.ts";

export const PREVIEW_VERBS = ["start", "stop", "rebuild", "own_shape"] as const;
export type PreviewVerb = (typeof PREVIEW_VERBS)[number];

interface Preview {
  state: "starting" | "live" | "failed" | "ended";
  startedAt: number;
  liveAt: number;
}

export class Previews {
  private held = new Map<string, Preview>();
  constructor(private factory: Factory) {}

  private key(project: string, unit: string) {
    return `${project}#${unit.replace(/^#/, "")}`;
  }

  /** The job whose card has this preview unit. The core offers a job's preview under
   *  `card_of(ticket.id)` (beeverforge-oss `beeverforge/preview/__init__.py:90-94`, `preview/demand.py:181`):
   *  the trailing number of the ticket id, so `PROJ-12` and `owner/repo#3` are units 12 and 3. */
  jobOf(project: string, unit: string) {
    const u = unit.replace(/^#/, "");
    const exact = this.factory.latest(project, u);
    if (exact) return exact;
    for (let i = this.factory.jobs.length - 1; i >= 0; i--) {
      const j = this.factory.jobs[i]!;
      if (j.project === project && /^\d+$/.test(u) && /(\d+)$/.exec(j.issue)?.[1] === u) return j;
    }
    return undefined;
  }

  read(project: string, unit: string) {
    const p = this.held.get(this.key(project, unit));
    const job = this.jobOf(project, unit);
    const hasChange = Boolean(job?.prNumber);
    const base = {
      unit,
      who: "",
      started_by: "",
      images: {},
      stale: [],
      missing: [],
      base_moved: {},
      notes: [],
      can_allow_shape: false,
      own_shape: "",
      shape_from: "base",
      log_dir: "",
      proposal_url: "",
    };
    if (!p) {
      return {
        ...base,
        live: false,
        state: "",
        starting: "Building the change and starting its services",
        headline: hasChange ? "No preview of this change is running" : "There is no change to preview yet",
        why: hasChange ? "" : "a preview runs the pull request a job opened, and this card has none yet",
        services: [],
        can_start: hasChange,
      };
    }
    if (p.state === "starting" && Date.now() >= p.liveAt) p.state = "live";
    const live = p.state === "live";
    const slug = `${project}--${unit.replace(/^#/, "")}`;
    return {
      ...base,
      live,
      state: p.state,
      starting: "Building the change and starting its services",
      headline: live ? "The change is running — try it before it goes in" : p.state === "starting" ? "Building the change and starting its services" : "The preview was taken down; its logs are kept",
      why: "",
      started_by: "you",
      started_at: Math.floor(p.startedAt / 1000),
      expires_at: Math.floor((p.startedAt + 4 * 3_600_000) / 1000),
      services: live
        ? [
            { name: "web", url: `http://web--${slug}.preview.localhost`, health: "healthy", from_change: true },
            { name: "api", url: `http://api--${slug}.preview.localhost`, health: "healthy", from_change: true },
            { name: "postgres", url: "", health: "healthy", from_change: false },
          ]
        : [],
      can_start: p.state === "ended" || p.state === "failed",
    };
  }

  act(project: string, unit: string, verb: PreviewVerb) {
    const k = this.key(project, unit);
    const now = Date.now();
    switch (verb) {
      case "start":
      case "rebuild":
        this.held.set(k, { state: "starting", startedAt: now, liveAt: now + 9000 });
        return { state: "starting", message: verb === "start" ? "starting the preview" : "building it again from the pull request's head" };
      case "stop": {
        const p = this.held.get(k);
        if (!p) throw new Refused(409, "no preview of this card is running");
        p.state = "ended";
        return { state: "ended", message: "taken down — its logs are kept" };
      }
      case "own_shape":
        return { state: String(this.read(project, unit).state ?? ""), message: "this change's own shape is allowed for its next start" };
    }
  }
}
