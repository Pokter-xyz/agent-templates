/**
 * How far prices can fall before a loan can be liquidated.
 *
 * With W the collateral weighted by its thresholds and D the debt, a loan is
 * liquidated when W < D. The usual distance, 1 - D / W, holds the debt at its
 * price. That is right for a stablecoin owed against BNB, and wrong for BNB
 * owed against BNB: a fall there lowers both sides.
 *
 * So what can fall is each asset's net: its weighted collateral less what is
 * owed in the same asset. Where more is owed than supplied, the asset keeps
 * its price, because its fall would only help.
 *
 *   one asset falling:       (W - D) / its net
 *   all assets falling:      (W - D) / sum of the nets above zero
 */

export interface Loan {
  /** Dollars supplied per asset, and the share of it that counts. */
  collateral: Record<string, { usd: number; threshold: number }>;
  /** Dollars owed per asset. */
  debt: Record<string, number>;
}

/** Venus prices wrapped BNB and BNB from the same feed. Staked BNB has its own price, so it is not here. */
const SAME_ASSET: Record<string, string> = { WBNB: 'BNB' };
export const assetOf = (symbol: string): string => SAME_ASSET[symbol.toUpperCase()] ?? symbol;

/** Assets that follow another's price closely without being it. */
const FOLLOWS: Record<string, string> = {
  SLISBNB: 'BNB',
  ASBNB: 'BNB',
  WBETH: 'ETH',
  BETH: 'ETH',
  SOLVBTC: 'BTC',
  XSOLVBTC: 'BTC',
};
export const familyOf = (symbol: string): string => FOLLOWS[symbol.toUpperCase()] ?? assetOf(symbol);

export interface Sides {
  weighted: number;
  owed: number;
}

/** Both sides of the loan, one line per asset. */
export function sidesOf({ collateral, debt }: Loan): Map<string, Sides> {
  const sides = new Map<string, Sides>();
  const line = (symbol: string): Sides => {
    const asset = assetOf(symbol);
    const found = sides.get(asset) ?? { weighted: 0, owed: 0 };
    sides.set(asset, found);
    return found;
  };
  for (const [symbol, { usd, threshold }] of Object.entries(collateral)) line(symbol).weighted += usd * threshold;
  for (const [symbol, usd] of Object.entries(debt)) line(symbol).owed += usd;
  return sides;
}

/** The part of a debt that is covered by collateral in the same asset, and so cancels out. */
export const matched = ({ weighted, owed }: Sides): number => Math.min(weighted, owed);

/** A fall this close to the whole price would print as 100%, which is no fall that happens. */
const WHOLE = 0.9995;
const fallTo = (cushion: number, exposed: number): number | null =>
  exposed <= 0 || cushion >= exposed * WHOLE ? null : Math.max(0, cushion / exposed);

/**
 * The fall in all collateral together that reaches liquidation, from 0 to 1.
 * Zero when it can be liquidated already, and null when no fall gets there.
 */
export function fallOfAll(healthFactor: number, loan: Loan): number | null {
  if (healthFactor <= 1) return 0;
  const sides = [...sidesOf(loan).values()];
  const owed = sides.reduce((sum, side) => sum + side.owed, 0);
  const cancelled = sides.reduce((sum, side) => sum + matched(side), 0);
  if (owed <= 0 || cancelled <= 0) return 1 - 1 / healthFactor;
  return fallTo(healthFactor * owed - owed, healthFactor * owed - cancelled);
}

/** The same for one asset falling while every other price holds. */
export function fallOfOne(symbol: string, healthFactor: number, loan: Loan): number | null {
  if (healthFactor <= 1) return 0;
  const sides = sidesOf(loan);
  const cushion = [...sides.values()].reduce((sum, side) => sum + side.weighted - side.owed, 0);
  const own = sides.get(assetOf(symbol));
  return own ? fallTo(cushion, own.weighted - own.owed) : null;
}
