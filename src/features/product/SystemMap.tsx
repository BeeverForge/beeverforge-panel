// The System tab: one product's system layer as the core publishes it (`SystemRead`). Every value
// is drawn as text; a kind the product declares none of says so.
import { Fragment, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { act } from "../../api/actions";
import { get, seg } from "../../api/http";
import type { components } from "../../api/generated/openapi";
import { Note, Skeleton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import s from "./product.module.css";

type Read = components["schemas"]["SystemRead"];
type Cite = components["schemas"]["SystemCite"];
type End = components["schemas"]["SystemEventEnd"];

const cite = (c?: Cite | null) =>
  [c?.repo, c?.path && (c.line ? `${c.path}:${c.line}` : c.path)]
    .filter(Boolean)
    .join(" ");
const dot = (...parts: (string | number | null | undefined | false)[]) =>
  parts
    .filter((p) => p !== null && p !== undefined && p !== false && p !== "")
    .join(" · ");
const names = (l?: string[] | null) => (l ?? []).join(", ");
const ends = (l?: End[] | null) =>
  (l ?? [])
    .map((e) => e.component)
    .filter(Boolean)
    .join(", ");

function Row({
  title,
  lines,
}: {
  title: ReactNode;
  lines: (string | false | null | undefined)[];
}) {
  return (
    <li>
      <Icon name="board" size={14} />
      <span>
        <b>{title}</b>
        {lines.filter(Boolean).map((l, i) => (
          <span key={i} className={s.sub}>
            {l}
          </span>
        ))}
      </span>
    </li>
  );
}

function MapSection<T>({
  title,
  none,
  items,
  row,
}: {
  title: string;
  none: string;
  items?: T[] | null;
  row: (x: T) => ReactNode;
}) {
  return (
    <>
      <h3 className={s.h3}>{title}</h3>
      {items?.length ? (
        <ul className={s.docs}>
          {items.map((x, i) => (
            <Fragment key={i}>{row(x)}</Fragment>
          ))}
        </ul>
      ) : (
        <Note>{none}</Note>
      )}
    </>
  );
}

function MapBody({ project }: { project: string }) {
  const read = useQuery({
    queryKey: ["product-system", project],
    queryFn: () => get<Read>(`/api/v1/product/${seg(project)}/system`),
  });
  if (read.isPending) return <Skeleton w="100%" h={80} />;
  if (read.isError)
    return (
      <Note tone="alarm">
        The system map could not be read — {(read.error as Error).message}
      </Note>
    );
  const d = read.data!;
  if (d.state !== "published")
    return <Note>{d.why || "No system map is published yet."}</Note>;
  const links = (name?: string | null) =>
    (d.links ?? []).filter((l) => l.from === name || l.to === name);
  return (
    <>
      <MapSection
        title="What could not be derived"
        none="Nothing was left underived."
        items={d.not_derived}
        row={(n) => (
          <li>
            <Icon name="alert" size={14} />
            <span>
              <b>{n.kind}</b>
              <span className={s.sub}>{n.detail}</span>
              <span className={s.sub}>{cite(n)}</span>
            </span>
          </li>
        )}
      />
      <h3 className={s.h3}>Scope limit</h3>
      <Note>{d.scope_limit || "No scope limit is declared."}</Note>
      <MapSection
        title="Sources"
        none="No sources are declared."
        items={d.sources}
        row={(x) => (
          <Row
            title={x.repo}
            lines={[
              dot(x.commit, x.files != null && `${x.files} files`),
              x.left_out?.length ? `left out: ${names(x.left_out)}` : "",
              x.missing && `not read: ${x.missing}`,
            ]}
          />
        )}
      />
      <MapSection
        title="Components"
        none="No components are declared."
        items={d.components}
        row={(c) => (
          <Row
            title={c.name}
            lines={[
              dot(c.kind, c.repo, c.image),
              c.depends_on?.length ? `depends on: ${names(c.depends_on)}` : "",
              c.env?.length ? `variables: ${names(c.env)}` : "",
              ...links(c.name).map((l) =>
                dot(`link: ${l.from} → ${l.to}`, l.kind, l.via),
              ),
              ...(c.declared_by ?? []).map((x) => `declared by ${cite(x)}`),
            ]}
          />
        )}
      />
      <MapSection
        title="HTTP APIs"
        none="No HTTP APIs are declared."
        items={d.http}
        row={(x) => (
          <Row
            title={x.title || x.component}
            lines={[
              dot(x.component, x.version),
              ...(x.operations ?? []).map((o) =>
                dot(o.method, o.path, o.summary),
              ),
              x.callers?.length ? `called by: ${names(x.callers)}` : "",
              cite(x.source),
            ]}
          />
        )}
      />
      <MapSection
        title="gRPC services"
        none="No gRPC services are declared."
        items={d.grpc}
        row={(x) => (
          <Row
            title={dot(x.package, x.service)}
            lines={[
              x.component,
              ...(x.rpcs ?? []).map((r) => dot(r.name, r.request, r.response)),
              x.callers?.length ? `called by: ${names(x.callers)}` : "",
              cite(x.source),
            ]}
          />
        )}
      />
      <MapSection
        title="Events"
        none="No events are declared."
        items={d.events}
        row={(x) => (
          <Row
            title={x.channel}
            lines={[
              dot(x.protocol, x.broker),
              x.producers?.length ? `producers: ${ends(x.producers)}` : "",
              x.consumers?.length ? `consumers: ${ends(x.consumers)}` : "",
            ]}
          />
        )}
      />
      <MapSection
        title="Databases"
        none="No databases are declared."
        items={d.databases}
        row={(x) => (
          <Row
            title={x.name}
            lines={[
              dot(x.engine, x.tool),
              x.owners?.length ? `owned by: ${names(x.owners)}` : "",
              x.users?.length ? `used by: ${names(x.users)}` : "",
              x.tables?.length
                ? `tables: ${(x.tables ?? []).map((t) => t.name).join(", ")}`
                : "",
            ]}
          />
        )}
      />
      <MapSection
        title="Queues"
        none="No queues are declared."
        items={d.queues}
        row={(x) => (
          <Row
            title={x.name}
            lines={[
              x.kind,
              x.producers?.length ? `producers: ${names(x.producers)}` : "",
              x.consumers?.length ? `consumers: ${names(x.consumers)}` : "",
              cite(x.source),
            ]}
          />
        )}
      />
      <MapSection
        title="Infrastructure"
        none="No infrastructure is declared."
        items={d.infrastructure}
        row={(x) => (
          <Row
            title={x.name || x.address}
            lines={[dot(x.kind, x.engine, x.address), cite(x.source)]}
          />
        )}
      />
      <MapSection
        title="Decision records"
        none="No decision records are declared."
        items={d.adrs}
        row={(x) => (
          <Row
            title={dot(x.number, x.title)}
            lines={[dot(x.status, x.date, x.component, x.repo), cite(x.source)]}
          />
        )}
      />
    </>
  );
}

/** One kind of thing the role reads, as `product_status` answers it under `data.readable`: the core's
 *  `beeverforge/product/readable.py::what_the_role_reads` (`{documents, bundle, concepts, sources}`),
 *  read at `contract/core-ref`. Act results are untyped in the contract, so this shape is held by the
 *  browser test that reads the core's own answer (`e2e/stage/product-system-readable.spec.ts`). */
interface Reads {
  count?: number | null;
  /** The day it was last read; none when it never was. */
  at?: string | null;
  /** Why it could not be read, when it could not. Shown whether or not it has a date. */
  why?: string;
  /** The repositories the bundle lacks. */
  missing?: string[];
}
interface Readable {
  documents?: Reads | null;
  bundle?: Reads | null;
  concepts?: Reads | null;
}

/** What the product role can read, at the head of the System tab, so an empty map is told apart
 *  from one the role has not read yet. A kind the server did not answer is said so, never "none". */
function Readable({ project }: { project: string }) {
  const status = useQuery({
    // The key the page's own status sentence reads, so one request serves both.
    queryKey: ["product-act", "product_status", project, {}],
    queryFn: () => act("product_status", { project }, { reads: true }),
    staleTime: 10_000,
  });
  const readable = (status.data?.data as { readable?: Readable } | undefined)?.readable;
  const row = (title: string, x: Reads | null | undefined, counted: boolean, extra?: string) => (
    <Row
      key={title}
      title={title}
      lines={[
        // A reason is shown beside the date, and an item with none says "none": a reason does not
        // stand for a date.
        !x ? "could not be read" : x.why ? dot(x.why, x.at || "none") : x.at || "none",
        counted && x && typeof x.count === "number" ? `${x.count} read` : "",
        extra,
      ]}
    />
  );
  const lacking = readable?.bundle?.missing?.length ? `no bundle: ${names(readable.bundle.missing)}` : "";
  return (
    <>
      <h3 className={s.h3}>What the role can read</h3>
      {status.isPending ? (
        <Skeleton w="100%" h={60} />
      ) : readable ? (
        <ul className={s.docs}>
          {row("Documents", readable.documents, true)}
          {row("Knowledge bundle", readable.bundle, false, lacking)}
          {row("Concepts", readable.concepts, true)}
        </ul>
      ) : status.isError ? (
        // A failed read speaks by name, with the server's own words: a refusal or an older core is
        // not "just now".
        <Note tone="alarm">What the role can read could not be read — {(status.error as Error).message}</Note>
      ) : (
        <Note>The server's answer carried nothing about what the role can read.</Note>
      )}
    </>
  );
}

export function SystemMap({ project }: { project: string }) {
  return (
    <>
      <Readable project={project} />
      <MapBody project={project} />
    </>
  );
}
