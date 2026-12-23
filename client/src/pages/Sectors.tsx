import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Sector } from "../api";
import ErrorText from "../components/ErrorText";
import { nextSectorColor } from "../colors";

export default function Sectors() {
  const qc = useQueryClient();
  const { data: sectors = [] } = useQuery({ queryKey: ["sectors"], queryFn: api.sectors });
  const [editing, setEditing] = useState<Sector | null>(null);
  const [name, setName] = useState("");
  // null = use the automatic color; set once the user picks one themselves
  const [picked, setPicked] = useState<string | null>(null);
  const suggested = nextSectorColor(sectors.map((s) => s.color));
  const color = picked ?? (editing ? editing.color : suggested);

  const reset = () => { setEditing(null); setName(""); setPicked(null); };
  const refresh = () => qc.invalidateQueries();
  const save = useMutation({
    mutationFn: () => api.saveSector({ id: editing?.id, name, color }),
    onSuccess: () => { reset(); refresh(); },
  });
  const del = useMutation({ mutationFn: api.deleteSector, onSuccess: refresh });

  return (
    <>
      <h2>Sectors</h2>
      <p className="muted">A sector groups tickers (e.g. “GPUs”) under one color. On the dashboard, each stock in a sector gets its own shade of that color. Assign a sector to a ticker on the Holdings tab.</p>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input placeholder="Sector (e.g. GPUs)" value={name} onChange={(e) => setName(e.target.value)} required />
        <input type="color" value={color} onChange={(e) => setPicked(e.target.value)} aria-label="Sector color" />
        {!editing && picked === null && <span className="muted">Color auto-selected — click to change</span>}
        <button type="submit">{editing ? "Save" : "Add sector"}</button>
        {editing && <button type="button" className="ghost" onClick={reset}>Cancel</button>}
        <ErrorText error={save.error} />
      </form>
      <ErrorText error={del.error} />
      <table>
        <thead><tr><th>Sector</th><th className="r">Tickers</th><th /></tr></thead>
        <tbody>
          {sectors.map((s) => (
            <tr key={s.id}>
              <td><span className="dot" style={{ background: s.color }} /> {s.name}</td>
              <td className="r">{s.tickerCount}</td>
              <td className="r actions">
                <button className="ghost" onClick={() => { setEditing(s); setName(s.name); setPicked(null); }}>Edit</button>
                <button className="ghost danger" onClick={() => {
                  if (confirm(`Delete sector "${s.name}"? Its ${s.tickerCount} ticker(s) become Unassigned.`)) del.mutate(s.id);
                }}>Delete</button>
              </td>
            </tr>
          ))}
          {!sectors.length && <tr><td colSpan={3} className="empty">No sectors yet.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
