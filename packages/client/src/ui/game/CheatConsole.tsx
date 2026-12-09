import { useEffect, useRef, useState } from "react";
import { CHEAT_LIST } from "../../game/cheats";

interface Props {
  /** Run one line; returns what to print. */
  onRun(input: string): string[];
  onClose(): void;
}

interface Entry {
  input: string;
  lines: string[];
}

const HISTORY_KEY = "lanefall.cheatHistory";

function loadHistory(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").slice(-50) : [];
  } catch {
    return [];
  }
}

/**
 * The cheat console, for testing: a command line over the game. Opened and
 * closed with the backquote key (`); up and down walk earlier commands, Tab
 * completes a cheat's name.
 */
export function CheatConsole({ onRun, onClose }: Props) {
  const [text, setText] = useState("");
  const [log, setLog] = useState<Entry[]>([]);
  const [history, setHistory] = useState<string[]>(loadHistory);
  const [back, setBack] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [log]);

  const run = () => {
    const line = text.trim();
    if (!line) return;
    const lines = onRun(line);
    setLog((l) => [...l.slice(-40), { input: line, lines }]);
    const next = [...history.filter((h) => h !== line), line].slice(-50);
    setHistory(next);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch {
      // History is a convenience.
    }
    setText("");
    setBack(-1);
  };

  const recall = (step: number) => {
    if (history.length === 0) return;
    const i = back === -1 ? (step < 0 ? history.length - 1 : -1) : back + step;
    if (i < 0 || i >= history.length) {
      setBack(-1);
      setText("");
      return;
    }
    setBack(i);
    setText(history[i]!);
  };

  const word = text.trimStart().split(/\s+/)[0]?.toLowerCase() ?? "";
  const matches = word && !text.includes(" ") ? CHEAT_LIST.filter((c) => c.name.startsWith(word)) : [];

  return (
    <div className="cheat-console" role="dialog" aria-label="Cheat console">
      <div className="cheat-log">
        {log.length === 0 && (
          <p className="cheat-hint">
            Cheats for testing. Type <b>help</b> for the list; ` or Esc closes.
          </p>
        )}
        {log.map((e, i) => (
          <div key={i} className="cheat-entry">
            <div className="cheat-input">› {e.input}</div>
            {e.lines.map((l, j) => (
              <div key={j} className="cheat-line">
                {l}
              </div>
            ))}
          </div>
        ))}
        <div ref={end} />
      </div>
      {matches.length > 0 && (
        <div className="cheat-suggest">
          {matches.map((c) => (
            <span key={c.name} title={c.help}>
              {c.usage}
            </span>
          ))}
        </div>
      )}
      <input
        ref={input}
        className="cheat-field"
        value={text}
        spellCheck={false}
        autoComplete="off"
        placeholder="help"
        onChange={(e) => {
          setText(e.target.value.replace(/`/g, ""));
          setBack(-1);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") run();
          else if (e.key === "Escape" || e.key === "`") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            recall(-1);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            recall(1);
          } else if (e.key === "Tab") {
            e.preventDefault();
            if (matches.length === 1) setText(matches[0]!.name + " ");
          }
        }}
      />
    </div>
  );
}
