import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money, num, type Holding } from "../api";
import ErrorText from "../components/ErrorText";
import LabelChip from "../components/LabelChip";

const blank = { companyId: 0, ticker: "", shares: "", avgCost: "", notes: "", labelIds: [] as number[], sectorId: 0 };

export default function Holdings() {
  const qc = useQueryClient();
  const { data: companies = [] } = useQuery({ queryKey: ["companies"], queryFn: api.companies });
  const { data: labels = [] } = useQuery({ queryKey: ["labels"], queryFn: api.labels });
  const { data: sectors = [] } = useQuery({ queryKey: ["sectors"], queryFn: api.sectors });
  const { data: holdings = [] } = useQuery({ queryKey: ["holdings"], queryFn: api.holdings });
  const [editing, setEditing] = useState<Holding | null>(null);
  const [f, setF] = useState(blank);
  const [newLabel, setNewLabel] = useState("");

  const refresh = () => qc.invalidateQueries();
  const reset = () => { setEditing(null); setF({ ...blank, companyId: f.companyId }); };
  const save = useMutation({
    mutationFn: () =>
      api.saveHolding(editing?.id, {
        companyId: f.companyId || companies[0]?.id,
        ticker: f.ticker, shares: Number(f.shares), avgCost: Number(f.avgCost),
        notes: f.notes, labelIds: f.labelIds, sectorId: f.sectorId || null,
      }),
    onSuccess: () => { reset(); refresh(); },
  });
  const del = useMutation({ mutationFn: api.deleteHolding, onSuccess: refresh });
  const addLabel = useMutation({
    mutationFn: () => api.saveLabel({ name: newLabel, color: "#6366f1" }),
    onSuccess: (l) => { setF((p) => ({ ...p, labelIds: [...p.labelIds, l.id] })); setNewLabel(""); refresh(); },
  });
  const toggle = (id: number) =>
    setF((p) => ({ ...p, labelIds: p.labelIds.includes(id) ? p.labelIds.filter((x) => x !== id) : [...p.labelIds, id] }));

  if (!companies.length)
    return <><h2>Holdings</h2><p className="empty">Add an asset management company first (Companies tab).</p></>;

  return (
    <>
      <h2>Holdings</h2>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <select value={f.companyId || companies[0].id} onChange={(e) => setF({ ...f, companyId: Number(e.target.value) })}>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input placeholder="Ticker" value={f.ticker} required style={{ width: 90 }}
          onChange={(e) => {
            const ticker = e.target.value;
            // a ticker already held elsewhere keeps its sector unless you change it
            const known = !editing && !f.sectorId ? holdings.find((h) => h.ticker === ticker.trim().toUpperCase())?.sectorId : null;
            setF({ ...f, ticker, sectorId: known ?? f.sectorId });
          }} />
        <select value={f.sectorId} onChange={(e) => setF({ ...f, sectorId: Number(e.target.value) })} aria-label="Sector">
          <option value={0}>No sector</option>
          {sectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input type="number" step="any" min="0" placeholder="Shares" value={f.shares} onChange={(e) => setF({ ...f, shares: e.target.value })} required style={{ width: 110 }} />
        <input type="number" step="any" min="0" placeholder="Avg cost / share" value={f.avgCost} onChange={(e) => setF({ ...f, avgCost: e.target.value })} required style={{ width: 140 }} />
        <input placeholder="Notes (optional)" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        <div className="labelpick">
          {labels.map((l) => (
            <button type="button" key={l.id} className={"pick" + (f.labelIds.includes(l.id) ? " on" : "")} onClick={() => toggle(l.id)}>
              <LabelChip label={l} />
            </button>
          ))}
          <input placeholder="+ new label" value={newLabel} style={{ width: 110 }}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (newLabel.trim()) addLabel.mutate(); } }} />
        </div>
        <button type="submit">{editing ? "Save" : "Add holding"}</button>
        {editing && <button type="button" className="ghost" onClick={reset}>Cancel</button>}
        <ErrorText error={save.error ?? addLabel.error} />
      </form>
      <ErrorText error={del.error} />
      <table>
        <thead><tr><th>Ticker</th><th>Company</th><th>Sector</th><th className="r">Shares</th><th className="r">Avg cost</th><th>Labels</th><th /></tr></thead>
        <tbody>
          {holdings.map((h) => (
            <tr key={h.id}>
              <td><strong>{h.ticker}</strong></td><td>{h.companyName}</td>
              <td>{h.sectorName ? <><span className="dot" style={{ background: h.sectorColor! }} /> {h.sectorName}</> : <span className="muted">—</span>}</td>
              <td className="r">{num(h.shares)}</td><td className="r">{money(h.avgCost)}</td>
              <td>{h.labels.map((l) => <LabelChip key={l.id} label={l} />)}</td>
              <td className="r actions">
                <button className="ghost" onClick={() => {
                  setEditing(h);
                  setF({ companyId: h.companyId, ticker: h.ticker, shares: String(h.shares), avgCost: String(h.avgCost), notes: h.notes, labelIds: h.labels.map((l) => l.id), sectorId: h.sectorId ?? 0 });
                  window.scrollTo({ top: 0 });
                }}>Edit</button>
                <button className="ghost danger" onClick={() => { if (confirm(`Delete ${h.ticker} from ${h.companyName}?`)) del.mutate(h.id); }}>Delete</button>
              </td>
            </tr>
          ))}
          {!holdings.length && <tr><td colSpan={7} className="empty">No holdings yet.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
