import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";
import { api } from "../api";
import { useLive } from "../store/LiveStore";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SchedulePage() {
  const qc = useQueryClient();
  const { schedule: liveSchedule } = useLive();
  const { data } = useQuery({ queryKey: ["schedules"], queryFn: api.schedules });
  const { data: presetsData } = useQuery({ queryKey: ["presets"], queryFn: api.presets });

  const [name, setName] = useState("");
  const [presetId, setPresetId] = useState("");
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [priority, setPriority] = useState(0);
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  );

  const state = liveSchedule ?? data?.state;
  const rules = data?.rules ?? [];
  const presets = presetsData?.presets ?? [];

  const create = useMutation({
    mutationFn: () =>
      api.createSchedule({
        name,
        presetId,
        days,
        startTime,
        endTime,
        priority,
        timezone,
      }),
    onSuccess: () => {
      setName("");
      void qc.invalidateQueries({ queryKey: ["schedules"] });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteSchedule(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["schedules"] }),
  });

  const setFallback = useMutation({
    mutationFn: (id: string | null) => api.setFallback(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["schedules"] }),
  });

  const clearOverride = useMutation({
    mutationFn: () => api.clearOverride(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["schedules"] }),
  });

  const activeRule = rules.find((r) => r.id === state?.activeRuleId);
  const nextRule = rules.find((r) => r.id === state?.nextRuleId);
  const activePreset = presets.find((p) => p.id === state?.activePresetId);

  const timeline = useMemo(() => {
    // 6 hour blocks for a simple week overview
    const hours = [0, 6, 12, 18];
    return { hours };
  }, []);

  const toggleDay = (d: number) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  return (
    <>
      <h1 className="page-title">Schedule</h1>
      <p className="page-sub">Time-based preset recalls for permanent installs.</p>

      <div className="metric-grid" style={{ marginBottom: "1.25rem" }}>
        <div className="metric">
          <div className="label">Now playing</div>
          <div className="value" style={{ fontSize: "1.05rem" }}>
            {activeRule?.name ?? activePreset?.name ?? "Fallback / idle"}
          </div>
        </div>
        <div className="metric">
          <div className="label">Next up</div>
          <div className="value" style={{ fontSize: "1.05rem" }}>
            {nextRule
              ? `${nextRule.name} @ ${state?.nextAt ? new Date(state.nextAt).toLocaleString() : "—"}`
              : "—"}
          </div>
        </div>
        <div className="metric">
          <div className="label">Override</div>
          <div className="value" style={{ fontSize: "1.05rem" }}>
            {state?.overrideUntil
              ? `Until ${new Date(state.overrideUntil).toLocaleTimeString()}`
              : "Off"}
          </div>
          {state?.overrideUntil && (
            <button className="btn" type="button" style={{ marginTop: 8 }} onClick={() => clearOverride.mutate()}>
              Clear override
            </button>
          )}
        </div>
      </div>

      <section className="panel" style={{ marginBottom: "1.25rem" }}>
        <h2>Weekly overview</h2>
        <div className="week-grid">
          <div />
          {DAY_LABELS.map((d) => (
            <div key={d} className="head">
              {d}
            </div>
          ))}
          {timeline.hours.map((h) => (
            <Fragment key={`row-${h}`}>
              <div className="time">
                {String(h).padStart(2, "0")}:00
              </div>
              {DAY_LABELS.map((_, day) => {
                const dayRules = rules.filter(
                  (r) => r.enabled && r.days.includes(day),
                );
                return (
                  <div key={`${day}-${h}`} className="cell">
                    {dayRules.map((r) => {
                      const [sh] = r.startTime.split(":").map(Number);
                      const [eh] = r.endTime.split(":").map(Number);
                      const blockStart = h;
                      const blockEnd = h + 6;
                      if (eh <= blockStart || sh >= blockEnd) return null;
                      const top = ((Math.max(sh, blockStart) - blockStart) / 6) * 100;
                      const bottom = ((blockEnd - Math.min(eh, blockEnd)) / 6) * 100;
                      return (
                        <div
                          key={r.id}
                          className="block"
                          style={{ top: `${top}%`, bottom: `${bottom}%` }}
                          title={r.name}
                        >
                          {r.name}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </Fragment>
          ))}
        </div>
      </section>

      <div className="grid-2">
        <section className="panel">
          <h2>Add rule</h2>
          <div className="form-grid">
            <label className="full">
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="full">
              Preset
              <select
                value={presetId}
                onChange={(e) => setPresetId(e.target.value)}
              >
                <option value="">Select…</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Start
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </label>
            <label>
              End
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </label>
            <label>
              Priority
              <input
                type="number"
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
              />
            </label>
            <label>
              Timezone
              <input value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            </label>
            <div className="full">
              <div style={{ fontSize: "0.8rem", color: "var(--ink-muted)", marginBottom: 6 }}>
                Days
              </div>
              <div className="days">
                {DAY_LABELS.map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    className={`day-chip ${days.includes(i) ? "on" : ""}`}
                    onClick={() => toggleDay(i)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="full">
              <button
                className="btn primary"
                type="button"
                disabled={!name || !presetId || !days.length || create.isPending}
                onClick={() => create.mutate()}
              >
                Create rule
              </button>
            </div>
          </div>
        </section>

        <section className="panel">
          <h2>Rules</h2>
          <div className="toolbar">
            <label>
              Fallback preset{" "}
              <select
                value={state?.fallbackPresetId ?? ""}
                onChange={(e) =>
                  setFallback.mutate(e.target.value || null)
                }
              >
                <option value="">None</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>When</th>
                <th>Pri</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>
                    {r.days.map((d) => DAY_LABELS[d]).join(" ")} {r.startTime}–{r.endTime}
                  </td>
                  <td>{r.priority}</td>
                  <td>
                    <button
                      className="btn danger"
                      type="button"
                      onClick={() => remove.mutate(r.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rules.length && <div className="empty">No schedule rules yet.</div>}
        </section>
      </div>
    </>
  );
}
