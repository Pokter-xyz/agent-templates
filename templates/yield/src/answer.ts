/**
 * What a market earns at the buyer's own amount, over the days they hold:
 *
 *   net = yearly rate after the deposit - one-off costs / amount x 365 / days
 *
 * One-off costs are the swap, and gas in and out. It recommends moving only
 * when the best beats what they earn now by the margin they asked for.
 */

export const STABLES = ['USDT', 'USDC', 'FDUSD', 'DAI', 'USD1', 'USDe', 'TUSD', 'U'] as const;
export type Stable = (typeof STABLES)[number];

export interface Question {
  amount: number;
  asset: Stable;
  earningPct: number;
  days: number;
  /** How many points better a market must be to be worth the move. */
  worthPoints: number;
}

export interface Option {
  venue: string;
  market: string;
  asset: Stable;
  apyPct: number;
  /** How the rate allows for the deposit. */
  method: string;
  swapUsd: number;
  gasUsd: number;
  /** What the market can still take, or null when it has no limit. */
  roomUsd: number | null;
  withdrawableUsd: number;
  sources: string[];
}
export interface OutOfReach {
  venue: string;
  reason: string;
}

const DAYS = 365;
/** Venus's own count for BNB Chain, at 0.45 seconds a block. */
const BLOCKS_PER_YEAR = 70_080_000;
/** Losing more than this in a swap means the pool is too thin for the amount. */
const MOST_SWAP_LOSS = 0.02;

const round = (value: number, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
const number = (text: string) => Number(text.replaceAll(',', ''));

/** What a brief asks, or null when it lacks the amount or the stablecoin. */
export function readQuestion(brief: string): Question | null {
  const money = brief.match(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k|m)?\\s*(${STABLES.join('|')})\\b`, 'i'));
  const asset = STABLES.find((stable) => stable.toUpperCase() === money?.[3]?.toUpperCase());
  if (!money || !asset) return null;
  const scale = { k: 1_000, m: 1_000_000 }[money[2]?.toLowerCase() ?? ''] ?? 1;
  const amount = number(money[1] as string) * scale;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const earning = brief.match(/(?:earning|currently(?: at)?|getting|at)\s*(\d+(?:\.\d+)?)\s*%/i)?.[1];
  const held = brief.match(/(\d+)\s*(day|week)s?\b/i);
  const days = held ? Number(held[1]) * (held[2]?.toLowerCase() === 'week' ? 7 : 1) : 30;
  const margin = brief.match(
    /(?:at least|threshold(?: of)?|beats? (?:it )?by)\s*(\d+(?:\.\d+)?)\s*(?:pp|percentage points?|points?|%)/i,
  )?.[1];
  return {
    amount,
    asset,
    earningPct: Number(earning ?? 0),
    days: days >= 1 && days <= 3_650 ? days : 30,
    worthPoints: Number(margin ?? 0.5),
  };
}

/** A yearly rate, compounded daily as Venus shows it, from the rate per block. */
export const apyFrom = (ratePerBlock: bigint): number =>
  ((1 + ((Number(ratePerBlock) / 1e18) * BLOCKS_PER_YEAR) / DAYS) ** DAYS - 1) * 100;

export const swapLosesTooMuch = (lossUsd: number, amountUsd: number): boolean =>
  amountUsd > 0 && lossUsd / amountUsd > MOST_SWAP_LOSS;

export const netPct = (
  { apyPct, swapUsd, gasUsd }: Pick<Option, 'apyPct' | 'swapUsd' | 'gasUsd'>,
  { amount, days }: Pick<Question, 'amount' | 'days'>,
): number => apyPct - ((swapUsd + gasUsd) / amount) * (DAYS / days) * 100;

export function answer(question: Question, looked: (Option | OutOfReach)[], asOf: { block: string; time: string }) {
  const { amount, asset, earningPct, days, worthPoints } = question;
  const markets = looked
    .filter((option) => 'market' in option)
    .map((option) => ({
      venue: option.venue,
      market: option.market,
      asset: option.asset,
      supply_apy_pct: round(option.apyPct),
      rate_method: option.method,
      costs_usd: { swap: round(option.swapUsd, 2), gas: round(option.gasUsd, 4) },
      net_apr_pct: round(netPct(option, question)),
      fits_supply_cap: option.roomUsd === null || option.roomUsd >= amount,
      ...(option.withdrawableUsd < amount
        ? {
            exit_warning: `Only ${Math.round(option.withdrawableUsd)} USD can be withdrawn now. Taking everything out may have to wait for borrowers to repay.`,
          }
        : {}),
      sources: option.sources,
    }))
    .sort((a, b) => b.net_apr_pct - a.net_apr_pct);
  const [best, second] = markets.filter((market) => market.fits_supply_cap);
  const better = best ? round(best.net_apr_pct - earningPct, 2) : 0;
  const move = best !== undefined && better >= worthPoints;
  return {
    question: { amount, asset, earning_now_pct: earningPct, holding_days: days, worth_moving_for_points: worthPoints },
    as_of: asOf,
    recommend: move,
    summary: !best
      ? 'No market can take this amount within its limit.'
      : move
        ? `Supply on ${best.venue} for ${best.net_apr_pct}% a year after costs, on ${amount} ${asset} held ${days} days. That is ${better} points above ${earningPct}%.`
        : `Stay put. The best is ${best.venue} at ${best.net_apr_pct}% after costs, which is ${better >= 0 ? `only ${better} points above` : `${-better} points below`} your ${earningPct}%.`,
    best: best && move ? { venue: best.venue, net_apr_pct: best.net_apr_pct, improvement_points: better } : null,
    runner_up: second ? { venue: second.venue, net_apr_pct: second.net_apr_pct } : null,
    markets,
    out_of_reach: looked.filter((option) => !('market' in option)),
    assumptions: [
      'Rates change every block. This holds only while today’s do.',
      'Costs count the swap in, and gas in and out. Swapping back at the end is not included.',
      'Venus Core Pool only. Other pools and protocols are not covered.',
    ],
  };
}
