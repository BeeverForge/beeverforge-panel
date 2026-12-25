import { type Page } from "@playwright/test";
import { expect, test } from "../test";

// The tech lead's conversation, asked from a line's page in a browser.
const PROJECT = "atlas-docs";

/** The floor's socket, with the conversation's frames held back: the lines go on, but nothing the
 *  tech lead says on its own replaces the conversation this test reads. */
async function quietConversation(page: Page) {
  await page.routeWebSocket(/\/api\/stream/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((data) => {
      if (typeof data !== "string") return ws.send(data);
      const frame = JSON.parse(data) as { chat?: unknown };
      delete frame.chat;
      ws.send(JSON.stringify(frame));
    });
    ws.onMessage((data) => server.send(data));
  });
}

// BeeverForge/beeverforge-panel#262. An answer takes minutes of reading the repository: the
// question and the wait are drawn at once, the answer the server returned is drawn even when the
// read after it is refused, and a refusal turns Send off.
test("a question is drawn with the wait for its answer, the answer stays when the read after it is refused, and Send goes off", async ({ page }) => {
  await quietConversation(page);
  let refuse = false;
  await page.route(`**/api/v1/messages/${PROJECT}`, (route) =>
    refuse ? route.fulfill({ status: 403, json: { detail: "this session may not read the conversations of atlas-docs" } }) : route.fallback(),
  );
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/act/ask", async (route) => {
    await answered;
    refuse = true;
    await route.fulfill({ json: { ok: true, message: "Nothing is running on atlas-docs; the next card starts at the next pickup.", code: "", data: {} } });
  });

  await page.goto(`/p/${PROJECT}`);
  const thread = page.getByRole("list", { name: "The tech lead's conversation" });
  const box = page.getByRole("textbox", { name: "Ask the tech lead", exact: true });
  const send = page.getByRole("button", { name: "Ask", exact: true });
  await expect(thread).toBeVisible();
  await box.fill("What is running on this line?");
  await send.click();

  await expect(thread.getByRole("listitem").filter({ hasText: "What is running on this line?" })).toHaveAttribute("data-who", "you");
  const working = thread.getByRole("listitem").filter({ hasText: "reading the repository to answer" });
  await expect(working).toBeVisible();
  await expect(working).toContainText(/\d+s so far/);
  await expect(box).toHaveValue("");

  answer();
  await expect(thread.getByRole("listitem").filter({ hasText: "Nothing is running on atlas-docs" })).toHaveAttribute("data-who", "tl");
  await expect(working).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "This session may not read this conversation — this session may not read the conversations of atlas-docs." })).toBeVisible();
  await expect(box).toBeDisabled();
  await expect(send).toBeDisabled();
});
