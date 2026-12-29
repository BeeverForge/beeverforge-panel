import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { LazyMotion, MotionConfig } from "motion/react";
import "@fontsource-variable/archivo/wdth.css";
import "./styles/base.css";
import "./styles/tokens.css";
import { queryClient } from "./app/queryClient";
import { firstReads } from "./app/firstReads";
import { router } from "./app/router";
import { LiveProvider } from "./live/LiveProvider";
import { adoptStoredToken, ensureVisitor } from "./api/http";
import { AuthGate } from "./app/AuthGate";
import { WordsGate } from "./app/WordsGate";
import { adoptPageNonce } from "./app/nonce";

adoptStoredToken();
ensureVisitor();
const nonce = adoptPageNonce();
// Beside the words, not after them.
void firstReads(queryClient);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user" nonce={nonce}>
        <LazyMotion features={() => import("./app/motionFeatures").then((m) => m.default)} strict>
          <AuthGate>
            <WordsGate>
              <LiveProvider>
                <RouterProvider router={router} />
              </LiveProvider>
            </WordsGate>
          </AuthGate>
        </LazyMotion>
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
