import { Link } from "@tanstack/react-router";
import { Note } from "../ui/Button";
import s from "./gate.module.css";

export function NotFound() {
  return (
    <div className={s.nowhere}>
      <h1>Page not found</h1>
      <Note icon="alert">
        There is no page at this address. <Link to="/">Back to the floor</Link>.
      </Note>
    </div>
  );
}