// The floor with no line on it, and why: the deployment has no project, or the server lists none for
// this identity. Both read as the same empty list, and only `whoami` tells them apart (#468).
import { useQuery } from "@tanstack/react-query";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import { NEW_LINE, useLineOffer } from "./lineOffer";
import s from "./floor.module.css";

export function NoLines() {
  const me = useQuery(q.whoami());
  const offer = useLineOffer();
  const { offers, shell, said } = useOffers();
  const button = offers("register_project");
  if (!me.data) {
    if (!me.isError) return <p>No production line is listed. Reading who is signed in…</p>;
    return (
      <>
        <p>No production line is listed.</p>
        <p className={s.dim}>Who is signed in could not be read, so this does not say whether the deployment has none or this identity is shown none. {me.error?.message}</p>
      </>
    );
  }
  if (Array.isArray(me.data.projects)) {
    const who = me.data.display || me.data.id;
    const reaches = me.data.projects;
    return (
      <>
        <p>
          {who ? (
            <>
              You are signed in as <strong>{who}</strong>, and the server lists no production line for this identity.
            </>
          ) : (
            "The server lists no production line for the identity you are signed in with."
          )}
        </p>
        <p className={s.dim}>{reaches.length ? `It reaches only ${reaches.join(", ")}, and no line of that name is registered here.` : "It reaches no project."} Ask the deployment&apos;s administrator for access to a line.</p>
      </>
    );
  }
  return (
    <>
      <p>No project is registered on this deployment yet.</p>
      {offer.state === "allowed" && (
        <p className={s.dim}>
          {/* The ways this deployment offers: the button, the command, or neither (#364). */}
          {!button && shell !== null ? (
            shell
          ) : (
            <>
              Register one with {button && <><strong>{NEW_LINE}</strong>, the button under this table</>}
              {shell === null && <>{button && ", or with "}<code>beeverforge project init &lt;name&gt; &lt;path&gt;</code></>}.
            </>
          )}
        </p>
      )}
      {offer.state === "refused" && <p className={s.dim}>{offer.why ? `This identity may not register one: ${said(offer.why)}` : "This identity may not register one. Ask the deployment's administrator."}</p>}
    </>
  );
}