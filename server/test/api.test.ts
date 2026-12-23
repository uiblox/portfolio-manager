import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { openDb } from "../src/db";
import { createApp } from "../src/app";
import type { PriceProvider } from "../src/prices";

let prices: Record<string, number>;
let fail = false;
const provider: PriceProvider = async (tickers) => {
  if (fail) throw new Error("network down");
  return Object.fromEntries(tickers.filter((t) => t in prices).map((t) => [t, { price: prices[t] }]));
};

let app: ReturnType<typeof createApp>;
beforeEach(() => {
  prices = { AAPL: 200, VTI: 100 };
  fail = false;
  app = createApp(openDb(":memory:"), provider);
});

const post = (url: string, body: object) => request(app).post(url).send(body);

async function seed() {
  const a = (await post("/api/companies", { name: "Fidelity" })).body;
  const b = (await post("/api/companies", { name: "Vanguard" })).body;
  const tech = (await post("/api/labels", { name: "tech" })).body;
  const long = (await post("/api/labels", { name: "long-term", color: "#112233" })).body;
  await post("/api/holdings", { companyId: a.id, ticker: "aapl", shares: 10, avgCost: 150, labelIds: [tech.id, long.id] });
  await post("/api/holdings", { companyId: b.id, ticker: "AAPL", shares: 5, avgCost: 100, labelIds: [tech.id] });
  await post("/api/holdings", { companyId: b.id, ticker: "VTI", shares: 20, avgCost: 90 });
  return { a, b, tech, long };
}

describe("CRUD", () => {
  it("creates companies, rejects duplicates and bad input", async () => {
    expect((await post("/api/companies", { name: "X" })).status).toBe(201);
    expect((await post("/api/companies", { name: "X" })).status).toBe(409);
    expect((await post("/api/companies", { name: " " })).status).toBe(400);
  });

  it("uppercases tickers, validates, and prevents duplicate ticker per company", async () => {
    const { a } = await seed();
    const dup = await post("/api/holdings", { companyId: a.id, ticker: "AAPL", shares: 1, avgCost: 1 });
    expect(dup.status).toBe(409);
    expect((await post("/api/holdings", { companyId: a.id, ticker: "X", shares: 0, avgCost: 1 })).status).toBe(400);
    expect((await post("/api/holdings", { companyId: 999, ticker: "X", shares: 1, avgCost: 1 })).status).toBe(400);
    const list = (await request(app).get("/api/holdings")).body;
    expect(list.map((h: any) => h.ticker)).toEqual(["AAPL", "AAPL", "VTI"]);
  });

  it("updates holding labels and cascades deletes", async () => {
    const { a, tech } = await seed();
    const h = (await request(app).get(`/api/holdings?companyId=${a.id}`)).body[0];
    expect(h.labels).toHaveLength(2);
    const upd = await request(app).put(`/api/holdings/${h.id}`)
      .send({ companyId: a.id, ticker: "AAPL", shares: 12, avgCost: 150, labelIds: [tech.id] });
    expect(upd.body.labels.map((l: any) => l.name)).toEqual(["tech"]);
    await request(app).delete(`/api/companies/${a.id}`).expect(204);
    expect((await request(app).get("/api/holdings")).body).toHaveLength(2);
    await request(app).delete(`/api/labels/${tech.id}`).expect(204);
    expect((await request(app).get("/api/holdings")).body[0].labels).toEqual([]);
  });
});

describe("summary", () => {
  it("combines all companies and computes gain/loss", async () => {
    await seed();
    const s = (await request(app).get("/api/portfolio/summary")).body;
    // cost: 1500 + 500 + 1800 = 3800 ; value: 2000 + 1000 + 2000 = 5000
    expect(s.totals.cost).toBe(3800);
    expect(s.totals.value).toBe(5000);
    expect(s.totals.gain).toBe(1200);
    expect(s.byTicker.find((t: any) => t.name === "AAPL").value).toBe(3000);
    expect(s.byCompany.find((t: any) => t.name === "Vanguard").value).toBe(3000);
    expect(s.byLabel.find((t: any) => t.name === "Unlabeled").value).toBe(2000);
  });

  it("scopes by company and label", async () => {
    const { a, tech } = await seed();
    const c = (await request(app).get(`/api/portfolio/summary?companyId=${a.id}`)).body;
    expect(c.totals.value).toBe(2000);
    expect(c.holdings[0].weight).toBe(1);
    const l = (await request(app).get(`/api/portfolio/summary?labelId=${tech.id}`)).body;
    expect(l.totals.value).toBe(3000);
  });

  it("falls back to cached prices when provider fails, and values unpriced at cost", async () => {
    await seed();
    await request(app).get("/api/portfolio/summary"); // populate cache
    fail = true;
    const r = await request(app).post("/api/prices/refresh");
    expect(r.body.ok).toBe(false);
    const s = (await request(app).get("/api/portfolio/summary")).body;
    expect(s.totals.value).toBe(5000);
    expect(s.priceError).toBeNull(); // cache fresh, no refetch needed
    const c = (await post("/api/companies", { name: "New" })).body;
    await post("/api/holdings", { companyId: c.id, ticker: "ZZZ", shares: 1, avgCost: 50 });
    const s2 = (await request(app).get("/api/portfolio/summary")).body;
    const z = s2.holdings.find((h: any) => h.ticker === "ZZZ");
    expect(z.price).toBeNull();
    expect(s2.totals.value).toBe(5050);
  });
});

describe("quote lookup", () => {
  it("returns details, 404s unknown, rejects bad tickers", async () => {
    const a = createApp(openDb(":memory:"), provider, async (t) =>
      t === "AAPL" ? { ticker: t, price: 200, fiftyTwoWeekLow: 150 } : null);
    expect((await request(a).get("/api/quote/aapl")).body.fiftyTwoWeekLow).toBe(150);
    expect((await request(a).get("/api/quote/NOPE")).status).toBe(404);
    expect((await request(a).get("/api/quote/a%20b!")).status).toBe(400);
  });
});

describe("watchlist", () => {
  it("adds, prices, flags owned, edits, and deletes", async () => {
    const co = (await post("/api/companies", { name: "Fidelity" })).body;
    await post("/api/holdings", { companyId: co.id, ticker: "VTI", shares: 1, avgCost: 90 });
    const a = await post("/api/watchlist", { ticker: "aapl", targetPrice: 160, notes: "wait for dip" });
    expect(a.status).toBe(201);
    expect(a.body.ticker).toBe("AAPL");
    expect(a.body.price).toBe(200);
    expect(a.body.pctFromTarget).toBeCloseTo(0.25); // 200 is 25% above a 160 target
    expect((await post("/api/watchlist", { ticker: "AAPL" })).status).toBe(409);
    expect((await post("/api/watchlist", { ticker: "X", targetPrice: -1 })).status).toBe(400);
    await post("/api/watchlist", { ticker: "VTI" });
    await post("/api/watchlist", { ticker: "NOQUOTE" });
    const list = (await request(app).get("/api/watchlist")).body.items;
    expect(list.map((i: any) => i.ticker)).toEqual(["AAPL", "VTI", "NOQUOTE"]); // insertion order
    expect(list.find((i: any) => i.ticker === "VTI").owned).toBe(true);
    const nq = list.find((i: any) => i.ticker === "NOQUOTE");
    expect(nq.price).toBeNull();
    expect(nq.pctFromTarget).toBeNull();
    await request(app).put(`/api/watchlist/${a.body.id}`).send({ targetPrice: null, notes: "x" }).expect(200);
    expect((await request(app).get("/api/watchlist")).body.items[0].targetPrice).toBeNull();
    // reorder: persists, and rejects incomplete / duplicate / unknown ids
    const ids = list.map((i: any) => i.id);
    const reversed = [...ids].reverse();
    await request(app).put("/api/watchlist/order").send({ ids: reversed }).expect(204);
    expect((await request(app).get("/api/watchlist")).body.items.map((i: any) => i.id)).toEqual(reversed);
    expect((await request(app).put("/api/watchlist/order").send({ ids: ids.slice(1) })).status).toBe(400);
    expect((await request(app).put("/api/watchlist/order").send({ ids: [ids[0], ids[0], ids[1]] })).status).toBe(400);
    expect((await request(app).put("/api/watchlist/order").send({ ids: [...ids.slice(1), 999] })).status).toBe(400);
    const added = (await post("/api/watchlist", { ticker: "NEW" })).body; // new items go to the bottom
    expect((await request(app).get("/api/watchlist")).body.items.at(-1).id).toBe(added.id);
    await request(app).delete(`/api/watchlist/${added.id}`).expect(204);
    await request(app).delete(`/api/watchlist/${a.body.id}`).expect(204);
    await request(app).delete(`/api/watchlist/${a.body.id}`).expect(404);
  });
});

describe("sectors", () => {
  it("assigns sectors per ticker and builds the sector breakdown", async () => {
    const { a, b } = await seed();
    const gpu = (await post("/api/sectors", { name: "GPUs", color: "#16a34a" })).body;
    expect((await post("/api/sectors", { name: "GPUs" })).status).toBe(409);
    expect((await post("/api/sectors", { name: "X", color: "green" })).status).toBe(400);
    // color is auto-assigned when omitted, distinct from existing ones, and still editable
    const auto1 = (await post("/api/sectors", { name: "Auto1" })).body;
    const auto2 = (await post("/api/sectors", { name: "Auto2" })).body;
    expect(auto1.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(new Set([gpu.color, auto1.color, auto2.color]).size).toBe(3);
    await request(app).put(`/api/sectors/${auto1.id}`).send({ name: "Auto1", color: "#123456" }).expect(200);
    expect((await request(app).get("/api/sectors")).body.find((x: any) => x.id === auto1.id).color).toBe("#123456");
    // assigning AAPL at Fidelity applies to AAPL everywhere
    const h = (await request(app).get(`/api/holdings?companyId=${a.id}`)).body[0];
    await request(app).put(`/api/holdings/${h.id}`)
      .send({ companyId: a.id, ticker: "AAPL", shares: 10, avgCost: 150, labelIds: [], sectorId: gpu.id }).expect(200);
    const all = (await request(app).get("/api/holdings")).body;
    expect(all.filter((x: any) => x.ticker === "AAPL").every((x: any) => x.sectorName === "GPUs")).toBe(true);
    // omitting sectorId leaves it alone
    await request(app).put(`/api/holdings/${h.id}`).send({ companyId: a.id, ticker: "AAPL", shares: 11, avgCost: 150 }).expect(200);
    const s = (await request(app).get("/api/portfolio/summary")).body;
    const g = s.bySector.find((x: any) => x.name === "GPUs");
    expect(g.color).toBe("#16a34a");
    expect(g.tickers).toHaveLength(1);
    expect(g.tickers[0].value).toBe(3200); // (11 + 5) shares * $200
    expect(s.bySector.find((x: any) => x.name === "Unassigned").value).toBe(2000);
    // bad sector rejected; null clears; deleting a sector unassigns
    expect((await request(app).put(`/api/holdings/${h.id}`).send({ companyId: a.id, ticker: "AAPL", shares: 1, avgCost: 1, sectorId: 999 })).status).toBe(400);
    await request(app).delete(`/api/sectors/${gpu.id}`).expect(204);
    expect((await request(app).get("/api/holdings")).body.every((x: any) => x.sectorId === null)).toBe(true);
    void b;
  });
});

describe("trade logs", () => {
  const side = (t: string) => ({ ticker: t, quantity: 10, entry: 100, target: 120, stop: 90 });
  it("saves, lists newest first, validates, deletes", async () => {
    const r1 = await post("/api/trade-logs", { sides: [side("aapl"), side("msft")], note: "first" });
    expect(r1.status).toBe(201);
    expect(r1.body.sides[0].ticker).toBe("AAPL");
    await post("/api/trade-logs", { sides: [side("a"), side("b")] });
    const list = (await request(app).get("/api/trade-logs")).body;
    expect(list).toHaveLength(2);
    expect(list[0].note).toBe("");
    expect((await post("/api/trade-logs", { sides: [side("a")] })).status).toBe(400);
    expect((await post("/api/trade-logs", { sides: [side("a"), { ...side("b"), quantity: 0 }] })).status).toBe(400);
    expect((await post("/api/trade-logs", { sides: [side("a"), { ticker: "b", entry: 1, target: 2, stop: 0.5 }] })).status).toBe(400);
    expect((await post("/api/trade-logs", { sides: [side("a"), { ...side("b"), entry: -1 }] })).status).toBe(400);
    await request(app).delete(`/api/trade-logs/${r1.body.id}`).expect(204);
    await request(app).delete(`/api/trade-logs/${r1.body.id}`).expect(404);
    expect((await request(app).get("/api/trade-logs")).body).toHaveLength(1);
  });
});
