import express from "express";
import cors from "cors";
import { z, ZodError } from "zod";
import type { Db } from "./db.js";
import { refreshPrices, readCache, STALE_AFTER_MS, yahooDetailProvider, type PriceProvider, type DetailProvider } from "./prices.js";

const idParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, "Invalid id");
  return n;
};

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const companySchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  notes: z.string().max(1000).default(""),
});
const labelSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(50),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must be hex like #6366f1").default("#6366f1"),
});
const SECTOR_PALETTE = ["#16a34a", "#2563eb", "#dc2626", "#d97706", "#9333ea", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5", "#0d9488", "#ca8a04"];
/** First palette color not already used by a sector; cycles once every color is taken. */
export function nextSectorColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return SECTOR_PALETTE.find((c) => !taken.has(c)) ?? SECTOR_PALETTE[used.length % SECTOR_PALETTE.length];
}
const sectorSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(50),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must be hex like #16a34a"),
});
const newSectorSchema = sectorSchema.extend({ color: sectorSchema.shape.color.optional() });
const watchSchema = z.object({
  ticker: z.string().trim().min(1, "Ticker is required").max(20).transform((s) => s.toUpperCase()),
  targetPrice: z.number().positive("Target price must be greater than 0").nullable().default(null),
  notes: z.string().max(1000).default(""),
});
const holdingSchema = z.object({
  companyId: z.number().int().positive(),
  ticker: z.string().trim().min(1, "Ticker is required").max(20).transform((s) => s.toUpperCase()),
  shares: z.number().positive("Shares must be greater than 0"),
  avgCost: z.number().min(0, "Cost must be 0 or more"),
  notes: z.string().max(1000).default(""),
  labelIds: z.array(z.number().int().positive()).default([]),
  // omitted = leave the ticker's sector alone; null = clear it
  sectorId: z.number().int().positive().nullable().optional(),
});

const sideSchema = z.object({
  ticker: z.string().trim().min(1, "Ticker is required").max(20).transform((s) => s.toUpperCase()),
  name: z.string().max(200).default(""),
  current: z.number().positive().nullable().default(null),
  quantity: z.number().positive("Quantity must be greater than 0"),
  entry: z.number().positive(),
  target: z.number().positive(),
  stop: z.number().positive(),
  low52: z.number().positive().nullable().default(null),
});
const tradeLogSchema = z.object({ sides: z.tuple([sideSchema, sideSchema]), note: z.string().max(500).default("") });

export function createApp(db: Db, provider: PriceProvider, details: DetailProvider = yahooDetailProvider) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  const api = express.Router();

  // ---------- helpers ----------
  const labelsFor = db.prepare(
    `SELECT l.id, l.name, l.color FROM labels l JOIN holding_labels hl ON hl.label_id = l.id
     WHERE hl.holding_id = ? ORDER BY l.name`,
  );
  const holdingRow = (r: any) => ({
    id: r.id,
    companyId: r.company_id,
    companyName: r.company_name,
    ticker: r.ticker,
    shares: r.shares,
    avgCost: r.avg_cost,
    notes: r.notes,
    sectorId: r.sector_id ?? null,
    sectorName: r.sector_name ?? null,
    sectorColor: r.sector_color ?? null,
    labels: labelsFor.all(r.id) as { id: number; name: string; color: string }[],
  });
  const HOLDING_SELECT = `SELECT h.*, c.name AS company_name, s.id AS sector_id, s.name AS sector_name, s.color AS sector_color
    FROM holdings h JOIN companies c ON c.id = h.company_id
    LEFT JOIN ticker_sectors ts ON ts.ticker = h.ticker LEFT JOIN sectors s ON s.id = ts.sector_id`;
  const getHolding = (id: number) => {
    const r = db.prepare(`${HOLDING_SELECT} WHERE h.id = ?`).get(id);
    return r ? holdingRow(r) : undefined;
  };
  const listHoldings = (companyId?: number, labelId?: number) => {
    const where: string[] = [];
    const args: number[] = [];
    if (companyId) (where.push("h.company_id = ?"), args.push(companyId));
    if (labelId) (where.push("h.id IN (SELECT holding_id FROM holding_labels WHERE label_id = ?)"), args.push(labelId));
    const sql = `${HOLDING_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY c.name, h.ticker`;
    return (db.prepare(sql).all(...args) as any[]).map(holdingRow);
  };
  const setLabels = (holdingId: number, labelIds: number[]) => {
    db.prepare("DELETE FROM holding_labels WHERE holding_id = ?").run(holdingId);
    const ins = db.prepare("INSERT OR IGNORE INTO holding_labels (holding_id, label_id) VALUES (?, ?)");
    for (const l of new Set(labelIds)) ins.run(holdingId, l);
  };
  const optId = (v: unknown) => (typeof v === "string" && v ? idParam(v) : undefined);

  // ---------- companies ----------
  api.get("/companies", (_req, res) => {
    res.json(
      (db.prepare(
        `SELECT c.id, c.name, c.notes, COUNT(h.id) AS holdingCount FROM companies c
         LEFT JOIN holdings h ON h.company_id = c.id GROUP BY c.id ORDER BY c.name`,
      ).all()),
    );
  });
  api.post("/companies", (req, res) => {
    const b = companySchema.parse(req.body);
    const r = db.prepare("INSERT INTO companies (name, notes) VALUES (?, ?)").run(b.name, b.notes);
    res.status(201).json({ id: Number(r.lastInsertRowid), name: b.name, notes: b.notes, holdingCount: 0 });
  });
  api.put("/companies/:id", (req, res) => {
    const id = idParam(req.params.id);
    const b = companySchema.parse(req.body);
    const r = db.prepare("UPDATE companies SET name = ?, notes = ? WHERE id = ?").run(b.name, b.notes, id);
    if (!r.changes) throw new HttpError(404, "Company not found");
    res.json({ id, ...b });
  });
  api.delete("/companies/:id", (req, res) => {
    const r = db.prepare("DELETE FROM companies WHERE id = ?").run(idParam(req.params.id));
    if (!r.changes) throw new HttpError(404, "Company not found");
    res.status(204).end();
  });

  // ---------- labels ----------
  api.get("/labels", (_req, res) => {
    res.json(db.prepare("SELECT id, name, color FROM labels ORDER BY name").all());
  });
  api.post("/labels", (req, res) => {
    const b = labelSchema.parse(req.body);
    const r = db.prepare("INSERT INTO labels (name, color) VALUES (?, ?)").run(b.name, b.color);
    res.status(201).json({ id: Number(r.lastInsertRowid), ...b });
  });
  api.put("/labels/:id", (req, res) => {
    const id = idParam(req.params.id);
    const b = labelSchema.parse(req.body);
    const r = db.prepare("UPDATE labels SET name = ?, color = ? WHERE id = ?").run(b.name, b.color, id);
    if (!r.changes) throw new HttpError(404, "Label not found");
    res.json({ id, ...b });
  });
  api.delete("/labels/:id", (req, res) => {
    const r = db.prepare("DELETE FROM labels WHERE id = ?").run(idParam(req.params.id));
    if (!r.changes) throw new HttpError(404, "Label not found");
    res.status(204).end();
  });

  // ---------- watchlist ----------
  const watchItem = (r: any, cache: ReturnType<typeof readCache>, owned: Set<string>, now: number) => {
    const q = cache[r.ticker];
    const price = q?.price ?? null;
    return {
      id: r.id, ticker: r.ticker, notes: r.notes, createdAt: r.created_at,
      targetPrice: r.target_price ?? null,
      name: q?.name ?? null,
      price,
      priceStale: !q || now - q.fetchedAt > STALE_AFTER_MS,
      // positive = price is above your target; <= 0 means it has reached your buy price
      pctFromTarget: price !== null && r.target_price ? (price - r.target_price) / r.target_price : null,
      owned: owned.has(r.ticker),
    };
  };
  api.get("/watchlist", async (_req, res) => {
    const rows = db.prepare("SELECT * FROM watchlist ORDER BY position, id").all() as any[];
    const { error } = await refreshPrices(db, provider, rows.map((r) => r.ticker));
    const cache = readCache(db);
    const owned = new Set((db.prepare("SELECT DISTINCT ticker FROM holdings").all() as { ticker: string }[]).map((r) => r.ticker));
    const now = Date.now();
    res.json({ items: rows.map((r) => watchItem(r, cache, owned, now)), priceError: error ?? null });
  });
  api.post("/watchlist", async (req, res, next) => {
    try {
      const b = watchSchema.parse(req.body);
      const r = db.prepare("INSERT INTO watchlist (ticker, target_price, notes, position) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM watchlist))").run(b.ticker, b.targetPrice, b.notes);
      await refreshPrices(db, provider, [b.ticker]);
      const owned = new Set((db.prepare("SELECT DISTINCT ticker FROM holdings").all() as { ticker: string }[]).map((x) => x.ticker));
      const row = db.prepare("SELECT * FROM watchlist WHERE id = ?").get(Number(r.lastInsertRowid));
      res.status(201).json(watchItem(row, readCache(db), owned, Date.now()));
    } catch (e) {
      next(e);
    }
  });
  // must be registered before /watchlist/:id
  api.put("/watchlist/order", (req, res) => {
    const { ids } = z.object({ ids: z.array(z.number().int().positive()) }).parse(req.body);
    const existing = (db.prepare("SELECT id FROM watchlist").all() as { id: number }[]).map((r) => r.id);
    if (ids.length !== existing.length || new Set(ids).size !== ids.length || !ids.every((i) => existing.includes(i)))
      throw new HttpError(400, "Order must list every watchlist item exactly once");
    const up = db.prepare("UPDATE watchlist SET position = ? WHERE id = ?");
    db.transaction(() => ids.forEach((id, i) => up.run(i + 1, id)))();
    res.status(204).end();
  });
  api.put("/watchlist/:id", (req, res) => {
    const id = idParam(req.params.id);
    const b = watchSchema.omit({ ticker: true }).parse(req.body);
    const r = db.prepare("UPDATE watchlist SET target_price = ?, notes = ? WHERE id = ?").run(b.targetPrice, b.notes, id);
    if (!r.changes) throw new HttpError(404, "Watchlist item not found");
    res.json({ id, ...b });
  });
  api.delete("/watchlist/:id", (req, res) => {
    const r = db.prepare("DELETE FROM watchlist WHERE id = ?").run(idParam(req.params.id));
    if (!r.changes) throw new HttpError(404, "Watchlist item not found");
    res.status(204).end();
  });

  // ---------- sectors ----------
  api.get("/sectors", (_req, res) => {
    res.json(db.prepare(
      `SELECT s.id, s.name, s.color, COUNT(ts.ticker) AS tickerCount FROM sectors s
       LEFT JOIN ticker_sectors ts ON ts.sector_id = s.id GROUP BY s.id ORDER BY s.name`).all());
  });
  api.post("/sectors", (req, res) => {
    const b = newSectorSchema.parse(req.body);
    const used = (db.prepare("SELECT color FROM sectors").all() as { color: string }[]).map((r) => r.color);
    const color = b.color ?? nextSectorColor(used); // auto-assign unless the caller chose one
    const r = db.prepare("INSERT INTO sectors (name, color) VALUES (?, ?)").run(b.name, color);
    res.status(201).json({ id: Number(r.lastInsertRowid), name: b.name, color, tickerCount: 0 });
  });
  api.put("/sectors/:id", (req, res) => {
    const id = idParam(req.params.id);
    const b = sectorSchema.parse(req.body);
    const r = db.prepare("UPDATE sectors SET name = ?, color = ? WHERE id = ?").run(b.name, b.color, id);
    if (!r.changes) throw new HttpError(404, "Sector not found");
    res.json({ id, ...b });
  });
  api.delete("/sectors/:id", (req, res) => {
    const r = db.prepare("DELETE FROM sectors WHERE id = ?").run(idParam(req.params.id));
    if (!r.changes) throw new HttpError(404, "Sector not found");
    res.status(204).end();
  });

  // ---------- holdings ----------
  api.get("/holdings", (req, res) => {
    res.json(listHoldings(optId(req.query.companyId), optId(req.query.labelId)));
  });
  const saveHolding = db.transaction((id: number | null, b: z.infer<typeof holdingSchema>) => {
    if (!db.prepare("SELECT 1 FROM companies WHERE id = ?").get(b.companyId)) throw new HttpError(400, "Company not found");
    let hid = id;
    if (id === null) {
      hid = Number(
        db.prepare("INSERT INTO holdings (company_id, ticker, shares, avg_cost, notes) VALUES (?, ?, ?, ?, ?)")
          .run(b.companyId, b.ticker, b.shares, b.avgCost, b.notes).lastInsertRowid,
      );
    } else {
      const r = db
        .prepare("UPDATE holdings SET company_id=?, ticker=?, shares=?, avg_cost=?, notes=? WHERE id=?")
        .run(b.companyId, b.ticker, b.shares, b.avgCost, b.notes, id);
      if (!r.changes) throw new HttpError(404, "Holding not found");
    }
    const valid = (db.prepare("SELECT id FROM labels").all() as { id: number }[]).map((l) => l.id);
    setLabels(hid!, b.labelIds.filter((l) => valid.includes(l)));
    if (b.sectorId === null) {
      db.prepare("DELETE FROM ticker_sectors WHERE ticker = ?").run(b.ticker);
    } else if (b.sectorId !== undefined) {
      if (!db.prepare("SELECT 1 FROM sectors WHERE id = ?").get(b.sectorId)) throw new HttpError(400, "Sector not found");
      db.prepare("INSERT INTO ticker_sectors (ticker, sector_id) VALUES (?, ?) ON CONFLICT(ticker) DO UPDATE SET sector_id = excluded.sector_id")
        .run(b.ticker, b.sectorId);
    }
    return hid!;
  });
  api.post("/holdings", (req, res) => {
    res.status(201).json(getHolding(saveHolding(null, holdingSchema.parse(req.body))));
  });
  api.put("/holdings/:id", (req, res) => {
    const id = idParam(req.params.id);
    res.json(getHolding(saveHolding(id, holdingSchema.parse(req.body))));
  });
  api.delete("/holdings/:id", (req, res) => {
    const r = db.prepare("DELETE FROM holdings WHERE id = ?").run(idParam(req.params.id));
    if (!r.changes) throw new HttpError(404, "Holding not found");
    res.status(204).end();
  });

  // ---------- prices & summary ----------
  api.post("/prices/refresh", async (_req, res) => {
    const tickers = (db.prepare("SELECT ticker FROM holdings UNION SELECT ticker FROM watchlist").all() as { ticker: string }[]).map((r) => r.ticker);
    const { error } = await refreshPrices(db, provider, tickers, true);
    res.json({ ok: !error, error: error ?? null });
  });

  api.get("/portfolio/summary", async (req, res) => {
    const companyId = optId(req.query.companyId);
    const labelId = optId(req.query.labelId);
    const all = (db.prepare("SELECT DISTINCT ticker FROM holdings").all() as { ticker: string }[]).map((r) => r.ticker);
    const { error } = await refreshPrices(db, provider, all);
    const cache = readCache(db);
    const now = Date.now();

    const rows = listHoldings(companyId, labelId).map((h) => {
      const q = cache[h.ticker];
      const cost = h.shares * h.avgCost;
      const price = q?.price ?? null;
      const value = price === null ? null : h.shares * price;
      return {
        ...h,
        price,
        priceStale: !q || now - q.fetchedAt > STALE_AFTER_MS,
        cost,
        value,
        gain: value === null ? null : value - cost,
        gainPct: value === null || cost === 0 ? null : (value - cost) / cost,
      };
    });

    // Positions without a price are valued at cost so totals and weights stay meaningful.
    const eff = (r: (typeof rows)[number]) => r.value ?? r.cost;
    const totalCost = rows.reduce((s, r) => s + r.cost, 0);
    const totalValue = rows.reduce((s, r) => s + eff(r), 0);
    const withWeight = rows.map((r) => ({ ...r, weight: totalValue ? eff(r) / totalValue : 0 }));

    const group = (keys: (r: (typeof rows)[number]) => { key: string; color?: string }[]) => {
      const m = new Map<string, { name: string; color?: string; value: number; cost: number }>();
      for (const r of rows)
        for (const k of keys(r)) {
          const g = m.get(k.key) ?? { name: k.key, color: k.color, value: 0, cost: 0 };
          g.value += eff(r);
          g.cost += r.cost;
          m.set(k.key, g);
        }
      return [...m.values()]
        .map((g) => ({ ...g, weight: totalValue ? g.value / totalValue : 0 }))
        .sort((a, b) => b.value - a.value);
    };

    // Sector view: tickers are combined across companies within each sector.
    const sectorMap = new Map<string, { id: number | null; name: string; color: string; value: number; cost: number; tickers: Map<string, { ticker: string; value: number; cost: number }> }>();
    for (const r of rows) {
      const key = r.sectorId === null ? "none" : String(r.sectorId);
      const sec = sectorMap.get(key) ?? {
        id: r.sectorId, name: r.sectorName ?? "Unassigned", color: r.sectorColor ?? "#94a3b8",
        value: 0, cost: 0, tickers: new Map(),
      };
      const t = sec.tickers.get(r.ticker) ?? { ticker: r.ticker, value: 0, cost: 0 };
      t.value += eff(r); t.cost += r.cost;
      sec.value += eff(r); sec.cost += r.cost;
      sec.tickers.set(r.ticker, t);
      sectorMap.set(key, sec);
    }
    const bySector = [...sectorMap.values()]
      .map((s) => ({
        id: s.id, name: s.name, color: s.color, value: s.value, cost: s.cost,
        weight: totalValue ? s.value / totalValue : 0,
        tickers: [...s.tickers.values()]
          .map((t) => ({ ...t, weight: totalValue ? t.value / totalValue : 0 }))
          .sort((a, b) => b.value - a.value),
      }))
      .sort((a, b) => b.value - a.value);

    const fetchedAts = Object.values(cache).map((c) => c.fetchedAt);
    res.json({
      totals: {
        cost: totalCost,
        value: totalValue,
        gain: totalValue - totalCost,
        gainPct: totalCost ? (totalValue - totalCost) / totalCost : null,
      },
      holdings: withWeight,
      byTicker: group((r) => [{ key: r.ticker }]),
      byCompany: group((r) => [{ key: r.companyName }]),
      bySector,
      byLabel: group((r) =>
        r.labels.length ? r.labels.map((l) => ({ key: l.name, color: l.color })) : [{ key: "Unlabeled" }],
      ),
      pricesAsOf: fetchedAts.length ? Math.min(...fetchedAts) : null,
      priceError: error ?? null,
    });
  });

  // ---------- trade evaluator ----------
  api.get("/quote/:ticker", async (req, res, next) => {
    try {
      const ticker = req.params.ticker.trim().toUpperCase();
      if (!/^[A-Z0-9.\-^=]{1,20}$/.test(ticker)) throw new HttpError(400, "Invalid ticker");
      let d = null;
      try {
        d = await details(ticker);
      } catch {
        throw new HttpError(502, "Could not reach the price provider");
      }
      if (!d) throw new HttpError(404, `No quote found for ${ticker}`);
      res.json(d);
    } catch (e) {
      next(e);
    }
  });

  const logRow = (r: any) => ({ id: r.id, createdAt: r.created_at, ...JSON.parse(r.data) });
  api.get("/trade-logs", (_req, res) => {
    res.json((db.prepare("SELECT * FROM trade_logs ORDER BY created_at DESC, id DESC").all() as any[]).map(logRow));
  });
  api.post("/trade-logs", (req, res) => {
    const b = tradeLogSchema.parse(req.body);
    const createdAt = new Date().toISOString();
    const r = db.prepare("INSERT INTO trade_logs (created_at, data) VALUES (?, ?)").run(createdAt, JSON.stringify(b));
    res.status(201).json({ id: Number(r.lastInsertRowid), createdAt, ...b });
  });
  api.delete("/trade-logs/:id", (req, res) => {
    const r = db.prepare("DELETE FROM trade_logs WHERE id = ?").run(idParam(req.params.id));
    if (!r.changes) throw new HttpError(404, "Log entry not found");
    res.status(204).end();
  });

  app.use("/api", api);

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof ZodError) {
      return res.status(400).json({ error: err.issues.map((i) => i.message).join("; ") });
    }
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err instanceof Error && /UNIQUE constraint failed/.test(err.message)) {
      return res.status(409).json({ error: "That entry already exists" });
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
