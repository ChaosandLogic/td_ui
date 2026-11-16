import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";

export function PresetsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const [name, setName] = useState("");

  const create = useMutation({
    mutationFn: () => api.createPreset({ name, fromCurrent: true }),
    onSuccess: () => {
      setName("");
      void qc.invalidateQueries({ queryKey: ["presets"] });
    },
  });

  const recall = useMutation({
    mutationFn: (id: string) => api.recallPreset(id),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deletePreset(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["presets"] }),
  });

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.updatePreset(id, { name }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["presets"] }),
  });

  return (
    <>
      <h1 className="page-title">Presets</h1>
      <p className="page-sub">Snapshot the current look and recall it later or from the schedule.</p>

      <div className="toolbar">
        <input
          type="text"
          placeholder="Preset name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          className="btn primary"
          type="button"
          disabled={!name.trim() || create.isPending}
          onClick={() => create.mutate()}
        >
          Save current
        </button>
      </div>

      <section className="panel">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Source</th>
              <th>Params</th>
              <th>Updated</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(data?.presets ?? []).map((p) => (
              <tr key={p.id}>
                <td>
                  <input
                    type="text"
                    defaultValue={p.name}
                    onBlur={(e) => {
                      if (e.target.value !== p.name) {
                        rename.mutate({ id: p.id, name: e.target.value });
                      }
                    }}
                  />
                </td>
                <td>{p.activeSource ?? "—"}</td>
                <td>{p.params.length}</td>
                <td>{new Date(p.updatedAt).toLocaleString()}</td>
                <td>
                  <div className="toolbar" style={{ margin: 0 }}>
                    <button
                      className="btn primary"
                      type="button"
                      onClick={() => recall.mutate(p.id)}
                    >
                      Recall
                    </button>
                    <button
                      className="btn danger"
                      type="button"
                      onClick={() => {
                        if (confirm(`Delete “${p.name}”?`)) remove.mutate(p.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data?.presets.length && <div className="empty">No presets saved yet.</div>}
      </section>
    </>
  );
}
