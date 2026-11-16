import { NavLink, Outlet } from "react-router-dom";
import { useLive } from "../store/LiveStore";

export function Layout() {
  const { health, connected } = useLive();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          Hand<span>off</span>
        </div>
        <nav className="nav">
          <NavLink to="/" end>
            Live
          </NavLink>
          <NavLink to="/presets">Presets</NavLink>
          <NavLink to="/schedule">Schedule</NavLink>
          <NavLink to="/config">Config</NavLink>
          <NavLink to="/status">Status</NavLink>
        </nav>
        <div className="health-pill">
          <div>
            <span className={`dot ${connected ? "ok" : "bad"}`} />
            Web {connected ? "online" : "offline"}
          </div>
          <div>
            <span className={`dot ${health.tdConnected ? "ok" : "warn"}`} />
            TouchDesigner {health.tdConnected ? "linked" : "disconnected"}
          </div>
          <div>
            <span className={`dot ${health.oscReady ? "ok" : "bad"}`} />
            OSC {health.oscReady ? "ready" : "down"}
          </div>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
