// Test helpers for the contract pinned by contract/core-ref. The current streams do not send the
// event envelope yet: the front-end API reference describes how their wire frames map to its data.
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import type { ValidateFunction } from "ajv";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

type Schema = Record<string, unknown>;

const load = (name: string): Schema => JSON.parse(readFileSync(new NodeURL(`../contract/${name}`, import.meta.url), "utf8")) as Schema;
const PRODUCT_EVENTS = new Set(["subscribed", "history", "earlier", "said", "reply", "reply_partial", "status", "staged", "presence", "resync", "ack", "refused"]);

export class Contract {
  private ajv = new Ajv2020({ allErrors: true, strict: false });
  private openapi: Schema;
  private events: Schema;
  private responses = new Map<string, ValidateFunction>();

  constructor(openapi = load("openapi.json"), events = load("events.schema.json")) {
    this.openapi = openapi;
    this.events = events;
    addFormats(this.ajv);
  }

  /** Validate a JSON response against the operation's declared schema, not a handwritten copy. */
  response(method: string, path: string, status: number, value: unknown) {
    const key = `${method.toUpperCase()} ${path} ${status}`;
    let validate = this.responses.get(key);
    if (!validate) {
      const paths = this.openapi.paths as Record<string, Record<string, {
        responses: Record<string, { content?: Record<string, { schema?: Schema }> }>;
      }>>;
      const schema = paths[path]?.[method.toLowerCase()]?.responses[String(status)]?.content?.["application/json"]?.schema;
      if (!schema || !Object.keys(schema).length) throw new Error(`No JSON response schema for ${key}`);
      validate = this.ajv.compile({ ...schema, components: this.openapi.components });
      this.responses.set(key, validate);
    }
    if (!validate(value)) throw new Error(`${method} ${path} ${status}: ${this.ajv.errorsText(validate.errors)}`);
  }

  /** Map a legacy wire frame into the published event's envelope solely for validation. */
  event(kind: string, frame: Record<string, unknown>) {
    const data = { ...frame };
    // Journal rows have their own kind, distinct from the enclosing "log" event.
    if (kind !== "log" && kind !== "jobs") {
      if (data.kind !== kind) throw new Error(`Expected ${kind} frame, got ${String(data.kind)}`);
      delete data.kind;
    }
    const project = kind === "update" ? data.project : undefined;
    if (kind === "update") delete data.project;
    // Product stream frames carry product outside the event's data, not inside it.
    const product = PRODUCT_EVENTS.has(kind) ? data.product : undefined;
    if (PRODUCT_EVENTS.has(kind)) delete data.product;
    const envelope = {
      kind,
      id: "contract-test",
      at: "2026-01-01T00:00:00Z",
      ...(project !== undefined ? { project } : {}),
      ...(product !== undefined ? { product } : {}),
      data,
    };
    const validate = this.ajv.compile(this.events);
    if (!validate(envelope)) throw new Error(`${kind} event: ${this.ajv.errorsText(validate.errors)}`);
  }
}
