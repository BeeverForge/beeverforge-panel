// The files a message carried, drawn in the conversation: an image as a thumbnail, any other as its
// name, each opened by a click, and a file discarded from the conversation as discarded.
// A file's address never carries the credential: the page fetches it with the credential in a
// header and shows or saves it from memory (the core's page does the same), so nothing a person
// could copy or share holds a token.
import { useEffect, useState } from "react";
import { authHeaders } from "../../api/http";
import { Icon } from "../../ui/Icon";
import { toast } from "../../ui/toast";
import { bytes, fileAddress } from "./attachments";
import { discardedKey, useDiscarded } from "./discarded";
import s from "./product.module.css";

export interface SentFile {
  id?: string;
  name?: string;
  type?: string;
  size?: number;
  url?: string;
  /** Discarded from the conversation: it can no longer be opened. */
  gone?: boolean;
}

/** Which conversation a file is read from: the room, or one of the person's own. */
export interface Where {
  project: string;
  room: boolean;
  session: string;
}

// The server's id for a kept file: its content's hash. Anything else is not one it can serve.
const KEPT = /^[0-9a-f]{64}$/;
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;

/** The file's bytes, or why it could not be had: the server's own sentence when it sent one. */
async function fetchFile(at: Where, id: string): Promise<{ blob: Blob } | { why: string }> {
  const res = await fetch(fileAddress(at, id), { headers: authHeaders() }).catch(() => null);
  if (!res) return { why: "the panel could not reach its API - check that the deployment is running" };
  if (res.ok) return { blob: await res.blob() };
  const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  return { why: typeof body?.detail === "string" ? body.detail : `the API answered ${res.status}` };
}

/** A file saved from memory under its own name. */
async function open(at: Where, f: SentFile) {
  const got = await fetchFile(at, f.id ?? "");
  if ("why" in got) {
    toast.alarm(`${f.name || "the file"} could not be opened`, got.why);
    return;
  }
  const url = URL.createObjectURL(got.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = f.name || "file";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Thumb({ project, room, session, f }: Where & { f: SentFile }) {
  const [url, setUrl] = useState(f.url ?? "");
  useEffect(() => {
    if (f.url || !KEPT.test(f.id ?? "")) return;
    let made = "";
    let stopped = false;
    void fetchFile({ project, room, session }, f.id!).then((got) => {
      if ("why" in got || stopped) return;
      made = URL.createObjectURL(got.blob);
      setUrl(made);
    });
    return () => {
      stopped = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [project, room, session, f.id, f.url]);
  return url ? <img src={url} alt="" className={s.thumb} /> : <Icon name="file" size={13} />;
}

export function SentFiles({ files, at }: { files: SentFile[]; at: Where }) {
  // What was discarded while this page was open reads as discarded before the history says so.
  const discarded = useDiscarded((st) => st.keys);
  return (
    <ul className={s.files} aria-label="Files">
      {files.map((f, i) => {
        const name = f.name ?? f.id ?? "file";
        if (f.gone || discarded.has(discardedKey(at, f.id ?? ""))) {
          return (
            <li key={f.id ?? i} data-gone="">
              <Icon name="file" size={13} />
              <span className={s.fileName}>{name}</span>
              <span className={s.fileState}>discarded</span>
            </li>
          );
        }
        const kept = KEPT.test(f.id ?? "");
        const body = (
          <>
            {PICTURE.test(name) || f.type?.startsWith("image/") || f.url ? <Thumb {...at} f={f} /> : <Icon name="file" size={13} />}
            <span className={s.fileName}>{name}</span>
            {f.size ? <span className={s.fileState}>{bytes(f.size)}</span> : null}
          </>
        );
        return (
          <li key={f.id ?? i}>
            {kept ? (
              <button type="button" className={s.fileOpen} title={`Open ${name}`} onClick={() => void open(at, f)}>
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ul>
  );
}
