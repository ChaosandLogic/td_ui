import { Preview } from "../components/Preview";
import { ParamControl } from "../components/ParamControl";
import { useLive } from "../store/LiveStore";

export function LivePage() {
  const { plugins, activeSource, setActiveSource, setParam, pulse } = useLive();
  const sources = plugins.filter((p) => p.type === "source");
  const lookPlugins = plugins.filter(
    (p) =>
      p.params.some((x) => x.page === "Look") &&
      (p.type !== "source" || p.id === activeSource || !activeSource),
  );

  return (
    <>
      <h1 className="page-title">Live</h1>
      <p className="page-sub">Tune looks and preview the active source in real time.</p>

      <div className="grid-2">
        <section className="panel">
          <h2>Preview</h2>
          <Preview />
        </section>

        <section className="panel">
          <h2>Source</h2>
          <div className="source-row">
            {sources.length === 0 && <div className="empty">No sources discovered.</div>}
            {sources.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`source-btn ${activeSource === s.id ? "active" : ""}`}
                onClick={() => setActiveSource(s.id)}
              >
                {s.name}
              </button>
            ))}
          </div>

          <h2>Look</h2>
          <div className="param-list">
            {lookPlugins.map((plugin) => {
              const lookParams = plugin.params.filter((p) => p.page === "Look");
              if (!lookParams.length) return null;
              return (
                <div key={plugin.id}>
                  <div
                    style={{
                      fontFamily: "var(--font-display)",
                      fontSize: "0.9rem",
                      margin: "0.5rem 0 0.6rem",
                    }}
                  >
                    {plugin.name}
                  </div>
                  {lookParams.map((p) => (
                    <ParamControl
                      key={`${plugin.id}:${p.name}`}
                      param={p}
                      onChange={(v) => setParam(plugin.id, p.name, v)}
                      onPulse={() => pulse(plugin.id, p.name)}
                    />
                  ))}
                </div>
              );
            })}
            {!lookPlugins.some((p) => p.params.some((x) => x.page === "Look")) && (
              <div className="empty">No Look parameters yet.</div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
