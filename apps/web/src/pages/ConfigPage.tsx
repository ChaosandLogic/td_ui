import { ParamControl } from "../components/ParamControl";
import { useLive } from "../store/LiveStore";

export function ConfigPage() {
  const { plugins, setParam, pulse } = useLive();
  const configPlugins = plugins.filter((p) =>
    p.params.some((x) => x.page === "Config"),
  );

  return (
    <>
      <h1 className="page-title">Config</h1>
      <p className="page-sub">
        Installation settings from Config parameter pages. Changes persist and re-apply when TouchDesigner reconnects.
      </p>

      <div className="param-list">
        {configPlugins.map((plugin) => (
          <section key={plugin.id} className="panel">
            <h2>
              {plugin.name}{" "}
              <span style={{ color: "var(--ink-muted)", fontWeight: 400, fontSize: "0.85rem" }}>
                ({plugin.type})
              </span>
            </h2>
            {plugin.params
              .filter((p) => p.page === "Config")
              .map((p) => (
                <ParamControl
                  key={p.name}
                  param={p}
                  onChange={(v) => setParam(plugin.id, p.name, v)}
                  onPulse={() => pulse(plugin.id, p.name)}
                />
              ))}
          </section>
        ))}
        {!configPlugins.length && (
          <div className="empty">No Config parameters discovered.</div>
        )}
      </div>
    </>
  );
}
