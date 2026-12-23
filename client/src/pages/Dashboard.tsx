import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { api, money, num, pct, type Group, type SectorGroup, type SummaryHolding } from "../api";
import { shades } from "../colors";
import ErrorText from "../components/ErrorText";
import LabelChip from "../components/LabelChip";

const PALETTE = ["#2563eb", "#16a34a", "#d97706", "#9333ea", "#dc2626", "#0891b2", "#db2777", "#65a30d", "#4b5563", "#ea580c"];

function Allocation({ title, data }: { title: string; data: Group[] }) {
  return (
    <div className="card">
      <h3>{title}</h3>
      {!data.length ? <p className="empty">No data</p> : (
        <>
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80} paddingAngle={1}>
                {data.map((g, i) => <Cell key={g.name} fill={g.color ?? PALETTE[i % PALETTE.length]} />)}
              </Pie>
              <Tooltip formatter={(v: number) => money(v)} />
            </PieChart>
          </ResponsiveContainer>
          <ul className="legend">
            {data.slice(0, 8).map((g, i) => (
              <li key={g.name}>
                <span className="dot" style={{ background: g.color ?? PALETTE[i % PALETTE.length] }} />
                {g.name}<span className="r">{pct(g.weight)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Nested donut: inner ring = sectors, outer ring = stocks shaded from their sector's color. */
function SectorView({ data }: { data: SectorGroup[] }) {
  const colored = data.map((s) => {
    const sh = shades(s.color, s.tickers.length);
    return { ...s, tickers: s.tickers.map((t, i) => ({ ...t, color: sh[i] })) };
  });
  const outer = colored.flatMap((s) => s.tickers.map((t) => ({ name: `${t.ticker} (${s.name})`, value: t.value, color: t.color })));
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3>By sector</h3>
      {!colored.length ? <p className="empty">No data</p> : (
        <div className="sectorview">
          <ResponsiveContainer width="100%" height={320}>
            <PieChart>
              <Pie data={colored} dataKey="value" nameKey="name" outerRadius={75} stroke="none">
                {colored.map((s) => <Cell key={s.name} fill={s.color} />)}
              </Pie>
              <Pie data={outer} dataKey="value" nameKey="name" innerRadius={82} outerRadius={125} stroke="none">
                {outer.map((o) => <Cell key={o.name} fill={o.color} />)}
              </Pie>
              <Tooltip formatter={(v: number) => money(v)} />
            </PieChart>
          </ResponsiveContainer>
          <div className="sectorlist">
            {colored.map((s) => (
              <div key={s.name} className="sectorgroup">
                <div className="sectorhead">
                  <span className="dot" style={{ background: s.color }} /> <strong>{s.name}</strong>
                  <span className="r">{money(s.value)} · {pct(s.weight)}</span>
                </div>
                <ul className="legend">
                  {s.tickers.map((t) => (
                    <li key={t.ticker}>
                      <span className="dot" style={{ background: t.color }} />{t.ticker}
                      <span className="r">{money(t.value)} · {pct(t.weight)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type SortKey = "ticker" | "companyName" | "shares" | "cost" | "value" | "gain" | "weight";

export default function Dashboard() {
  const qc = useQueryClient();
  const [companyId, setCompanyId] = useState(0);
  const [labelId, setLabelId] = useState(0);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "value", dir: -1 });
  const { data: companies = [] } = useQuery({ queryKey: ["companies"], queryFn: api.companies });
  const { data: labels = [] } = useQuery({ queryKey: ["labels"], queryFn: api.labels });
  const summary = useQuery({
    queryKey: ["summary", companyId, labelId],
    queryFn: () => api.summary(companyId || undefined, labelId || undefined),
  });
  const refresh = useMutation({
    mutationFn: api.refreshPrices,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["summary"] }),
  });

  const s = summary.data;
  const rows = useMemo(() => {
    if (!s) return [];
    const val = (r: SummaryHolding) => (sort.key === "value" ? r.value ?? r.cost : sort.key === "gain" ? r.gain ?? -Infinity : r[sort.key]);
    return [...s.holdings].sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number)) * sort.dir;
    });
  }, [s, sort]);

  const th = (key: SortKey, label: string, right = true) => (
    <th className={(right ? "r " : "") + "sortable"} onClick={() => setSort((p) => ({ key, dir: p.key === key ? (-p.dir as 1 | -1) : -1 }))}>
      {label}{sort.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
    </th>
  );
  const gainClass = (n: number | null) => (n === null ? "" : n >= 0 ? "pos" : "neg");

  return (
    <>
      <div className="toolbar">
        <h2>Portfolio</h2>
        <select value={companyId} onChange={(e) => setCompanyId(Number(e.target.value))} aria-label="Company">
          <option value={0}>All companies</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={labelId} onChange={(e) => setLabelId(Number(e.target.value))} aria-label="Label">
          <option value={0}>All labels</option>
          {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <span className="spacer" />
        <span className="muted">
          {s?.pricesAsOf ? `Prices as of ${new Date(s.pricesAsOf).toLocaleTimeString()}` : "No prices yet"}
        </span>
        <button onClick={() => refresh.mutate()} disabled={refresh.isPending}>{refresh.isPending ? "Refreshing…" : "Refresh prices"}</button>
      </div>
      <ErrorText error={summary.error} />
      {refresh.data && !refresh.data.ok && <p className="error">Price refresh problem: {refresh.data.error}. Showing last known prices.</p>}
      {s?.priceError && <p className="error">Price problem: {s.priceError}. Unpriced positions are valued at cost.</p>}

      {s && (
        <>
          <div className="stats">
            <div className="card"><span className="muted">Market value</span><strong>{money(s.totals.value)}</strong></div>
            <div className="card"><span className="muted">Cost basis</span><strong>{money(s.totals.cost)}</strong></div>
            <div className="card"><span className="muted">Gain / loss</span>
              <strong className={gainClass(s.totals.gain)}>{money(s.totals.gain)} ({pct(s.totals.gainPct)})</strong></div>
          </div>
          <div className="charts">
            <Allocation title="By ticker" data={s.byTicker} />
            <Allocation title="By company" data={s.byCompany} />
            <Allocation title="By label" data={s.byLabel} />
          </div>
          <SectorView data={s.bySector} />
          <table>
            <thead>
              <tr>
                {th("ticker", "Ticker", false)}{th("companyName", "Company", false)}{th("shares", "Shares")}
                <th className="r">Avg cost</th><th className="r">Price</th>
                {th("value", "Value")}{th("gain", "Gain / loss")}{th("weight", "Weight")}<th>Labels</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => (
                <tr key={h.id}>
                  <td><strong>{h.ticker}</strong></td><td>{h.companyName}</td>
                  <td className="r">{num(h.shares)}</td><td className="r">{money(h.avgCost)}</td>
                  <td className="r">{money(h.price)}{h.price !== null && h.priceStale && <span title="Price may be out of date"> ⚠</span>}</td>
                  <td className="r">{money(h.value)}</td>
                  <td className={"r " + gainClass(h.gain)}>{h.gain === null ? "—" : `${money(h.gain)} (${pct(h.gainPct)})`}</td>
                  <td className="r">{pct(h.weight)}</td>
                  <td>{h.labels.map((l) => <LabelChip key={l.id} label={l} />)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} className="empty">No holdings match. Add companies and holdings to get started.</td></tr>}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
