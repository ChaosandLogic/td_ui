import { useLive } from "../store/LiveStore";

export function StatusPage() {
  const { plugins, health, schedule, connected, activeSource } = useLive();
  const statusPlugins = plugins.filter((p) =>
    p.params.some((x) => x.page === "Status"),
  );

  return (
    <>
      <h1 className="page-title">Status</h1>
      <p className="page-sub">System health and Status-page metrics from TouchDesigner.</p>

      <div className="metric-grid" style={{ marginBottom: "1.25rem" }}>
        <div className="metric">
          <div className="label">Web socket</div>
          <div className="value">{connected ? "Up" : "Down"}</div>
        </div>
        <div className="metric">
          <div className="label">TouchDesigner</div>
          <div className="value">{health.tdConnected ? "Linked" : "Offline"}</div>
        </div>
        <div className="metric">
          <div className="label">OSC</div>
          <div className="value">{health.oscReady ? "Ready" : "Down"}</div>
        </div>
        <div className="metric">
          <div className="label">Preview FPS</div>
          <div className="value">{health.previewFps || "—"}</div>
        </div>
        <div className="metric">
          <div className="label">Active source</div>
          <div className="value" style={{ fontSize: "1.1rem" }}>
            {activeSource ?? "—"}
          </div>
        </div>
        <div className="metric">
          <div className="label">Schedule preset</div>
          <div className="value" style={{ fontSize: "1.1rem" }}>
            {schedule?.activePresetId ?? "—"}
          </div>
        </div>
      </div>

      <div className="param-list">
        {statusPlugins.map((plugin) => (
          <section key={plugin.id} className="panel">
            <h2>{plugin.name}</h2>
            <table className="table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {plugin.params
                  .filter((p) => p.page === "Status")
                  .map((p) => (
                    <tr key={p.name}>
                      <td>{p.label}</td>
                      <td>
                        {Array.isArray(p.value)
                          ? p.value.join(", ")
                          : String(p.value ?? "—")}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>
        ))}
        {!statusPlugins.length && (
          <div className="empty">No Status metrics yet. Connect TouchDesigner to stream health.</div>
        )}
      </div>
    </>
  );
}
