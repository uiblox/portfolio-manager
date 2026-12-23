export interface TradeInput {
  entry: number; target: number; stop: number; low52: number | null; current: number | null; quantity: number | null;
}
export interface TradeResult {
  profitPct: number | null; riskPct: number | null; rewardRisk: number | null;
  aboveLowPct: number | null; entryVsCurrentPct: number | null;
  total: number | null; profitAmt: number | null; lossAmt: number | null; // based on quantity x target entry price
  stopBelowLow: boolean; warnings: string[]; valid: boolean;
}

export function evaluate(t: Partial<TradeInput>): TradeResult {
  const { entry, target, stop, low52, current, quantity } = t;
  const warnings: string[] = [];
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  if (!ok(entry) || !ok(target) || !ok(stop))
    return { profitPct: null, riskPct: null, rewardRisk: null, aboveLowPct: null, entryVsCurrentPct: null, total: null, profitAmt: null, lossAmt: null, stopBelowLow: false, warnings, valid: false };
  if (target <= entry) warnings.push("Target sale should be above entry.");
  if (stop >= entry) warnings.push("Stop should be below entry.");
  const valid = target > entry && stop < entry;
  const profitPct = (target - entry) / entry;
  const riskPct = (entry - stop) / entry;
  const rewardRisk = valid ? (target - entry) / (entry - stop) : null;
  const aboveLowPct = ok(low52) ? (entry - low52) / low52 : null;
  const stopBelowLow = ok(low52) && stop < low52;
  if (stopBelowLow) warnings.push("Stop is below the 52-week low.");
  if (ok(low52) && entry < low52) warnings.push("Entry is below the 52-week low.");
  const entryVsCurrentPct = ok(current) ? (entry - current) / current : null;
  const q = ok(quantity) ? quantity : null;
  const total = q === null ? null : q * entry;
  const profitAmt = q === null ? null : q * (target - entry);
  const lossAmt = q === null ? null : q * (entry - stop);
  return { profitPct, riskPct, rewardRisk, aboveLowPct, entryVsCurrentPct, total, profitAmt, lossAmt, stopBelowLow, warnings, valid };
}

/** Returns 0 or 1 for the better trade, or null if not comparable. Primary: reward/risk; tie-break: profit %. */
export function pickWinner(a: TradeResult, b: TradeResult): 0 | 1 | null {
  if (!a.valid || !b.valid || a.rewardRisk === null || b.rewardRisk === null) return null;
  if (Math.abs(a.rewardRisk - b.rewardRisk) > 1e-9) return a.rewardRisk > b.rewardRisk ? 0 : 1;
  if (a.profitPct !== b.profitPct) return (a.profitPct ?? 0) > (b.profitPct ?? 0) ? 0 : 1;
  return null;
}
