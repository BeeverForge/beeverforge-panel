import s from "./tasks.module.css";

export function Figure({ k, v, note }: { k: string; v: string; note?: string }) {
  return (
    <div>
      <dt>{k}</dt>
      <dd>
        {v}
        {note && <span className={s.muted}> ({note})</span>}
      </dd>
    </div>
  );
}
