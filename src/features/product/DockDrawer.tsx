// The product dock's drawer (#96): the product role's conversation over a project's other pages. It
// mounts the room's own conversation (`Conversation`, the same component and the same socket hook), so
// presence, the room and one's own conversations, staged buttons and the shared thread work here as
// they do there; this file only picks which conversation, and frames it.
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { act } from "../../api/actions";
import { MayUnread } from "../../app/MayUnread";
import { newSession } from "../../live/productSocket";
import { Dialog } from "../../ui/Dialog";
import { Conversation } from "./ProductPage";
import s from "./product.module.css";

const keptSession = (project: string) => `bf.prod.session.${project}`;

export default function DockDrawer({ project, onClose }: { project: string; onClose: () => void }) {
  // The room or one's own conversation, as the product room last had it.
  const [room, setRoom] = useState(() => localStorage.getItem("bf.prod.room") !== "0");
  const [session, setSession] = useState(() => localStorage.getItem(keptSession(project)) ?? "");
  const seeded = useRef(0);
  // The name the role answers to, from the read the room makes (one request serves both).
  const sessions = useQuery({
    queryKey: ["product-act", "product_sessions", project, {}],
    queryFn: () => act("product_sessions", { project }, { reads: true }),
    staleTime: 10_000,
  });
  const { agent = "", keyed } = (sessions.data?.data ?? {}) as { agent?: string; keyed?: boolean };

  const own = () => {
    // A first private conversation is begun here, and kept as the room keeps it.
    if (!session) {
      const id = newSession();
      localStorage.setItem(keptSession(project), id);
      setSession(id);
    }
    setRoom(false);
  };
  const title = room ? "Project room" : "Your conversation";
  const choose = (
    <div className={s.dockChoice} role="group" aria-label="Which conversation">
      <button type="button" className={s.pbtn} aria-pressed={room} onClick={() => setRoom(true)}>
        Room
      </button>
      <button type="button" className={s.pbtn} aria-pressed={!room} onClick={own}>
        Yours
      </button>
    </div>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={`${project}'s product`} description="Talk to the product role from this page" variant="drawer" fill>
      {/* The page's own is under the drawer, where nothing can be pressed. */}
      <div className={s.dockUnread}>
        <MayUnread />
      </div>
      <Conversation
        key={`${project}:${room ? "#room" : session}`}
        dock
        draftKey={`${project}:dock:${room ? "#room" : session}`}
        project={project}
        agent={agent || "the product role"}
        keyed={keyed}
        onRoom={() => setRoom(true)}
        room={room}
        session={session}
        title={title}
        seed={{ text: "", n: 0 }}
        seededRef={seeded}
        covered={false}
        inert={false}
        lead={null}
        tools={choose}
      />
    </Dialog>
  );
}
