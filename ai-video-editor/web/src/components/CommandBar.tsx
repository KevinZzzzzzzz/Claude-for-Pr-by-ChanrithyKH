import { useState } from "react";

export default function CommandBar({ onSubmit, busy }: { onSubmit: (text: string) => Promise<string | undefined>; busy: boolean }) {
  const [text, setText] = useState("");
  const [log, setLog] = useState<string[]>([]);

  async function submit() {
    if (!text.trim() || busy) return;
    const instruction = text.trim();
    setText("");
    const result = await onSubmit(instruction);
    setLog((l) => [`"${instruction}" → ${result ?? "done"}`, ...l].slice(0, 6));
  }

  return (
    <div>
      {log.length > 0 && (
        <div className="command-log">
          {log.map((l, i) => (
            <div className="entry" key={i}>{l}</div>
          ))}
        </div>
      )}
      <div className="command-bar">
        <input
          placeholder="Ask AI to edit… e.g. “move the first graphic lower and make it smaller”"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button className="primary" onClick={submit} disabled={busy}>
          {busy ? <span className="spinner" /> : "Run"}
        </button>
      </div>
    </div>
  );
}
