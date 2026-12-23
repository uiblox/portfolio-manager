# Portfolio Manager

A local app for reviewing and organizing your investment portfolio, and for comparing potential trades. Built with React (Vite), Express, and SQLite. Everything is stored on your machine.

## Quick start

```
npm install
npm run dev      # API on :3001, UI on http://localhost:5173
npm test         # server tests (Vitest + supertest)
```

Requires Node 20+ (the price library prefers Node 22+; it works on 20 with a warning).

## Features

### Dashboard
Review your portfolio all together or sliced down.
- **Filter** by asset management company, by label, or both.
- **Summary cards:** market value, cost basis, and gain/loss ($ and %).
- **Allocation charts** by ticker, by company, and by label.
- **Sector view:** a nested donut plus a breakdown list. The inner ring is sectors; the outer ring is the stocks in each sector, each drawn as a different shade of that sector's color (largest holding darkest). Tickers held at several companies are combined, and tickers without a sector appear under a gray "Unassigned". It follows the company and label filters.
- **Holdings table** (sortable): shares, average cost, current price, value, gain/loss, portfolio weight, and labels.
- **Refresh prices** button with an "as of" timestamp. Positions whose price can't be fetched are valued at cost; stale prices are marked with ⚠.

### Companies
Add, edit, and delete asset management companies (e.g. Fidelity, Vanguard). Deleting a company also deletes its holdings (you're asked to confirm).

### Holdings
Add, edit, and delete tickers under a company with shares, average cost per share, and notes. The same ticker can be held at several companies; each company/ticker pair is unique. Tickers are uppercased automatically.

### Sectors
Create named, colored sectors (e.g. "GPUs" in green). A new sector is given a color automatically (the next unused one from a built-in palette); you can change it with the color picker before saving or edit it later. Each ticker belongs to at most one sector, set from the Holdings tab; the choice applies to that ticker at every company. Deleting a sector leaves its tickers Unassigned. Sectors differ from labels: a ticker has one sector (which drives color on the dashboard) but can have many labels.

### Labels
Create reusable, colored labels (e.g. `dividend`, `tech`, `long-term`). A holding can have any number of labels, and labels can also be created inline while adding a holding. Deleting a label removes it from all holdings.

### Watchlist
Track tickers you don't own yet. Each entry has an optional target buy price and notes, plus a live price, the company name, and how far the price is from your target (shown as "at target" once it reaches your buy price). Tickers you already hold are marked `owned`. Rows turn **green** when the price is at or below your target buy price and **yellow-orange** when it is within 10% above it. Click the **From target** header to sort by percentage from target (closest to your buy price first, then farthest first, then back to your own order); rows with no target or price always sort last, and drag reordering is paused while a sort is active. Drag rows by the ⋮⋮ handle to put them in your own order (or focus the handle and press Alt+↑ / Alt+↓); the order is saved. New entries are added at the bottom. **Evaluate** opens the Trade Evaluator with that ticker and its target price prefilled, and its quote looked up automatically.

### Trade Evaluator
Compare two potential trades side by side to see which is the better buy.
- **Look up** a ticker to prefill its current price and 52-week low from Yahoo Finance (both stay editable).
- **Inputs per ticker:** quantity (shares), target entry price, target sale price, stop price, and the latest low from the past year.
- **Calculated per ticker:**
  - Total cost (quantity × entry)
  - Profit % and profit amount if the target is hit
  - Loss % and loss amount if the stop is hit
  - Reward-to-risk ratio
  - How far entry sits above the 52-week low and versus the current price
- **Verdict:** the better trade is the one with the higher reward-to-risk ratio (profit to target ÷ loss to stop); ties go to the larger profit %. A winner is only picked when both setups are valid (target > entry > stop).
- **Warnings** for a target at or below entry, a stop at or above entry, a stop below the 52-week low, and an entry below the 52-week low.

### Comparison log
Save any comparison to a log (with an optional note, and quantity required).
- Entries are **grouped by date**, newest first, with the time shown for each.
- Each entry shows both tickers, prices, quantity, total, reward-to-risk, profit %, and a ✓ on the better trade. Figures are recalculated from the saved inputs.
- **Load** puts an entry back into the evaluator to tweak and re-run it; **Delete** removes it (with confirmation).
- Entries saved before quantity existed still display, with quantity and total blank.

## Data

All data lives in a single SQLite file: `server/data/portfolio.db`. Back it up by copying that file. Set the `DB_FILE` environment variable to use a different location, and `PORT` to change the API port (default 3001). The schema is created automatically on startup.

Tables: `companies`, `holdings`, `labels`, `holding_labels`, `sectors`, `ticker_sectors`, `watchlist`, `trade_logs`, `price_cache`.

## Prices

Quotes come from Yahoo Finance through `yahoo-finance2` (unofficial, no API key). They are cached for 15 minutes in SQLite, so the app keeps working with the last known prices if a fetch fails. Yahoo could change or rate-limit this feed; to switch providers, edit `server/src/prices.ts`.

## Project layout

```
server/            Express + better-sqlite3 API (TypeScript)
  src/app.ts       REST routes and validation
  src/db.ts        schema
  src/prices.ts    price/quote providers and cache
  test/            API tests (in-memory SQLite)
client/            Vite + React + TypeScript UI
  src/pages/       Dashboard, Holdings, Companies, Sectors, Watchlist, Labels, TradeEvaluator
  src/trade.ts     trade evaluation math
```

### API overview
`/api/companies`, `/api/holdings`, `/api/labels`, `/api/sectors`, `/api/watchlist`, `/api/portfolio/summary` (supports `companyId`, `labelId`), `/api/prices/refresh`, `/api/quote/:ticker`, `/api/trade-logs`.

## Not included (possible future work)
Transaction history or multiple lots, dividends, CSV import/export, multi-currency, authentication, and rebalancing suggestions.

## About and disclaimer

This project was built with the assistance of Claude (Anthropic), an AI assistant. The code was generated with AI and then run, tested, and directed by the maintainer. Commits made with Claude Code carry a `Co-Authored-By` trailer.

The figures in this app, including gain/loss, allocations, and the Trade Evaluator's "better trade" verdict, are informational calculations on numbers you enter plus prices from an unofficial Yahoo Finance feed that may be delayed, wrong, or unavailable. Nothing here is financial, investment, or tax advice. Verify prices and decisions with your brokerage and a qualified professional.
