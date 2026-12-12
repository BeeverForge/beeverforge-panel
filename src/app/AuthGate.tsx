// A deployment with a credential asks for it once, in a real form — never a browser prompt — and a
// deployment with a login page sends the browser there.
import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { onAuth, setToken } from "../api/http";
import { keys, WHO_AGAIN_MS } from "../api/queries";
import { Dialog, DialogActions } from "../ui/Dialog";
import { Button } from "../ui/Button";
import { toast } from "../ui/toast";
import { leaveFor, signInAt } from "./signIn";
import s from "../features/answer/answers.module.css";

export function AuthGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [value, setValue] = useState("");

  useEffect(() => {
    let refusedSaid = false;
    // Who this browser is, asked for a burst of refusals once and not again for a moment (#243).
    let asking: Promise<unknown> | null = null;
    let askedAt = -Infinity;
    const off = onAuth((e) => {
      if (e.kind === "login") {
        // Every read refused at once names the sign-in page again: a refusal of it is said once.
        const login = signInAt(e.url, location.pathname + location.search);
        if (login) leaveFor(login);
        else if (!refusedSaid) {
          refusedSaid = true;
          toast.alarm("Sign-in — not opened", "The server named a sign-in page whose address could not be read, so the panel does not go there. Ask whoever runs this deployment to check its sign-in provider.");
        }
      } else if (e.kind === "needs-token") {
        setAsking(true);
      } else if (!asking && Date.now() - askedAt >= WHO_AGAIN_MS) {
        // Not for each refusal: an invalidation cancels the read in flight and starts another, so a
        // page of parallel reads refused together asked `whoami` once per refusal.
        asking = client.invalidateQueries({ queryKey: keys.whoami }).finally(() => {
          askedAt = Date.now();
          asking = null;
        });
      }
    });
    return () => {
      off();
    };
  }, [client]);

  return (
    <>
      {children}
      <Dialog open={asking} onOpenChange={setAsking} title="This deployment asks for a credential" description="Paste the panel token its owner gave you. It is kept in this browser only.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!value.trim()) return;
            setToken(value.trim());
            setAsking(false);
            setValue("");
            void client.invalidateQueries();
          }}
        >
          <label className={s.label} htmlFor="token">
            Panel token
          </label>
          <input id="token" className={s.input} type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
          <DialogActions>
            <Button tier="primary" type="submit" disabled={!value.trim()}>
              Sign in
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
