import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money, pct, type WatchItem } from "../api";
import ErrorText from "../components/ErrorText";

const NEAR_TARGET = 0.1; // within 10% above the target buy price

/** "hit" = at or below target, "near" = above target but within 10%. */
const proximity = (pctFromTarget: number | null) =>
  pctFromTarget === null ? null : pctFromTarget <= 0 ? "hit" : pctFromTarget <= NEAR_TARGET ? "near" : null;

export default function Watchlist() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, error } = useQuery({ queryKey: ["watchlist"], queryFn: api.watchlist });
  const items = data?.items ?? [];
  // null = your own (drag) order; otherwise sort by % from target. Rows without a target/price always sink to the bottom.
  const [sortDir, setSortDir] = useState<"asc" | "desc" | null>(null);
  const sorted = sortDir !== null;
  const shown = useMemo(() => {
    if (!sortDir) return items;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...items].sort((a, b) => {
      if (a.pctFromTarget === null && b.pctFromTarget === null) return 0;
      if (a.pctFromTarget === null) return 1;
      if (b.pctFromTarget === null) return -1;
      return (a.pctFromTarget - b.pctFromTarget) * dir;
    });
  }, [items, sortDir]);
  const cycleSort = () => setSortDir((d) => (d === null ? "asc" : d === "asc" ? "desc" : null));
  const [editing, setEditing] = useState<WatchItem | null>(null);
  const [ticker, setTicker] = useState("");
  const [target, setTarget] = useState("");
  const [notes, setNotes] = useState("");

  const reset = () => { setEditing(null); setTicker(""); setTarget(""); setNotes(""); };
  const refresh = () => qc.invalidateQueries({ queryKey: ["watchlist"] });
  const targetPrice = target.trim() === "" ? null : Number(target);
  const save = useMutation({
    mutationFn: async () => {
      if (editing) await api.saveWatch(editing.id, { targetPrice, notes });
      else await api.addWatch({ ticker, targetPrice, notes });
    },
    onSuccess: () => { reset(); refresh(); },
  });
  const del = useMutation({ mutationFn: api.deleteWatch, onSuccess: refresh });
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const reorder = useMutation({
    mutationFn: api.reorderWatch,
    onMutate: async (ids: number[]) => {
      // optimistic: show the new order immediately, roll back on failure
      await qc.cancelQueries({ queryKey: ["watchlist"] });
      const prev = qc.getQueryData<typeof data>(["watchlist"]);
      if (prev) qc.setQueryData(["watchlist"], { ...prev, items: ids.map((id) => prev.items.find((i) => i.id === id)!) });
      return { prev };
    },
    onError: (_e, _ids, ctx) => { if (ctx?.prev) qc.setQueryData(["watchlist"], ctx.prev); },
    onSettled: refresh,
  });
  const move = (id: number, toIndex: number) => {
    const ids = items.map((i) => i.id);
    const from = ids.indexOf(id);
    if (from < 0 || toIndex < 0 || toIndex >= ids.length || from === toIndex) return;
    ids.splice(toIndex, 0, ...ids.splice(from, 1));
    reorder.mutate(ids);
  };
  const reprice = useMutation({ mutationFn: api.refreshPrices, onSuccess: refresh });

  const evaluate = (w: WatchItem) => {
    const p = new URLSearchParams({ ticker: w.ticker });
    if (w.targetPrice) p.set("entry", String(w.targetPrice));
    navigate(`/evaluator?${p}`);
  };

  return (
    <>
      <div className="toolbar">
        <h2>Watchlist</h2>
        <span className="spacer" />
        <button onClick={() => reprice.mutate()} disabled={reprice.isPending}>{reprice.isPending ? "Refreshing…" : "Refresh prices"}</button>
      </div>
      <p className="muted">Tickers you're tracking. Set a target buy price to see how far the market is from it, then send a ticker to the <Link to="/evaluator">Trade Evaluator</Link>.</p>
      <p className="legend-row">
        <span className="swatch watch-hit" /> At or below target buy price
        <span className="swatch watch-near" /> Within 10% above target
      </p>
      {sorted && (
        <p className="muted">
          Sorted by % from target — drag reordering is paused. <button className="ghost" onClick={() => setSortDir(null)}>Back to my order</button>
        </p>
      )}
      <form className="card form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input placeholder="Ticker" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} required disabled={!!editing} style={{ width: 100 }} />
        <input type="number" step="any" min="0" placeholder="Target buy price (optional)" value={target} onChange={(e) => setTarget(e.target.value)} style={{ width: 210 }} />
        <input placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minWidth: 240 }} />
        <button type="submit">{editing ? "Save" : "Add to watchlist"}</button>
        {editing && <button type="button" className="ghost" onClick={reset}>Cancel</button>}
        <ErrorText error={save.error} />
      </form>
      <ErrorText error={error ?? del.error ?? reprice.error ?? reorder.error} />
      {(data?.priceError || (reprice.data && !reprice.data.ok)) && (
        <p className="error">Price problem: {data?.priceError ?? reprice.data?.error}. Showing last known prices.</p>
      )}
      <table>
        <thead>
          <tr><th style={{ width: 28 }} /><th>Ticker</th><th className="r">Price</th><th className="r">Target buy</th><th
              className="r sortable"
              onClick={cycleSort}
              aria-sort={sortDir === "asc" ? "ascending" : sortDir === "desc" ? "descending" : "none"}
              title="Sort by % from target (click to cycle: closest to buying first, farthest first, your order)"
            >
              From target{sortDir === "asc" ? " ▲" : sortDir === "desc" ? " ▼" : <span className="muted"> ⇅</span>}
            </th><th>Notes</th><th /></tr>
        </thead>
        <tbody>
          {shown.map((w) => {
            const prox = proximity(w.pctFromTarget);
            const hit = prox === "hit";
            return (
              <tr
                key={w.id}
                draggable={!sorted}
                className={(prox ? `watch-${prox} ` : "") + (dragId === w.id ? "dragging " : "") + (overId === w.id && dragId !== w.id ? "dropover" : "")}
                onDragStart={(e) => { if (sorted) return e.preventDefault(); setDragId(w.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(w.id)); }}
                onDragOver={(e) => { if (dragId !== null) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overId !== w.id) setOverId(w.id); } }}
                onDrop={(e) => { e.preventDefault(); if (dragId !== null) move(dragId, items.findIndex((i) => i.id === w.id)); setDragId(null); setOverId(null); }}
                onDragEnd={() => { setDragId(null); setOverId(null); }}
              >
                <td
                  className={"handle" + (sorted ? " disabled" : "")}
                  tabIndex={0}
                  role="button"
                  aria-label={`Reorder ${w.ticker}. Alt plus up or down arrow moves it.`}
                  title={sorted ? "Clear the From target sort to reorder" : "Drag to reorder (or Alt+↑ / Alt+↓)"}
                  onKeyDown={(e) => {
                    if (sorted || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                    e.preventDefault();
                    move(w.id, items.findIndex((i) => i.id === w.id) + (e.key === "ArrowUp" ? -1 : 1));
                  }}
                >⋮⋮</td>
                <td>
                  <strong>{w.ticker}</strong>{w.owned && <span className="chip" style={{ marginLeft: 6 }} title="You already hold this ticker">owned</span>}
                  {w.name && <div className="muted">{w.name}</div>}
                </td>
                <td className="r">{money(w.price)}{w.price !== null && w.priceStale && <span title="Price may be out of date"> ⚠</span>}</td>
                <td className="r">{money(w.targetPrice)}</td>
                <td className={"r " + (hit ? "pos" : "")}>
                  {w.pctFromTarget === null ? "—" : hit ? `at target (${pct(w.pctFromTarget)})` : `${pct(w.pctFromTarget)} above${prox === "near" ? " · near" : ""}`}
                </td>
                <td>{w.notes}</td>
                <td className="r actions">
                  <button className="ghost" onClick={() => evaluate(w)}>Evaluate</button>
                  <button className="ghost" onClick={() => { setEditing(w); setTicker(w.ticker); setTarget(w.targetPrice ? String(w.targetPrice) : ""); setNotes(w.notes); }}>Edit</button>
                  <button className="ghost danger" onClick={() => { if (confirm(`Remove ${w.ticker} from the watchlist?`)) del.mutate(w.id); }}>Remove</button>
                </td>
              </tr>
            );
          })}
          {!items.length && <tr><td colSpan={7} className="empty">Nothing on the watchlist yet.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
