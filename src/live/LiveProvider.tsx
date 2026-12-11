import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useScope } from "../api/scope";
import { useWords } from "../api/words";
import { startEngineStream } from "./engine";
import { startFloorSocket, type FloorSocket } from "./floorSocket";

const FollowContext = createContext<(project: string) => void>(() => {});

/** Opens the page's two always-on streams once, for the whole session. Both are the floor's: they
 *  open once the server has said who this is, never for a product-only credential, and close when
 *  the credential under the page becomes one (#247). */
export function LiveProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const socket = useRef<FloorSocket | null>(null);
  // The project on screen, kept for a socket opened after the page asked to follow it.
  const following = useRef("");
  const { streamEnded } = useWords();
  const floor = useScope().floor;

  useEffect(() => {
    if (!floor) return;
    const stopEngine = startEngineStream(client, streamEnded);
    socket.current = startFloorSocket(client);
    if (following.current) socket.current.follow(following.current);
    return () => {
      stopEngine();
      socket.current?.close();
      socket.current = null;
    };
  }, [client, streamEnded, floor]);

  const follow = useCallback((project: string) => {
    following.current = project;
    socket.current?.follow(project);
  }, []);

  return <FollowContext.Provider value={follow}>{children}</FollowContext.Provider>;
}

/** Point the floor socket at the project on screen, so its tech-lead conversation is pushed. With
 *  no project named, it stays on the one it follows. */
export function useFollowProject(project: string) {
  const follow = useContext(FollowContext);
  useEffect(() => {
    if (project) follow(project);
  }, [follow, project]);
}
