// BeeverForge/beeverforge-panel#22, part 2. A job the worker's agent stopped to ask a question of is
// parked on a decision, and the panel puts it to a person with what each answer does and the tech
// lead's take; the answer the person picks goes to the core, and the job carries on to the gate. The
// card asks for the outcome `decides`, so the real core parks it and asks the real tech-lead route
// for its take. What is expected on the page is read from the server's own inbox.
import { expect, type Locator } from "@playwright/test";
import { answered, askOf, inboxItem, test, type InboxItem } from "./stage";

const project = "stage";

/** The inbox's decision, once the tech lead's take is on it (it arrives after the park). */
async function decisionWithTake(request: Parameters<typeof inboxItem>[0], card: Parameters<typeof inboxItem>[1]): Promise<NonNullable<InboxItem["decision"]>> {
  let sent: InboxItem["decision"] | undefined;
  await expect
    .poll(async () => {
      sent = (await inboxItem(request, card))?.decision;
      return Boolean(sent?.advice);
    }, { timeout: 30_000, message: "the tech lead's take must reach the parked decision" })
    .toBe(true);
  return sent!;
}

/** Every option's consequence is printed in `scope`, and the take is drawn part by part. */
async function expectReadable(scope: Locator, sent: NonNullable<InboxItem["decision"]>) {
  const options = sent.options ?? [];
  expect(options.length, "the decision offers a choice").toBeGreaterThanOrEqual(2);
  for (const o of options) if (o.consequence) await expect(scope.getByText(o.consequence, { exact: true })).toBeVisible();
  const take = scope.getByRole("group", { name: "The tech lead's take" });
  const a = sent.advice!;
  const rec = options.find((o) => o.key.toLowerCase() === a.recommend?.toLowerCase());
  expect(a.summary, "the take says something").toBeTruthy();
  await expect(take).toContainText(a.summary!);
  if (a.recommend) await expect(take).toContainText(`Recommends ${rec ? `${rec.key} · ${rec.label}` : a.recommend}`);
  if (a.rationale) await expect(take).toContainText(a.rationale);
  if (a.watch_outs) await expect(take).toContainText(`Watch out: ${a.watch_outs}`);
}

test("a parked decision is put with what each answer does and the tech lead's take, and the answer resumes the job", async ({ page, request, stage }) => {
  const card = await stage({ project, title: `Decision ${Date.now()}`, outcome: "decides" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("blocked");

  const sent = await decisionWithTake(request, card);
  await page.goto("/");
  const ask = askOf(page, card);
  await expect(ask).toBeVisible();
  await expectReadable(ask, sent);

  // The person picks the option the take does not recommend: what goes to the core is their key.
  const recommended = sent.advice!.recommend!.toLowerCase();
  const pick = sent.options!.find((o) => o.key.toLowerCase() !== recommended)!;
  const { sent: body } = await answered(page, new RegExp(`^/api/temporal/act/${project}/${card.issue}$`), () =>
    ask.getByRole("button", { name: `${pick.key} · ${pick.label}` }).click(),
  );
  expect(body).toMatchObject({ action: "resume", choice: pick.key });

  // The job carries on with the answer and arrives at the merge gate; nothing asks for a decision.
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
  expect((await inboxItem(request, card))?.kind).toBe("merge");

  // And the run that got there took the person's answer: the scripted agent reports the decision the
  // core handed it, and the journal says it. The picked key is in it, and no other option's.
  const events = (await (await request.get(`/api/jobs/${project}/${card.issue}/events`)).json()) as { kind: string; message: string }[];
  const finished = events.filter((e) => e.kind === "note" && e.message.includes("scripted change delivered")).map((e) => e.message);
  expect(finished, "the run after the answer delivered").toHaveLength(1);
  expect(finished[0]).toContain(`decision: DECISION ${pick.key}`);
  for (const o of sent.options!) if (o.key !== pick.key) expect(finished[0]).not.toContain(`DECISION ${o.key}`);
});
