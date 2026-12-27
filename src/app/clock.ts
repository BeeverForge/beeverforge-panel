// The time, for what keeps a limit: `Date.now` in the app. In one place, so that a test moves it instead
// of waiting for it (#338).
import { createContext } from "react";

export const Clock = createContext<() => number>(() => Date.now());
