// A new production line: a name and where its code is. The address is read back as it is typed,
// the way the server will read it (`/api/v1/address`), before anything is registered.
//
// THE BROWSER DOES NOT DECIDE WHAT AN ADDRESS IS (the core's ADR-0049 slice 4c). Whatever is typed
// goes to the server as `repo_path`, on the reading and on the registration alike: the server's
// `foreign_host` and `kind_for` say whose host it is, whether it is refused and whether owner/name
// and a board apply. A copy of that rule here (this form once sent anything that looked like a URL
// as `repo` and an empty `repo_path`) skipped the foreign-host refusal and every registration of a
// URL was refused for its empty path.
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { askedAgain, get, noAnswer } from "../../api/http";
import { registerProject, type NewProject } from "../../api/actions";
import { useOffers } from "../../api/offers";
import { keys } from "../../api/queries";
import { sayNotDone } from "../../app/notDone";
import { Refused } from "../../app/Refused";
import { Dialog, DialogActions } from "../../ui/Dialog";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/toast";
import { NEW_LINE } from "./lineOffer";
import f from "../answer/answers.module.css";
import s from "./page.module.css";

/** `/api/v1/address` (`AddressRead`): the kind every axis would be written as (`""` when refused),
 *  whether owner/name and a board apply, and the door's refusal. */
interface AddressRead {
  kind?: string | null;
  coordinates?: boolean | null;
  refusal?: string | null;
}

interface Reading {
  /** The question this answers: the address, and the repository when the fields were shown. */
  for: string;
  out: AddressRead | null;
  error: string;
}

const question = (address: string, repo: string) => `${address}\n${repo}`;

export function RegisterProject({ may = true, onRefused, onClose }: { /** False once the server refused it, and nothing more is sent. */ may?: boolean; onRefused?: () => void; onClose: () => void }) {
  const { said } = useOffers();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [where, setWhere] = useState("");
  const [repo, setRepo] = useState("");
  const [boardOwner, setBoardOwner] = useState("");
  const [boardNumber, setBoardNumber] = useState("");
  // A MOUNTED CHECKOUT OF A HOSTED REPOSITORY is a shape that runs (ADR-0049 D2): the person says so
  // and the coordinates appear for a path too. Once said, it stays said while the form is open.
  const [hostedCheckout, setHostedCheckout] = useState(false);
  const [read, setRead] = useState<Reading>({ for: "", out: null, error: "" });

  const address = where.trim();
  // The repository is part of the question only once the person says the address is a hosted
  // checkout: a path with one is a hosted checkout (`kind_for`), and the server reads a URL's kind
  // from its host alone, with or without it. A repository typed for an address that was a URL and
  // has since become a path is never asked about.
  const asked = hostedCheckout ? repo.trim() : "";
  const answered = address && read.for === question(address, asked) ? read : null;
  // The latest reading of this address, for the sentence under it while a newer one is asked.
  const current = address && read.for.startsWith(`${address}\n`) ? read : null;
  // Owner/name and a board apply to an address on a host, or to a path the person marked hosted.
  // While an edited address is read again the fields stay as they were, rather than blinking out
  // under the person's hands; Register waits for the new reading either way.
  const coordinates = Boolean(address) && (hostedCheckout || (current ?? read).out?.coordinates === true);
  // A BOARD IS ASKED FOR ONLY WHERE THE SERVER SAYS THE ADDRESS IS HOSTED. A path marked hosted is
  // read as local until its repository is named, and a board on a local row is a question nobody
  // asked (the review of #121); once the reading says hosted, the board's fields appear.
  const board = Boolean(address) && (current ?? read).out?.coordinates === true;

  useEffect(() => {
    if (!address) return;
    // A READING OF WHAT IS NO LONGER TYPED IS DROPPED. Without this, the answer about an address
    // the person has since changed could land after the answer about the new one and replace it,
    // leaving Register waiting for a reading that had already come.
    const asking = new AbortController();
    const id = window.setTimeout(() => {
      const params = new URLSearchParams({ repo_path: address });
      if (asked) params.set("repo", asked);
      askedAgain(() => get<AddressRead>(`/api/v1/address?${params}`, asking.signal))
        .then((out) => !asking.signal.aborted && setRead({ for: question(address, asked), out, error: "" }))
        .catch((e: Error) => !asking.signal.aborted && setRead({ for: question(address, asked), out: null, error: e.message }));
    }, 350);
    return () => {
      window.clearTimeout(id);
      asking.abort();
    };
  }, [address, asked]);

  const add = useMutation({
    mutationFn: () => {
      const body: NewProject = { name: name.trim(), repo_path: address };
      if (coordinates && repo.trim()) body.repo = repo.trim();
      if (board) {
        if (boardOwner.trim()) body.board_owner = boardOwner.trim();
        if (boardNumber.trim()) body.board_number = boardNumber.trim();
      }
      return registerProject(body);
    },
    onSuccess: (out) => {
      const registered = name.trim();
      // REGISTERED IS NOT SET UP (the core's #689): a step that failed is `ok: false`, and a step
      // left to the person is in `left`. The server's sentence names each and the command that
      // completes it, so it stays on screen until it is dismissed, and is never toned as done.
      if (out.ok === false || (out.left?.length ?? 0) > 0) toast.alarm(`${registered} is registered, not set up`, out.message);
      else toast.ok(`${registered} registered`, out.message);
      void client.invalidateQueries({ queryKey: keys.projects });
      onClose();
    },
    onError: (e) => {
      onRefused?.();
      sayNotDone(e, "Not registered", `Registering ${name.trim()}`, "The floor is read again: see whether the line is there before you register it again.", true);
      if (noAnswer(e)) void client.invalidateQueries({ queryKey: keys.projects });
    },
  });

  const refusal = answered?.out?.refusal || "";
  // Register waits for the server's reading of what is typed, so a refusal is said before it can
  // be pressed. A reading that failed does not hold it: the registration asks the same rule again.
  const unread = Boolean(address) && !answered;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={NEW_LINE} description="A project the factory picks cards up for: its name, and where its code lives.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // Enter in a field submits whether or not the button is enabled: one registration at a time.
          if (may && name.trim() && address && !unread && !refusal && !add.isPending) add.mutate();
        }}
      >
        <label className={f.field}>
          <span className={f.label}>Name</span>
          <input className={f.input} value={name} onChange={(e) => setName(e.target.value.replace(/\s+/g, "-").toLowerCase())} placeholder="harbour-ledger" required />
        </label>
        <label className={f.field}>
          <span className={f.label}>Where the code is — a path on this machine, or a repository address</span>
          <input className={f.input} value={where} onChange={(e) => setWhere(e.target.value)} placeholder="/home/me/code/harbour-ledger, or its clone address" required />
        </label>
        <p className={s.addressRead} role="status" aria-live="polite">
          {!address ? (
            "How the server reads the address appears here."
          ) : !current ? (
            "Reading the address…"
          ) : current.error ? (
            `It could not be read — ${current.error}`
          ) : current.out?.refusal ? (
            `It would be refused: ${said(current.out.refusal)}`
          ) : current.out?.kind === "local" && !hostedCheckout ? (
            <>
              Read as <strong>local</strong>: a checkout on the machine the factory runs on. The repository there is the forge and the board is a file beside it, so there is nothing more to fill in and no credential.{" "}
              <button type="button" className={f.link} onClick={() => setHostedCheckout(true)}>
                This checkout is of a hosted repository
              </button>
            </>
          ) : current.out?.kind === "local" ? (
            <>
              Read as <strong>local</strong> until a repository is named below: a checkout of a hosted repository is registered by the repository it is a checkout of.
            </>
          ) : (
            <>
              Read as <strong>{current.out?.kind || "an address"}</strong>: on a host, so the fields below say which repository it is, and which board, where the address does not.
            </>
          )}
        </p>
        {coordinates && (
          <fieldset className={s.coordinates}>
            <legend className={f.label}>Where it is on its host</legend>
            <label className={f.field}>
              <span className={f.label}>Repository (owner/name)</span>
              <input className={f.input} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="acme/ledger" />
            </label>
            {board && (
              <div className={f.pair}>
                <label className={f.field}>
                  <span className={f.label}>Board owner (optional)</span>
                  <input className={f.input} value={boardOwner} onChange={(e) => setBoardOwner(e.target.value)} placeholder="acme" />
                </label>
                <label className={f.field}>
                  <span className={f.label}>Board number (optional)</span>
                  <input className={f.input} value={boardNumber} onChange={(e) => setBoardNumber(e.target.value)} placeholder="1" inputMode="numeric" />
                </label>
              </div>
            )}
          </fieldset>
        )}
        <Refused error={add.error} />
        <DialogActions>
          <Button tier="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button tier="primary" type="submit" busy={add.isPending} disabled={!may || !name.trim() || !address || unread || Boolean(refusal)}>
            Register it
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
