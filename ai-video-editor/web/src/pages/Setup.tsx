import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type DependencyCheck } from "../api/client";

export default function Setup() {
  const [checks, setChecks] = useState<DependencyCheck[] | null>(null);
  const [ready, setReady] = useState(false);
  const navigate = useNavigate();

  function load() {
    setChecks(null);
    api.setup().then((r) => {
      setChecks(r.checks);
      setReady(r.ready);
    });
  }

  useEffect(load, []);

  return (
    <div className="page">
      <div className="topbar">
        <div className="brand">
          <span className="dot" />
          SETUP
        </div>
        <button className="subtle" onClick={() => navigate("/")}>Back to projects</button>
      </div>
      <div className="container">
        <h1 style={{ fontSize: 20 }}>Dependency check</h1>
        <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
          This app processes real video on your machine. Here's what it found — you don't need to know how any of
          this works, just follow the install command for anything marked required.
        </p>

        <div className="panel">
          {checks === null && <div className="empty-state">Checking your system…</div>}
          {checks?.map((c) => (
            <div className="dep-row" key={c.id}>
              <span className={`badge ${c.installed ? "ok" : c.required ? "err" : "warn"}`}>
                {c.installed ? "Installed" : c.required ? "Missing" : "Optional"}
              </span>
              <div style={{ flex: 1 }}>
                <div className="name">{c.name}</div>
                <div className="purpose">{c.purpose}</div>
                {c.version && <div className="purpose">{c.version}</div>}
                {!c.installed && (
                  <div className="purpose">
                    Install: <code>{c.installHint}</code>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="row">
          <button className="primary" onClick={() => navigate("/")} disabled={!ready}>
            {ready ? "Continue to projects" : "Core dependencies missing"}
          </button>
          <button onClick={load}>Re-check</button>
          {!ready && <span className="badge warn">You can still explore the app — transcription/graphics fall back to placeholders.</span>}
        </div>
      </div>
    </div>
  );
}
