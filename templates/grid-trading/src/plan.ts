/**
 * The arithmetic of a grid.
 *
 * Movement comes from hourly prices: with r the log change over h hours, the
 * hourly variance is the mean of r x r / h, and a day is that times 24. The
 * range is where the price stays about nine times in ten,
 * price x e^(±1.65 x movement x √days). Levels are a fixed percentage apart.
 * A round trip buys one step down and sells one step up, so it earns the
 * step and pays the pool's fee twice.
 */

export const ASSETS = ['BNB', 'ETH', 'BTC', 'CAKE'] as const;
export type Asset = (typeof ASSETS)[number];

export interface Price {
  /** Unix seconds. */
  time: number;
  price: number;
}

export interface Request {
  asset: Asset;
  budget: number;
  range: { lower: number; upper: number } | { pct: number } | null;
  grids: number | null;
  days: number;
}

const NAMES: Record<string, Asset> = {
  BNB: 'BNB',
  WBNB: 'BNB',
  ETH: 'ETH',
  WETH: 'ETH',
  BTC: 'BTC',
  BTCB: 'BTC',
  CAKE: 'CAKE',
};
const NINE_IN_TEN = 1.65;
const DEFAULT_DAYS = 7;

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const short = (value: number) => Number(value.toPrecision(6));
const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const NUMBER = String.raw`(\d[\d,]*(?:\.\d+)?)`;
const number = (text: string | undefined) => Number((text ?? '').replaceAll(',', '') || Number.NaN);

/** What a brief asks, or null when it lacks the asset or the budget. */
export function readRequest(brief: string): Request | null {
  const asset = NAMES[brief.match(/\b(WBNB|BNB|WETH|ETH|BTCB|BTC|CAKE)\b/i)?.[1]?.toUpperCase() ?? ''];
  const money =
    brief.match(new RegExp(`${NUMBER}\\s*(k)?\\s*(?:USDT|USD|dollars)`, 'i')) ??
    brief.match(new RegExp(`\\$\\s*${NUMBER}\\s*(k)?`, 'i'));
  const budget = number(money?.[1]) * (money?.[2] ? 1_000 : 1);
  if (!asset || !(budget > 0)) return null;
  const pct = number(brief.match(/(?:±|\+\/-|plus or minus)\s*(\d+(?:\.\d+)?)\s*%/i)?.[1]);
  const band = brief.match(new RegExp(`${NUMBER}\\s*(?:-|–|to)\\s*${NUMBER}`));
  const [lower, upper] = [number(band?.[1]), number(band?.[2])];
  const grids = number(brief.match(/(\d+)\s*(?:grids?|levels?)/i)?.[1]);
  const days = number(brief.match(/(\d+)\s*days?/i)?.[1]);
  return {
    asset,
    budget,
    range: pct > 0 && pct < 90 ? { pct } : lower > 0 && upper > lower ? { lower, upper } : null,
    grids: grids ? within(grids, 2, 100) : null,
    days: days ? within(days, 1, 90) : DEFAULT_DAYS,
  };
}

/** How much the price moves in a day, as a fraction, from prices any time apart. Null when there are too few. */
export function dailyMovement(prices: Price[]): number | null {
  const inOrder = [...prices].sort((a, b) => a.time - b.time);
  const hourly = inOrder.slice(1).flatMap((next, index) => {
    const last = inOrder[index] as Price;
    const hours = (next.time - last.time) / 3_600;
    return hours > 0 ? [Math.log(next.price / last.price) ** 2 / hours] : [];
  });
  if (hourly.length < 12) return null;
  return Math.sqrt((hourly.reduce((sum, value) => sum + value, 0) / hourly.length) * 24);
}

function chooseRange({ range, days }: Request, price: number, movement: number | null) {
  if (range && 'lower' in range) return { ...range, basis: 'the range you gave' };
  if (range)
    return {
      lower: price * (1 - range.pct / 100),
      upper: price * (1 + range.pct / 100),
      basis: `±${range.pct}% around the price now`,
    };
  if (movement === null)
    return { lower: price * 0.9, upper: price * 1.1, basis: '±10%, because movement could not be measured' };
  const width = NINE_IN_TEN * movement * Math.sqrt(days);
  return {
    lower: price * Math.exp(-width),
    upper: price * Math.exp(width),
    basis: `where the price stays about nine times in ten over ${days} days, moving ${round(movement * 100)}% a day`,
  };
}

export function gridPlan(input: { request: Request; price: number; fee: number; movement: number | null }) {
  const { request, price, fee, movement } = input;
  const { asset, budget } = request;
  const { lower, upper, basis } = chooseRange(request, price, movement);
  const span = Math.log(upper / lower);
  /* Wide enough to pay the fee twice and keep something. */
  const smallestStep = Math.max(2 * fee + 0.002, 0.0075);
  const grids = request.grids ?? within(Math.floor(span / Math.log(1 + smallestStep)), 4, 40);
  const ratio = Math.exp(span / grids);
  const levels = Array.from({ length: grids + 1 }, (_, index) => lower * ratio ** index);
  const buys = levels.filter((level) => level < price);
  const sells = levels.filter((level) => level > price);
  const each = budget / (buys.length + sells.length);
  const toBuy = (each / price) * sells.length;
  const keep = budget - toBuy * price;
  const earned = ratio - 1 - 2 * fee;
  const fallen = toBuy + buys.reduce((sum, level) => sum + each / level, 0);
  const risen = keep + sells.reduce((sum, level) => sum + (each / price) * level * (1 - fee), 0);
  const inside = price > lower && price < upper;
  return {
    summary: `A ${asset} grid from ${short(lower)} to ${short(upper)} with ${grids} steps of ${round((ratio - 1) * 100)}%. Each round trip earns about ${round(each * earned, 3)} USDT after fees.`,
    pair: `${asset}/USDT`,
    price_now: short(price),
    range: { lower: short(lower), upper: short(upper), why: basis },
    warnings: [
      ...(inside ? [] : ['The price is outside this range now, so nothing trades until it comes back.']),
      ...(earned > 0
        ? []
        : ['Each step is smaller than two pool fees, so every round trip loses. Use fewer grids or a wider range.']),
    ],
    grid: {
      step_pct: round((ratio - 1) * 100, 3),
      buy_orders: buys.map((level) => ({ price: short(level), usdt: round(each) })),
      sell_orders: sells.map((level) => ({ price: short(level), [asset]: short(each / price) })),
    },
    setup: {
      budget_usdt: budget,
      per_order_usdt: round(each),
      first_swap: sells.length
        ? `Buy about ${short(toBuy)} ${asset} with ${round(toBuy * price)} USDT for the sell orders, and keep ${round(keep)} USDT for the buys.`
        : 'None. Every level is below the price.',
    },
    after_fees: {
      pool_fee_pct: round(fee * 100, 3),
      per_round_trip_pct: round(earned * 100, 3),
      per_round_trip_usdt: round(each * earned, 4),
      if_price_falls_out: `Every buy fills. You hold ${short(fallen)} ${asset}, worth ${round(fallen * lower)} USDT at the bottom of the range, and any fall below it is yours.`,
      if_price_rises_out: `Every sell fills. You hold about ${round(risen)} USDT, and miss any rise above ${short(upper)}.`,
    },
  };
}
