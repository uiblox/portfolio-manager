export interface Company { id: number; name: string; notes: string; holdingCount: number }
export interface Label { id: number; name: string; color: string }
export interface Sector { id: number; name: string; color: string; tickerCount: number }
export interface Holding {
  id: number; companyId: number; companyName: string; ticker: string;
  sectorId: number | null; sectorName: string | null; sectorColor: string | null;
  shares: number; avgCost: number; notes: string; labels: Label[];
}
export interface HoldingInput {
  companyId: number; ticker: string; shares: number; avgCost: number; notes: string; labelIds: number[];
  sectorId?: number | null; // omit to leave the ticker's sector unchanged
}
export interface SummaryHolding extends Holding {
  price: number | null; priceStale: boolean; cost: number; value: number | null;
  gain: number | null; gainPct: number | null; weight: number;
}
export interface Group { name: string; color?: string; value: number; cost: number; weight: number }
export interface SectorGroup {
  id: number | null; name: string; color: string; value: number; cost: number; weight: number;
  tickers: { ticker: string; value: number; cost: number; weight: number }[];
}
export interface Summary {
  totals: { cost: number; value: number; gain: number; gainPct: number | null };
  holdings: SummaryHolding[];
  byTicker: Group[]; byCompany: Group[]; byLabel: Group[]; bySector: SectorGroup[];
  pricesAsOf: number | null; priceError: string | null;
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch("/api" + url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  companies: () => req<Company[]>("GET", "/companies"),
  saveCompany: (c: { id?: number; name: string; notes: string }) =>
    c.id ? req<Company>("PUT", `/companies/${c.id}`, c) : req<Company>("POST", "/companies", c),
  deleteCompany: (id: number) => req<void>("DELETE", `/companies/${id}`),

  labels: () => req<Label[]>("GET", "/labels"),
  saveLabel: (l: { id?: number; name: string; color: string }) =>
    l.id ? req<Label>("PUT", `/labels/${l.id}`, l) : req<Label>("POST", "/labels", l),
  deleteLabel: (id: number) => req<void>("DELETE", `/labels/${id}`),

  sectors: () => req<Sector[]>("GET", "/sectors"),
  saveSector: (s: { id?: number; name: string; color: string }) =>
    s.id ? req<Sector>("PUT", `/sectors/${s.id}`, s) : req<Sector>("POST", "/sectors", s),
  deleteSector: (id: number) => req<void>("DELETE", `/sectors/${id}`),

  holdings: () => req<Holding[]>("GET", "/holdings"),
  saveHolding: (id: number | undefined, h: HoldingInput) =>
    id ? req<Holding>("PUT", `/holdings/${id}`, h) : req<Holding>("POST", "/holdings", h),
  deleteHolding: (id: number) => req<void>("DELETE", `/holdings/${id}`),

  summary: (companyId?: number, labelId?: number) => {
    const p = new URLSearchParams();
    if (companyId) p.set("companyId", String(companyId));
    if (labelId) p.set("labelId", String(labelId));
    return req<Summary>("GET", `/portfolio/summary?${p}`);
  },
  quote: (ticker: string) => req<QuoteDetail>("GET", `/quote/${encodeURIComponent(ticker)}`),
  tradeLogs: () => req<TradeLog[]>("GET", "/trade-logs"),
  saveTradeLog: (b: { sides: [TradeSide, TradeSide]; note: string }) => req<TradeLog>("POST", "/trade-logs", b),
  deleteTradeLog: (id: number) => req<void>("DELETE", `/trade-logs/${id}`),
  watchlist: () => req<{ items: WatchItem[]; priceError: string | null }>("GET", "/watchlist"),
  addWatch: (w: { ticker: string; targetPrice: number | null; notes: string }) => req<WatchItem>("POST", "/watchlist", w),
  saveWatch: (id: number, w: { targetPrice: number | null; notes: string }) => req<void>("PUT", `/watchlist/${id}`, w),
  reorderWatch: (ids: number[]) => req<void>("PUT", "/watchlist/order", { ids }),
  deleteWatch: (id: number) => req<void>("DELETE", `/watchlist/${id}`),
  refreshPrices: () => req<{ ok: boolean; error: string | null }>("POST", "/prices/refresh"),
};

export interface QuoteDetail {
  ticker: string; name?: string; currency?: string; price: number;
  fiftyTwoWeekLow?: number; fiftyTwoWeekHigh?: number;
}

export interface TradeSide {
  ticker: string; name: string; current: number | null;
  quantity: number | null; // null on logs saved before quantity existed
  entry: number; target: number; stop: number; low52: number | null;
}
export interface TradeLog { id: number; createdAt: string; sides: [TradeSide, TradeSide]; note: string }

export interface WatchItem {
  id: number; ticker: string; name: string | null; notes: string; createdAt: string;
  targetPrice: number | null; price: number | null; priceStale: boolean;
  pctFromTarget: number | null; owned: boolean;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (n: number | null) => (n === null ? "—" : usd.format(n));
export const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(1)}%`);
export const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
