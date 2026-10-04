import { useState } from "react";
import { buildConfig, MIXED_PORT } from "./core/config";
import { start, stop } from "./core/singbox";
import { waitForVersion } from "./core/clash";
import "./App.css";

// Paste any sing-box outbound here; "direct" works out of the box for testing.
const DEFAULT_OUTBOUND = `{ "type": "direct" }`;

export default function App() {
  const [outbound, setOutbound] = useState(DEFAULT_OUTBOUND);
  const [status, setStatus] = useState("stopped");

  async function onStart() {
    try {
      setStatus("starting…");
      await start(buildConfig(JSON.parse(outbound)), (code) => setStatus(`exited (code ${code}), see devtools console`));
      const { version } = await waitForVersion();
      setStatus(`running · sing-box ${version} · mixed 127.0.0.1:${MIXED_PORT}`);
    } catch (e) {
      setStatus(`error: ${e}`);
    }
  }

  async function onStop() {
    await stop();
    setStatus("stopped");
  }

  return (
    <main className="container">
      <h1>switchyard</h1>
      <label htmlFor="outbound">Outbound (sing-box JSON)</label>
      <textarea id="outbound" rows={10} value={outbound} onChange={(e) => setOutbound(e.target.value)} />
      <div className="row">
        <button onClick={onStart}>Start</button>
        <button onClick={onStop}>Stop</button>
      </div>
      <p role="status">{status}</p>
    </main>
  );
}
