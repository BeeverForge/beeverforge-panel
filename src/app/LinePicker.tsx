// Every line, filtered as it is typed, each with the word the server gives it. Loaded the first
// time somebody opens it.
import { Command } from "cmdk";
import { useEffect, useRef } from "react";
import type { FloorVerdict } from "../api/types";
import { Dot } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { toneOfVerdict } from "./tone";
import s from "./linebar.module.css";

export interface PickableLine {
  name: string;
  verdict?: FloorVerdict;
}

export default function LinePicker({ current, lines, onPick }: { current: string; lines: PickableLine[]; onPick: (name: string) => void }) {
  const find = useRef<HTMLInputElement>(null);
  // It arrives after the panel has opened and taken the focus.
  useEffect(() => find.current?.focus(), []);
  return (
    <Command label="Lines" loop defaultValue={current} className={s.command}>
      <div className={s.findRow}>
        <Icon name="search" size={14} />
        <Command.Input ref={find} className={s.find} placeholder="Find a line" />
      </div>
      <Command.List className={s.lines}>
        <Command.Empty className={s.none}>No line matches.</Command.Empty>
        {lines.map((line) => (
          <Command.Item key={line.name} value={line.name} className={s.line} onSelect={() => onPick(line.name)}>
            <Dot tone={toneOfVerdict(line.verdict)} />
            <span className={s.lineName}>{line.name}</span>
            {line.verdict && (
              <span className={s.lineWord} data-level={line.verdict.level} data-running={line.verdict.cause === "running" || undefined}>
                {line.verdict.short.toLowerCase()}
              </span>
            )}
            <span className={s.here}>
              {line.name === current && (
                <>
                  <Icon name="check" size={13} />
                  <span className="sr-only">current line</span>
                </>
              )}
            </span>
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
}
