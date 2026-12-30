// The page's language (`<html lang>`), which a screen reader reads the page's words by, and a browser offers to
// translate them by. IT IS THE LANGUAGE OF THE TEXTS ON THE PAGE, not the one the person would like them in: under
// `pt-BR` the panel's English is read aloud as if it were Portuguese (WCAG 3.1.1). So what the server says this person
// reads (`whoami.language`, #366) is put there where the panel has texts in that language: today that chooses between the
// Englishes, whose voices differ.
import { useLayoutEffect } from "react";

/** The languages the panel has texts in. A translation adds its own, and finds the person's in `whoami.language`. */
const TEXTS = ["en"];

export function pageLanguage(said: unknown): string {
  try {
    const tag = new Intl.Locale(said as string);
    if (TEXTS.includes(tag.language)) return tag.toString();
  } catch {
    // No tag at all.
  }
  return TEXTS[0]!;
}

export function useServedLanguage(said: unknown) {
  const language = pageLanguage(said);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
}
