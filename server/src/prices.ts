import type { Db } from "./db.js";

export interface Quote {
  price: number;
  currency?: string;
  name?: string;
}
export type PriceProvider = (tickers: string[]) => Promise<Record<string, Quote>>;

export const STALE_AFTER_MS = 15 * 60 * 1000;

/** Default provider: Yahoo Finance (unofficial, no API key). */
export const yahooProvider: PriceProvider = async (tickers) => {
  const { default: YahooFinance } = await import("yahoo-finance2");
  const yf: any = new (YahooFinance as any)({ suppressNotices: ["yahooSurvey"] });
  const out: Record<string, Quote> = {};
  const results = await Promise.allSettled(tickers.map((t) => yf.quote(t)));
  results.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value && typeof r.value.regularMarketPrice === "number") {
      out[tickers[i]] = {
        price: r.value.regularMarketPrice,
        currency: r.value.currency,
        name: r.value.shortName ?? r.value.longName,
      };
    }
  });
  return out;
};

export interface CachedPrice extends Quote {
  fetchedAt: number;
}

export function readCache(db: Db): Record<string, CachedPrice> {
  const rows = db.prepare("SELECT * FROM price_cache").all() as any[];
  return Object.fromEntries(
    rows.map((r) => [r.ticker, { price: r.price, currency: r.currency, name: r.name, fetchedAt: r.fetched_at }]),
  );
}

/** Fetch prices for tickers that are missing/stale (or all when force). Never throws. */
export async function refreshPrices(
  db: Db,
  provider: PriceProvider,
  tickers: string[],
  force = false,
  now = Date.now(),
): Promise<{ error?: string }> {
  const cache = readCache(db);
  const need = [...new Set(tickers)].filter((t) => force || !cache[t] || now - cache[t].fetchedAt > STALE_AFTER_MS);
  if (!need.length) return {};
  try {
    const quotes = await provider(need);
    const up = db.prepare(
      `INSERT INTO price_cache (ticker, price, currency, name, fetched_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(ticker) DO UPDATE SET price=excluded.price, currency=excluded.currency,
       name=COALESCE(excluded.name, price_cache.name), fetched_at=excluded.fetched_at`,
    );
    db.transaction(() => {
      for (const [t, q] of Object.entries(quotes)) up.run(t, q.price, q.currency ?? null, q.name ?? null, now);
    })();
    const missing = need.filter((t) => !quotes[t]);
    return missing.length ? { error: `No quote for: ${missing.join(", ")}` } : {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Price fetch failed" };
  }
}

export interface QuoteDetail {
  ticker: string;
  name?: string;
  currency?: string;
  price: number;
  fiftyTwoWeekLow?: number;
  fiftyTwoWeekHigh?: number;
}
export type DetailProvider = (ticker: string) => Promise<QuoteDetail | null>;

export const yahooDetailProvider: DetailProvider = async (ticker) => {
  const { default: YahooFinance } = await import("yahoo-finance2");
  const yf: any = new (YahooFinance as any)({ suppressNotices: ["yahooSurvey"] });
  const q = await yf.quote(ticker);
  if (!q || typeof q.regularMarketPrice !== "number") return null;
  return {
    ticker,
    name: q.shortName ?? q.longName,
    currency: q.currency,
    price: q.regularMarketPrice,
    fiftyTwoWeekLow: q.fiftyTwoWeekLow,
    fiftyTwoWeekHigh: q.fiftyTwoWeekHigh,
  };
};
