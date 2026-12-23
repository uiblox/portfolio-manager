import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money, pct, type TradeLog, type TradeSide } from "../api";
import { evaluate, pickWinner, type TradeResult } from "../trade";
import ErrorText from "../components/ErrorText";

interface Side { ticker: string; name: string; current: string; quantity: string; entry: string; target: string; stop: string; low52: string }
const blank: Side = { ticker: "", name: "", current: "", quantity: "", entry: "", target: "", stop: "", low52: "" };
const n = (s: string) => (s.trim() === "" ? undefined : Number(s));

function Column({ side, set, result, winner, autoLookup }: { side: Side; set: (s: Side) => void; result: TradeResult; winner: boolean; autoLookup?: boolean }) {
  const lookup = useMutation({
    mutationFn: () => api.quote(side.ticker.trim()),
    onSuccess: (q) =>
      set({ ...side, ticker: q.ticker, name: q.name ?? "", current: String(q.price), low52: q.fiftyTwoWeekLow !== undefined ? String(q.fiftyTwoWeekLow) : side.low52 }),
  });
  // arriving from the watchlist: fetch the quote once so price and 52-week low are prefilled
  useEffect(() => { if (autoLookup && side.ticker) lookup.mutate(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const field = (key: keyof Side, label: string, hint?: string) => (
    <label className="field">
      <span>{label}{hint && <small className="muted"> {hint}</small>}</span>
      <input type="number" step="any" min="0" value={side[key]} onChange={(e) => set({ ...side, [key]: e.target.value })} />
    </label>
  );
  const row = (label: string, v: string, cls = "") => <tr><td>{label}</td><td className={"r " + cls}>{v}</td></tr>;
  return (
    <div className={"card evalcol" + (winner ? " winner" : "")}>
      {winner && <div className="badge">Better trade</div>}
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (side.ticker.trim()) lookup.mutate(); }}>
        <input placeholder="Ticker" value={side.ticker} onChange={(e) => set({ ...side, ticker: e.target.value.toUpperCase() })} style={{ width: 110 }} />
        <button type="submit" disabled={lookup.isPending || !side.ticker.trim()}>{lookup.isPending ? "Loading…" : "Look up"}</button>
        <ErrorText error={lookup.error} />
      </form>
      {side.name && <p className="muted">{side.name}{side.current && ` · current ${money(Number(side.current))}`}</p>}
      {field("quantity", "Quantity (shares)")}
      {field("entry", "Target entry price")}
      {field("target", "Target sale price")}
      {field("stop", "Stop price")}
      {field("low52", "Latest low (past year)", "auto-filled, editable")}
      {result.warnings.map((w) => <p key={w} className="error">{w}</p>)}
      <table>
        <tbody>
          {row("Total cost (qty × entry)", result.total === null ? "—" : money(result.total))}
          {row("Profit if target hit", result.profitPct === null ? "—" : pct(result.profitPct), result.profitPct !== null && result.profitPct > 0 ? "pos" : "neg")}
          {row("Profit amount", result.profitAmt === null ? "—" : money(result.profitAmt), result.profitAmt !== null && result.profitAmt > 0 ? "pos" : "neg")}
          {row("Loss if stopped out", result.riskPct === null ? "—" : pct(result.riskPct), "neg")}
          {row("Loss amount", result.lossAmt === null ? "—" : money(result.lossAmt), "neg")}
          {row("Reward : risk", result.rewardRisk === null ? "—" : `${result.rewardRisk.toFixed(2)} : 1`)}
          {row("Entry above 52-wk low", result.aboveLowPct === null ? "—" : pct(result.aboveLowPct))}
          {row("Entry vs current price", result.entryVsCurrentPct === null ? "—" : pct(result.entryVsCurrentPct))}
        </tbody>
      </table>
    </div>
  );
}

const toInput = (s: TradeSide) => ({ quantity: s.quantity, entry: s.entry, target: s.target, stop: s.stop, low52: s.low52, current: s.current });
const toSide = (s: TradeSide): Side => ({
  ticker: s.ticker, name: s.name, current: s.current === null ? "" : String(s.current),
  quantity: s.quantity === null ? "" : String(s.quantity), entry: String(s.entry), target: String(s.target), stop: String(s.stop), low52: s.low52 === null ? "" : String(s.low52),
});
const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function TradeLogs({ onLoad }: { onLoad: (l: TradeLog) => void }) {
  const qc = useQueryClient();
  const { data: logs = [], error } = useQuery({ queryKey: ["tradeLogs"], queryFn: api.tradeLogs });
  const del = useMutation({ mutationFn: api.deleteTradeLog, onSuccess: () => qc.invalidateQueries({ queryKey: ["tradeLogs"] }) });
  const days = new Map<string, TradeLog[]>();
  for (const l of logs) days.set(dayKey(l.createdAt), [...(days.get(dayKey(l.createdAt)) ?? []), l]);

  return (
    <>
      <h3 style={{ marginTop: 24 }}>Comparison log</h3>
      <ErrorText error={error ?? del.error} />
      {!logs.length && <p className="empty">No saved comparisons yet. Use “Save to log” after comparing two trades.</p>}
      {[...days].map(([key, entries]) => (
        <div key={key} className="logday">
          <h4>{new Date(entries[0].createdAt).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</h4>
          <table>
            <tbody>
              {entries.map((l) => {
                const [ra, rb] = [evaluate(toInput(l.sides[0])), evaluate(toInput(l.sides[1]))];
                const w = pickWinner(ra, rb);
                const cell = (i: 0 | 1, r: TradeResult) => (
                  <td>
                    <strong>{l.sides[i].ticker}</strong>{w === i && <span className="pos"> ✓</span>}
                    <div className="muted">
                      {l.sides[i].quantity !== null && `${l.sides[i].quantity} sh · `}{money(l.sides[i].entry)} → {money(l.sides[i].target)}, stop {money(l.sides[i].stop)}{r.total !== null && ` · total ${money(r.total)}`}
                      {r.rewardRisk !== null && ` · ${r.rewardRisk.toFixed(2)}:1 · ${pct(r.profitPct)}`}
                    </div>
                  </td>
                );
                return (
                  <tr key={l.id}>
                    <td className="muted">{new Date(l.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</td>
                    {cell(0, ra)}{cell(1, rb)}
                    <td className="muted">{l.note}</td>
                    <td className="r actions">
                      <button className="ghost" onClick={() => onLoad(l)}>Load</button>
                      <button className="ghost danger" onClick={() => { if (confirm(`Delete ${l.sides[0].ticker} vs ${l.sides[1].ticker}?`)) del.mutate(l.id); }}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}

export default function TradeEvaluator() {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [params] = useSearchParams();
  const fromWatch = (params.get("ticker") ?? "").toUpperCase();
  const [sides, setSides] = useState<[Side, Side]>([
    fromWatch ? { ...blank, ticker: fromWatch, entry: params.get("entry") ?? "" } : blank,
    blank,
  ]);
  const results = sides.map((s) =>
    evaluate({ quantity: n(s.quantity), entry: n(s.entry), target: n(s.target), stop: n(s.stop), low52: n(s.low52) ?? null, current: n(s.current) ?? null }),
  ) as [TradeResult, TradeResult];
  const w = pickWinner(results[0], results[1]);
  const label = (i: 0 | 1) => sides[i].ticker || `Ticker ${i + 1}`;
  const set = (i: 0 | 1) => (s: Side) => setSides((p) => (i === 0 ? [s, p[1]] : [p[0], s]));

  const complete = sides.every((x) => x.ticker.trim() && [x.quantity, x.entry, x.target, x.stop].every((v) => n(v) !== undefined && Number(v) > 0));
  const save = useMutation({
    mutationFn: () => {
      const side = (s: Side): TradeSide => ({
        ticker: s.ticker.trim(), name: s.name, current: n(s.current) ?? null,
        quantity: Number(s.quantity), entry: Number(s.entry), target: Number(s.target), stop: Number(s.stop), low52: n(s.low52) ?? null,
      });
      return api.saveTradeLog({ sides: [side(sides[0]), side(sides[1])], note });
    },
    onSuccess: () => { setNote(""); qc.invalidateQueries({ queryKey: ["tradeLogs"] }); },
  });

  return (
    <>
      <h2>Trade evaluator</h2>
      <p className="muted">Compare two trade setups. The better trade has the higher reward-to-risk ratio (profit to target ÷ loss to stop); ties go to the larger profit %.</p>
      <div className="evalgrid">
        <Column side={sides[0]} set={set(0)} result={results[0]} winner={w === 0} autoLookup={!!fromWatch} />
        <Column side={sides[1]} set={set(1)} result={results[1]} winner={w === 1} />
      </div>
      <div className="card verdict">
        {w === null
          ? "Enter entry, target and stop for both tickers (target > entry > stop) to compare."
          : <>
              <strong>{label(w)}</strong> is the better setup: {results[w].rewardRisk!.toFixed(2)}:1 reward/risk and {pct(results[w].profitPct)} profit,
              versus {results[w === 0 ? 1 : 0].rewardRisk!.toFixed(2)}:1 and {pct(results[w === 0 ? 1 : 0].profitPct)} for {label(w === 0 ? 1 : 0)}.
            </>}
      </div>
      <form className="form" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 260 }} />
        <button type="submit" disabled={!complete || save.isPending}>Save to log</button>
        <ErrorText error={save.error} />
      </form>
      <TradeLogs onLoad={(l) => { setSides([toSide(l.sides[0]), toSide(l.sides[1])]); window.scrollTo({ top: 0 }); }} />
    </>
  );
}
