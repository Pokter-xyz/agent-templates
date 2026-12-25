/**
 * The arithmetic of a v3 position.
 *
 * Tick t is a price of 1.0001^t, token1 for each token0, before decimals.
 * With liquidity L, the square root of the price √P, and the ends of the
 * range √A and √B, a position holds:
 *
 *   below the range    amount0 = L (1/√A - 1/√B)    amount1 = 0
 *   above the range    amount0 = 0                  amount1 = L (√B - √A)
 *   inside it          amount0 = L (1/√P - 1/√B)    amount1 = L (√P - √A)
 *
 * Outside its range a position holds one token and earns nothing.
 */

export interface Token {
  symbol: string;
  decimals: number;
}

export interface Position {
  id: string;
  staked: boolean;
  token0: Token;
  token1: Token;
  /** Millionths: 2500 is 0.25%. */
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: number;
  tick: number;
  /** The square root of the pool's price. */
  root: number;
  fees: { raw0: number; raw1: number } | null;
}

/** Ranges can only start and end on these steps, which depend on the pool's fee. */
const TICK_STEP: Record<number, number> = { 100: 1, 500: 10, 2500: 50, 10000: 200 };
const STABLE = new Set(['USDT', 'USDC', 'FDUSD', 'DAI', 'USD1', 'BUSD', 'TUSD', 'U', 'USDE']);
const stable = ({ symbol }: Token) => STABLE.has(symbol.toUpperCase());

const short = (value: number) => Number(value.toPrecision(6));
const cents = (value: number) => Math.round(value * 100) / 100;
const percent = (fraction: number) => Math.round(fraction * 1_000) / 10;
const rootAt = (tick: number) => Math.sqrt(1.0001 ** tick);

export function amountsIn(liquidity: number, root: number, tickLower: number, tickUpper: number) {
  const [low, high] = [rootAt(tickLower), rootAt(tickUpper)];
  const inside = Math.min(high, Math.max(low, root));
  return { raw0: liquidity * (1 / inside - 1 / high), raw1: liquidity * (inside - low) };
}

/** A range of the same width with the price in its middle, on steps the pool allows. */
export function centred({
  tick,
  tickLower,
  tickUpper,
  fee,
}: Pick<Position, 'tick' | 'tickLower' | 'tickUpper' | 'fee'>) {
  const step = TICK_STEP[fee] ?? 1;
  const width = Math.max(step, Math.round((tickUpper - tickLower) / step) * step);
  const lower = Math.floor((tick - width / 2) / step) * step;
  return { tickLower: lower, tickUpper: lower + width };
}

export function describePosition(position: Position) {
  const { id, staked, token0, token1, fee, tickLower, tickUpper, liquidity, tick, root, fees } = position;
  const name = `#${id} ${token0.symbol}/${token1.symbol} ${fee / 10_000}%${staked ? ' (staked in the farm)' : ''}`;
  if (!liquidity)
    return { position: name, status: 'closed' as const, note: 'Emptied already. There is nothing to manage.' };

  /* Quote prices the way people do: BNB at 610 USDT, not USDT at 0.00164 BNB. */
  const flip = stable(token0) && !stable(token1);
  const [base, quote] = flip ? [token1, token0] : [token0, token1];
  const priceAt = (at: number) => {
    const price = 1.0001 ** at * 10 ** (token0.decimals - token1.decimals);
    return flip ? 1 / price : price;
  };
  const range = (from: number, to: number) => {
    const [a, b] = [priceAt(from), priceAt(to)];
    return {
      lower: short(Math.min(a, b)),
      upper: short(Math.max(a, b)),
      unit: `${quote.symbol} for each ${base.symbol}`,
    };
  };
  const now = priceAt(tick);
  const worth = (raw: { raw0: number; raw1: number }) => {
    const [amount0, amount1] = [raw.raw0 / 10 ** token0.decimals, raw.raw1 / 10 ** token1.decimals];
    const [value0, value1] = flip ? [amount0, amount1 * now] : [amount0 * now, amount1];
    return { amount0, amount1, value0, total: value0 + value1 };
  };

  const held = worth(amountsIn(liquidity, root, tickLower, tickUpper));
  const here = range(tickLower, tickUpper);
  const inRange = tick >= tickLower && tick < tickUpper;
  const below = now < here.lower;
  const away = below ? here.lower / now - 1 : 1 - here.upper / now;
  const next = centred(position);
  /* What a new position of any size needs, as a share of its value. */
  const fresh = worth(amountsIn(1e18, root, next.tickLower, next.tickUpper));
  const share0 = fresh.value0 / fresh.total;
  const excess0 = held.value0 - held.total * share0;
  const [sell, buy] = excess0 > 0 ? [token0, token1] : [token1, token0];
  const unit = stable(quote) ? 'USD' : quote.symbol;

  return {
    position: name,
    status: inRange ? ('in-range' as const) : ('out-of-range' as const),
    note: inRange
      ? 'Earning fees.'
      : `Earning nothing. The price is ${below ? 'below' : 'above'} the range and must move ${percent(away)}% to come back. It is all ${held.amount0 > 0 ? token0.symbol : token1.symbol} now.`,
    range: here,
    price_now: short(now),
    ...(inRange ? {} : { move_needed_pct: percent(away) }),
    holds: { [token0.symbol]: short(held.amount0), [token1.symbol]: short(held.amount1) },
    worth: { amount: cents(held.total), in: unit },
    fees_waiting: fees && {
      [token0.symbol]: short(fees.raw0 / 10 ** token0.decimals),
      [token1.symbol]: short(fees.raw1 / 10 ** token1.decimals),
    },
    recentre: {
      new_range: range(next.tickLower, next.tickUpper),
      ticks: [next.tickLower, next.tickUpper],
      split_pct: { [token0.symbol]: percent(share0), [token1.symbol]: percent(1 - share0) },
      steps: [
        ...(staked ? ['Take the position out of the PancakeSwap farm.'] : []),
        'Remove the liquidity and collect the fees.',
        Math.abs(excess0) < held.total * 0.005
          ? 'No swap is needed. What it holds already fits the new range.'
          : `Swap about ${cents(Math.abs(excess0))} ${unit} worth of ${sell.symbol} into ${buy.symbol}.`,
        `Add liquidity in the new range, in the same ${fee / 10_000}% pool.`,
      ],
    },
  };
}
