// The product's documents, as its context repository holds them (`/api/v1/product/{p}/documents`,
// `documents.ingest.overview`): every one the role reads, grouped by the folder it sits in, each
// downloadable or asked about, and every one it could not read, in its folder, with why.
//
// BOTH LISTS. The server sends the documents a client may read (`documents`) apart from the ones
// only the role reads (`documents_internal`), and a document nobody labelled is internal
// (`contracts/document.py`), so reading `documents` alone could say the repository held nothing
// while the role read many. The same holds for what could not be read. The requirements are left
// out here: they have their own tab.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { components } from "../../api/generated/openapi";
import { authHeaders, get, seg } from "../../api/http";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { toast } from "../../ui/toast";
import s from "./product.module.css";

type DocumentsRead = components["schemas"]["DocumentsRead"];

interface Entry {
  path: string;
  title: string;
  type: string;
  /** Why it could not be read; "" for one that was. */
  unread: string;
}

const notRequirement = (path: string) => !path.startsWith("requirements/");
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.indexOf("/")) : "");
const fileOf = (path: string) => path.split("/").pop() || path;

/** Where a document is downloaded from: each segment of its path encoded, the slashes kept. */
const documentAddress = (project: string, path: string) => `/api/product/${seg(project)}/documents/file/${path.split("/").map(encodeURIComponent).join("/")}`;

/** A document, downloaded with the person's credential and saved under its own name. Never
 *  rendered on the panel: it is the repository's file, whatever it holds. */
async function download(project: string, path: string) {
  let res: Response;
  try {
    res = await fetch(documentAddress(project, path), { headers: authHeaders() });
  } catch {
    toast.alarm(`${path} could not be downloaded`, "the panel could not reach its API — check that the deployment is running");
    return;
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    toast.alarm(`${path} could not be downloaded`, typeof body?.detail === "string" ? body.detail : `the API answered ${res.status}`);
    return;
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = fileOf(path);
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ProductDocuments({ project, onAsk }: { project: string; onAsk: (path: string) => void }) {
  // Opened again, the tab is read again at once, however soon, and shows what it held until the
  // answer lands; never on a clock (#371).
  const read = useQuery({ queryKey: ["product-docs", project], queryFn: () => get<DocumentsRead>(`/api/v1/product/${seg(project)}/documents`), staleTime: 0 });
  const [find, setFind] = useState("");

  const entries = useMemo<Entry[]>(() => {
    const d = read.data;
    if (!d) return [];
    const readable = [...(d.documents ?? []), ...(d.documents_internal ?? [])].map((x) => ({ path: x.path ?? "", title: x.title || fileOf(x.path ?? ""), type: x.type ?? "", unread: "" }));
    const unreadable = [...(d.unreadable ?? []), ...(d.unreadable_internal ?? [])].map((x) => ({ path: x.path ?? "", title: fileOf(x.path ?? ""), type: x.type ?? "", unread: x.reason || "the server did not say why" }));
    return [...readable, ...unreadable].filter((x) => x.path && notRequirement(x.path));
  }, [read.data]);

  // The search covers what was read and what could not be, by title and path.
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q ? entries.filter((x) => `${x.title} ${x.path}`.toLowerCase().includes(q)) : entries;
  }, [entries, find]);

  const folders = useMemo(() => {
    const by = new Map<string, Entry[]>();
    for (const x of shown) by.set(folderOf(x.path), [...(by.get(folderOf(x.path)) ?? []), x]);
    // The repository's root first, then each folder by name; inside one, by path.
    return [...by.entries()].sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b))).map(([name, xs]) => [name, xs.sort((a, b) => a.path.localeCompare(b.path))] as const);
  }, [shown]);

  if (read.isPending) return <Skeleton w="100%" h={80} />;
  if (read.isError) return <Note tone="alarm">The documents could not be read — {(read.error as Error).message}</Note>;
  const d = read.data;
  const readCount = entries.filter((x) => !x.unread).length;
  return (
    <>
      <p className={s.about}>The files in the product's context repository that the role reads and answers from, for everyone who talks to it.</p>
      {!d.checked_at ? (
        <Note>The documents have not been read yet — the first knowledge refresh reads them. Nothing read yet is not nothing there.</Note>
      ) : (
        <>
          <input className={s.findBox} type="search" placeholder="Search the documents" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search the documents" />
          {!folders.length ? (
            <Note>{find ? "No document matches." : "The context repository holds no document yet."}</Note>
          ) : (
            folders.map(([folder, xs]) => (
              <details key={folder || "/"} className={s.folder} open>
                <summary>
                  <span>{folder ? `${folder}/` : "The repository's root"}</span>
                  <span className={s.sub}>{xs.length}</span>
                </summary>
                <ul className={s.docs}>
                  {xs.map((x) => (
                    <li key={x.path} data-unread={x.unread ? true : undefined}>
                      <Icon name={x.unread ? "alert" : "file"} size={14} />
                      <span>
                        <b>{x.title}</b>
                        <span className={s.sub}>
                          {x.path}
                          {x.type ? ` · ${x.type}` : ""}
                        </span>
                        {x.unread && <span className={s.sub}>Could not be read: {x.unread}</span>}
                      </span>
                      <span className={s.docActs}>
                        <Button size="sm" tier="quiet" onClick={() => onAsk(x.path)}>
                          Ask
                        </Button>
                        <Button size="sm" tier="quiet" onClick={() => void download(project, x.path)} aria-label={`Download ${x.path}`}>
                          Download
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ))
          )}
          {d.listed_all === false && (
            <p className={s.sub}>
              The first {readCount} of {d.read ?? "more"} documents are listed.
            </p>
          )}
        </>
      )}
    </>
  );
}
