import { createContext } from "react";

/** Opens the product dock from a card's or a pull request's drawer (#416); null where the page does
 *  not offer the dock (the shell decides, as for its own button: `productDockOffered`). */
export const AskTheProductContext = createContext<(() => void) | null>(null);
