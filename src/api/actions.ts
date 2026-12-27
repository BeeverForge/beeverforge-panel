// Every write the panel makes. Each one resolves to the server's own sentence; a refusal rejects
// with it (`Refusal`), so the screen shows what the server said rather than a guess.
import type { components } from "./generated/openapi";
import { post, Refusal, seg, told } from "./http";
import type { ActResult, ChannelAnswerResult, PreviewActionResult, ProdApprovalResult, ScanResult, SuggestionResult } from "./types";

/** `POST /api/act/{name}` — a catalogued action. A refusal is the action's whole outcome. `reads`: the row is one
 *  a page draws itself from, and a refusal of it names no project, as that of any read (`refusalReread.ts`). */
export async function act(name: string, params: Record<string, unknown>, { reads = false } = {}): Promise<ActResult> {
  const about = reads ? undefined : { project: typeof params.project === "string" ? params.project : "" };
  const out = await post<ActResult>(`/api/act/${seg(name)}`, { params }, about);
  if (out && out.ok === false) throw told(new Refusal(409, out), about);
  return out;
}

/** One of the answers the server offered at a merge gate, by its catalogued action. */
export const answerGate = (project: string, issue: string, answer: string, instruction?: string) =>
  act(answer, { project, issue, ...(instruction ? { instruction } : {}) });

/** A person's decision on a parked job: `resume` (with the option chosen) or `skip`. */
export const decide = (project: string, issue: string, action: "resume" | "skip", choice?: string) =>
  post<ActResult>(`/api/temporal/act/${seg(project)}/${seg(issue)}`, { action, ...(choice ? { choice } : {}) }, { project });

export const stopJob = (project: string, issue: string, reason: string) => act("stop", { project, issue, reason });

/** What a production approval is sent with. The core approves by the person signed in, who may have to
 *  prove it is them again (`proof`, their own password); a login and a password of the approver store
 *  are the older way, which it takes while its catalogue lists the two. Never one without the other. */
export type Approval = { version: string; comment: string } & (
  | { approver?: undefined; password?: undefined; proof?: string }
  | { approver: string; password: string; proof?: undefined }
);

export const approveRelease = (project: string, issue: string, body: Approval) =>
  post<ProdApprovalResult>(`/api/temporal/approve/${seg(project)}/${seg(issue)}`, body, { project });

export const scan = (project: string) => post<ScanResult>(`/api/projects/${seg(project)}/scan`, undefined, { project });

export const setPickup = (project: string, enabled: boolean) =>
  post<ActResult>(`/api/projects/${seg(project)}/enabled`, { enabled }, { project });

export const askTechLead = (project: string, question: string) => act("ask", { project, question });

export const answerQuestion = (project: string, token: string, answer: string) =>
  post<ChannelAnswerResult>(`/api/messages/${seg(project)}/answer`, { token, answer }, { project });

export const approveSuggestion = (project: string, token: string) =>
  post<SuggestionResult>(`/api/messages/${seg(project)}/suggestion`, { token }, { project });

/** A preview's row, by its route: `start`, `stop`, `rebuild`, or `own_shape`, which lets the unit
 *  run its change's own shape at the digest its last start read, and builds it again. None takes a
 *  body: the core reads the digest from the unit's record, never from the request. */
export const previewVerb = (project: string, unit: string, verb: "start" | "stop" | "rebuild" | "own_shape") =>
  post<PreviewActionResult>(`/api/preview/${seg(project)}/${seg(unit)}/${verb}`, undefined, { project });

/** `POST /api/projects`: `repo_path` is the address as typed, a path or a URL; the server reads
 *  which it is. `provider` is not offered: the server derives the kind from the address. */
export type NewProject = Pick<components["schemas"]["NewProject"], "name" | "repo_path" | "repo" | "board_owner" | "board_number">;

/** One step of what registering set up (`actions.step`): its name, what it came to (`done`,
 *  `skipped`, `failed`), its sentence, and `left` on a skip a person still has to complete. */
export interface SetupStep {
  step?: string;
  state?: string;
  said?: string;
  left?: boolean;
}

/** What `POST /api/projects` answers once the project is registered (the core's #689). `ok` is
 *  false when a setup step failed; `left` names the steps a person still has to complete; the
 *  `message` names each and the command that completes them. The route's answer is untyped in the
 *  contract, so it is restated here from `add_project`. */
export interface RegisterResult {
  ok?: boolean;
  changed?: boolean;
  failed?: string[];
  left?: string[];
  steps?: SetupStep[];
  message?: string;
}

export const registerProject = (body: NewProject) => post<RegisterResult>("/api/projects", body, { project: "" });
