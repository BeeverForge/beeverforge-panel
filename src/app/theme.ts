// Which theme the page is in. A choice made in this panel comes first, for good; then what the server says this
// person chose where they sign in (`whoami.theme`, #366); then dark, the default (the product owner's call).
//
// NOTHING WAITS FOR THE SERVER'S. The page opens at once in what it said the last time, kept in this browser apart
// from the person's own choice (`public/theme.js`, before the first paint), and takes what it says now as it comes.
// So a deployment's first visit in a browser opens in the default, and turns when `whoami` answers, which is before any
// page is drawn: the frame may be up by then, and no page is (`Shell`).
import { useLayoutEffect, useSyncExternalStore } from "react";

type Theme = "light" | "dark";

/** Where each is kept, for `public/theme.js` too. */
const CHOSEN = "bf_theme";
const SERVED = "bf_theme_served";

const kept = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
/** Whether it was kept: a browser may refuse. */
function keep(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** A choice this browser would not keep: it lasts the visit. */
let choseUnkept = false;
const choseHere = () => choseUnkept || kept(CHOSEN) === "light" || kept(CHOSEN) === "dark";

const drawn = new Set<() => void>();
const onScreen = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
function show(theme: Theme) {
  if (theme === "light") document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
  drawn.forEach((again) => again());
}

/** The theme on screen, and the switch, which is this person's choice from then on. */
export function useTheme() {
  const theme = useSyncExternalStore((again) => (drawn.add(again), () => void drawn.delete(again)), onScreen);
  const toggle = () => {
    const other = theme === "light" ? "dark" : "light";
    choseUnkept = !keep(CHOSEN, other);
    show(other);
  };
  return [theme, toggle] as const;
}

/** Takes the theme the server says, once `whoami` has answered. One this panel does not know is as good as none. */
export function useServedTheme(answered: boolean, said: unknown) {
  const served = said === "light" || said === "dark" || said === "system" ? said : "";
  // Before the paint that draws what `whoami` lets be drawn.
  useLayoutEffect(() => {
    if (!answered) return;
    keep(SERVED, served);
    if (choseHere()) return;
    if (served !== "system") return show(served || "dark");
    const os = matchMedia("(prefers-color-scheme: light)");
    const follow = () => {
      if (!choseHere()) show(os.matches ? "light" : "dark");
    };
    follow();
    os.addEventListener("change", follow);
    return () => os.removeEventListener("change", follow);
  }, [answered, served]);
}
