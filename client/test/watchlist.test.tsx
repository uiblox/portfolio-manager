import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Watchlist from "../src/pages/Watchlist";

// ticker, target, price — same shape as the real watchlist
const rows: [string, number | null, number | null][] = [
  ["NTSK", 38, 39.02], ["CHYM", 31, 33.925], ["NTAP", 163, 202.83], ["VST", 116, 147.92],
  ["VRT", 169, 186.97], ["GRAL", 75, 87.5], ["NTNX", 40, 50.44], ["TGT", 145, 160.39],
  ["NOTARGET", null, 10], ["BELOW", 100, 90],
];
const items = rows.map(([ticker, targetPrice, price], i) => ({
  id: i + 1, ticker, name: null, notes: "", createdAt: "", targetPrice, price, priceStale: false, owned: false,
  pctFromTarget: price !== null && targetPrice ? (price - targetPrice) / targetPrice : null,
}));

afterEach(cleanup);
const tickers = () => screen.getAllByRole("row").slice(1).map((r) => within(r).queryByText(/^[A-Z]+$/)?.textContent);

function mount() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items, priceError: null }), { status: 200 })));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><Watchlist /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("watchlist From target sort", () => {
  it("sorts ascending, then descending, then back to manual order; blanks last", async () => {
    mount();
    await waitFor(() => expect(tickers()).toContain("NTSK"));
    const manual = tickers();
    const header = screen.getByText(/From target/);

    fireEvent.click(header);
    expect(tickers()).toEqual(["BELOW", "NTSK", "CHYM", "TGT", "VRT", "GRAL", "NTAP", "NTNX", "VST", "NOTARGET"]);

    fireEvent.click(header);
    expect(tickers()).toEqual(["VST", "NTNX", "NTAP", "GRAL", "VRT", "TGT", "CHYM", "NTSK", "BELOW", "NOTARGET"]);

    fireEvent.click(header);
    expect(tickers()).toEqual(manual);
  });
});
