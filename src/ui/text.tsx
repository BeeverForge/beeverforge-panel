// A server sentence, drawn as the server wrote it: `backticks` mark a command or a name to copy,
// so they become code rather than reaching the screen as punctuation. A command the people here cannot run is
// not drawn (`useOffers`): the deployment's sentence is, or nothing with `aside`.
import { useOffers } from "../api/offers";

export function capitalise(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function Said({ text, aside }: { text: string; aside?: boolean }) {
  const parts = useOffers().said(text, aside).split(/`([^`]+)`/);
  return (
    <>
      {parts.map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}
    </>
  );
}
