// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#93. The System pane draws the map as the core sends it
// (`SystemRead`), and says "none" for every kind the product declares none of.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { components } from "../../api/generated/openapi";
import { SystemMap } from "./SystemMap";

type SystemRead = components["schemas"]["SystemRead"];
const body = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async () => body.value,
  // `Readable` asks `product_status` beside the map: answered here, so no test makes a real request
  // and no retry outlives the teardown.
  post: async () => ({ ok: true, data: {} }),
}));

const show = (d: SystemRead) => {
  body.value = d;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SystemMap project="p" />
    </QueryClientProvider>,
  );
};
afterEach(cleanup);

const full: SystemRead = {
  state: "published",
  scope_limit: "Only the repositories listed are read.",
  sources: [
    { repo: "acme/api", commit: "abc1234", files: 3, left_out: ["vendor"] },
    { repo: "acme/gone", missing: "not cloned" },
  ],
  components: [
    {
      name: "orders",
      kind: "service",
      repo: "acme/api",
      depends_on: ["billing"],
      env: ["ORDERS_URL", "DB_PASSWORD_NAME"],
      declared_by: [{ repo: "acme/deploy", path: "compose.yml", line: 12 }],
    },
  ],
  links: [
    {
      from: "orders",
      to: "billing",
      kind: "http",
      via: "env BILLING_URL",
      sources: [{ repo: "acme/deploy", path: "compose.yml" }],
    },
  ],
  http: [
    {
      component: "orders",
      title: "Orders API",
      operations: [{ method: "GET", path: "/orders", summary: "List" }],
      callers: ["web"],
    },
  ],
  grpc: [
    {
      component: "billing",
      service: "Pay",
      package: "acme.pay",
      rpcs: [{ name: "Charge" }],
    },
  ],
  events: [
    {
      channel: "order.placed",
      broker: "nats",
      producers: [{ component: "orders" }],
      consumers: [{ component: "billing" }],
    },
  ],
  databases: [
    {
      name: "ordersdb",
      engine: "postgres",
      owners: ["orders"],
      tables: [{ name: "orders_t" }],
    },
  ],
  queues: [
    { name: "jobs", kind: "sqs", producers: ["orders"], consumers: ["worker"] },
  ],
  infrastructure: [
    { address: "aws_s3_bucket.a", kind: "bucket", name: "a", engine: "s3" },
  ],
  adrs: [
    { repo: "acme/api", number: "0007", title: "Use NATS", status: "accepted" },
  ],
  not_derived: [
    {
      kind: "source-unreadable",
      detail: "file is binary",
      repo: "acme/api",
      path: "docs/x.bin",
    },
  ],
};

describe("the System pane reads the contract's map", () => {
  it("shows not-derived entries by kind, detail, repository and path", async () => {
    show(full);
    const li = (await screen.findByText("source-unreadable")).closest("li")!;
    expect(li.textContent).toContain("file is binary");
    expect(li.textContent).toContain("acme/api");
    expect(li.textContent).toContain("docs/x.bin");
  });

  it("shows a component's links, variable names and citations", async () => {
    show(full);
    const li = (await screen.findByText("orders", { selector: "b" })).closest(
      "li",
    )!;
    expect(li.textContent).toContain("ORDERS_URL");
    expect(li.textContent).toContain("DB_PASSWORD_NAME");
    expect(li.textContent).toContain("acme/deploy compose.yml:12");
    expect(li.textContent).toContain("billing");
    expect(screen.getByText(/env BILLING_URL/)).toBeTruthy();
  });

  it("shows the scope limit and every other section", async () => {
    show(full);
    for (const t of [
      "Only the repositories listed are read.",
      "acme/api",
      "not cloned",
      "Orders API",
      "/orders",
      "acme.pay",
      "Charge",
      "order.placed",
      "ordersdb",
      "orders_t",
      "jobs",
      "aws_s3_bucket.a",
      "Use NATS",
    ])
      expect(
        (
          await screen.findAllByText(
            new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
          )
        ).length,
        t,
      ).toBeGreaterThan(0);
  });

  it("says none for each kind the product declares none of", async () => {
    show({
      state: "published",
      components: [],
      sources: [],
      http: [],
      grpc: [],
      events: [],
      databases: [],
      queues: [],
      infrastructure: [],
      adrs: [],
      not_derived: [],
      links: [],
    });
    for (const t of [
      /No components/,
      /No sources/,
      /No HTTP APIs/,
      /No gRPC/,
      /No events/,
      /No databases/,
      /No queues/,
      /No infrastructure/,
      /No decision records/,
      /No scope limit/,
    ])
      expect((await screen.findAllByText(t)).length).toBeGreaterThan(0);
  });

  it("keeps values as text", async () => {
    show({ state: "published", scope_limit: "<img src=x onerror=alert(1)>" });
    expect(
      await screen.findByText("<img src=x onerror=alert(1)>"),
    ).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("says why when the map is not published", async () => {
    show({ state: "not-published", why: "No map yet." });
    expect(await screen.findByText("No map yet.")).toBeTruthy();
  });
});
