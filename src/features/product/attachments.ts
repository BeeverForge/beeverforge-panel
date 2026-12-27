// The files a message to the product role carries: each kept on the server for the conversation
// that is open (`POST /api/product/{p}/attachments`), checked first against what the server says a
// message may carry (`AttachmentLimitsRead`), and shown while it goes up, refused or ready.
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { components } from "../../api/generated/openapi";
import { authHeaders, ensureVisitor, get, Refusal, seg, told } from "../../api/http";
import { cameTo } from "../../app/notDone";

type Limits = components["schemas"]["AttachmentLimitsRead"];

export interface Pending {
  key: string;
  name: string;
  size: number;
  type: string;
  status: "sending" | "ready" | "refused";
  /** The server's id for the file once it is kept. */
  id: string;
  /** Why it was refused, in the server's words where it gave them. */
  why: string;
  /** A picture of an image, drawn from memory: nothing is fetched to show it. */
  preview: string;
}

/** A file a sent message carries, as the conversation draws it. */
export interface Sent {
  id: string;
  name: string;
  type: string;
  size: number;
  url?: string;
}

// What the core's page assumes when the limits could not be read: the server refuses past them.
const MOST = 10;
const LARGEST = 20 * 1024 * 1024;
const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
// The server's id for a kept file: its content's hash. Anything else is not a file it kept.
const KEPT = /^[0-9a-f]{64}$/;

const mint = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
const suffix = (name: string) => /\.[^.]+$/.exec(name.toLowerCase())?.[0] ?? "";

export const bytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

/** Which conversation a file is kept for: the room, or one of the person's own by its session. A
 *  file kept without its session was bound to the person's first conversation, and a message in
 *  any other that carried it was refused. */
export const conversationQuery = (room: boolean, session: string) => (room ? "room=1" : session ? `room=0&session=${encodeURIComponent(session)}` : "room=0");

/** Where a file kept for a conversation is read from. Its address never carries the credential: the
 *  page asks with it in a header (`authHeaders`) and shows the answer from memory. */
export const fileAddress = (at: { project: string; room: boolean; session: string }, id: string) => `/api/product/${seg(at.project)}/attachments/${seg(id)}?${conversationQuery(at.room, at.session)}`;

/** The read of a conversation's files. */
export const filesKey = (project: string, room: boolean, session: string) => ["product-files", project, room, session] as const;

/** A pasted screenshot arrives named "image.png": it is named for what it is, and when. */
export function named(file: File, n: number, at = new Date()): File {
  if (!/^image\//.test(file.type) || !/^image\.\w+$/i.test(file.name || "image.png")) return file;
  const when = at.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
  return new File([file], `screenshot-${when}${n ? `-${n}` : ""}.${ext}`, { type: file.type });
}

/** Whether the conversation takes files: it does, or it does not and `shut` says why, or neither: the
 *  server has not said yet which conversation it is, or the connection it said it on is down, and files
 *  wait. A file goes up as it is attached, before any message, to the conversation the server makes of the
 *  request: the project's room, for a browser that has none of its own. */
export interface Place {
  open: boolean;
  shut: string;
}

export function useAttachments(project: string, room: boolean, session: string, { open, shut }: Place) {
  const limits = useQuery({
    queryKey: ["product-attachment-limits", project],
    queryFn: () => get<Limits>(`/api/v1/product/${seg(project)}/attachments`),
    enabled: Boolean(project),
    staleTime: Infinity,
  });
  const [files, setFiles] = useState<Pending[]>([]);
  // The files as last drawn, and as just attached before the next draw: what a count is taken of.
  const latest = useRef<Pending[]>([]);
  useEffect(() => {
    latest.current = files;
  }, [files]);
  /** Attached before the server said which conversation this is. */
  const early = useRef(new Map<string, File>());
  // What is shown is kept in memory until it is removed or the conversation changes.
  const shown = useRef<string[]>([]);
  useEffect(
    () => () => {
      for (const url of shown.current) URL.revokeObjectURL(url);
    },
    [],
  );

  const settle = (key: string, change: Partial<Pending>) => setFiles((all) => all.map((f) => (f.key === key ? { ...f, ...change } : f)));

  const upload = useCallback(
    async (key: string, file: File) => {
      try {
        // The cookie that makes the conversation this browser's can have run out since the page was opened.
        ensureVisitor();
        // NO LIMIT (#344): the browser does not say whether a file is still going up or was lost, and one
        // on a slow line is not cut. The file's own button takes it off the message either way.
        const res = await fetch(`/api/product/${seg(project)}/attachments?${conversationQuery(room, session)}`, {
          method: "POST",
          headers: { ...authHeaders(), "x-attachment-name": encodeURIComponent(file.name), "content-type": file.type || "application/octet-stream" },
          body: file,
        });
        const out = (await res.json().catch(() => ({}))) as { ok?: boolean; id?: string; name?: string; type?: string; size?: number; message?: string; detail?: string };
        if (res.ok && out.ok !== false && KEPT.test(String(out.id ?? ""))) {
          settle(key, { status: "ready", id: out.id!, name: out.name || file.name, type: out.type || file.type, size: out.size ?? file.size });
        } else {
          const no = told(new Refusal(res.status, out), { project });
          settle(key, { status: "refused", why: no.spoke ? no.message : `it could not be sent (${cameTo(no)})` });
        }
      } catch {
        settle(key, { status: "refused", why: "it could not be sent — the connection failed" });
      }
    },
    [project, room, session],
  );

  useEffect(() => {
    if (!open && !shut) return;
    for (const [key, file] of early.current) {
      if (open) void upload(key, file);
      else settle(key, { status: "refused", why: shut });
    }
    early.current.clear();
  }, [open, shut, upload]);

  /** Each file is checked against what a message may carry before anything is sent: one that is
   *  over the count, of a type the role does not read, or too large is refused here, by name. */
  const attach = useCallback(
    (list: FileList | File[]) => {
      const most = limits.data?.max_per_message || MOST;
      const largest = limits.data?.max_bytes || LARGEST;
      const accept = limits.data?.accept ?? null;
      // Counted against what is already attached, the files of a drop before this one included.
      let counted = latest.current.filter((f) => f.status !== "refused").length;
      const next = Array.from(list).map((file): [Pending, File] => {
        const chip: Pending = { key: mint(), name: file.name || "file", size: file.size, type: file.type, status: "sending", id: "", why: "", preview: "" };
        if (shut) return [{ ...chip, status: "refused", why: shut }, file];
        if (counted >= most) return [{ ...chip, status: "refused", why: `at most ${most} files in one message` }, file];
        if (accept && !accept.includes(suffix(chip.name))) return [{ ...chip, status: "refused", why: "this type of file is not read here" }, file];
        if (file.size > largest) return [{ ...chip, status: "refused", why: `larger than the ${bytes(largest)} a file may be` }, file];
        counted += 1;
        const preview = PICTURE.test(file.type) ? URL.createObjectURL(file) : "";
        if (preview) shown.current.push(preview);
        return [{ ...chip, preview }, file];
      });
      const chips = next.map(([chip]) => chip);
      latest.current = [...latest.current, ...chips];
      setFiles((all) => [...all, ...chips]);
      for (const [chip, file] of next) {
        if (chip.status !== "sending") continue;
        if (open) void upload(chip.key, file);
        else early.current.set(chip.key, file);
      }
    },
    [limits.data, upload, open, shut],
  );

  const remove = useCallback((key: string) => {
    early.current.delete(key);
    setFiles((all) => {
      const gone = all.find((f) => f.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return all.filter((f) => f.key !== key);
    });
  }, []);

  /** What goes with the message: the files that arrived, or null while one is still going up. */
  const ready = useCallback((): Sent[] | null => {
    if (files.some((f) => f.status === "sending")) return null;
    return files.filter((f) => f.status === "ready").map((f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, url: f.preview || undefined }));
  }, [files]);

  // Cleared after a send; a picture stays in memory for the sent message that shows it.
  const clear = useCallback(() => setFiles([]), []);

  /** The files of a message taken back, on the next one again. The server has them already. */
  const giveBack = useCallback((sent: { id?: string; name?: string; type?: string; size?: number }[]) => {
    setFiles((all) => [...all, ...sent.map((f): Pending => ({ key: mint(), name: f.name ?? "file", size: f.size ?? 0, type: f.type ?? "", status: "ready", id: f.id ?? "", why: "", preview: "" }))]);
  }, []);

  return { files, attach, remove, ready, clear, giveBack };
}
