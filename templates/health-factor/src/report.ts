import { assetOf, fallOfAll, fallOfOne, familyOf, matched, sidesOf } from './distance.ts';
import type { Position } from './venus.ts';

export const DEFAULT_TARGET = 1.5;
const STABLE = new Set(['USDT', 'USDC', 'FDUSD', 'DAI', 'BUSD', 'TUSD', 'USD1', 'LISUSD', 'U']);

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const percent = (fraction: number) => round(fraction * 100, 1);
const listed = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : `${names[0]}`;

export function statusOf(healthFactor: number | null) {
  if (healthFactor === null) return 'no-debt';
  if (healthFactor < 1) return 'liquidatable';
  if (healthFactor < 1.1) return 'at-risk';
  if (healthFactor < 1.5) return 'watch';
  return 'comfortable';
}

/**
 * The answer a buyer gets.
 *
 *   to reach a target T:   repay D - W / T,  or add T x D - W of weighted collateral
 *
 * where W is the weighted collateral and D the debt, both in dollars at the
 * prices Venus itself uses.
 */
export function healthReport(position: Position, target: number = DEFAULT_TARGET) {
  const { healthFactor, collateral, debt } = position;
  const supplied = Object.values(collateral).reduce((sum, { usd }) => sum + usd, 0);
  const weighted = Object.values(collateral).reduce((sum, { usd, threshold }) => sum + usd * threshold, 0);
  const owed = Object.values(debt).reduce((sum, usd) => sum + usd, 0);
  const status = statusOf(healthFactor);
  const facts = {
    account: position.account,
    protocol: 'Venus Core Pool, BNB Chain mainnet',
    as_of: { block: position.block.toString(), time: position.time.toISOString() },
    status,
    health_factor: healthFactor === null ? null : round(healthFactor, 4),
    liquidatable: position.liquidatable,
    collateral_usd: round(supplied),
    debt_usd: round(owed),
    markets: {
      collateral: Object.fromEntries(
        Object.entries(collateral).map(([asset, { usd, threshold }]) => [
          asset,
          { usd: round(usd), liquidation_threshold: round(threshold, 4) },
        ]),
      ),
      debt: Object.fromEntries(Object.entries(debt).map(([asset, usd]) => [asset, { usd: round(usd) }])),
    },
    sources: [
      { field: 'health_factor', source: `Venus Comptroller getAccountLiquidity at block ${position.block}` },
      { field: 'markets', source: `Venus getAccountSnapshot and oracle getUnderlyingPrice at block ${position.block}` },
    ],
  };

  if (healthFactor === null)
    return {
      ...facts,
      summary: supplied
        ? 'This wallet supplies collateral and owes nothing on Venus, so nothing can be liquidated.'
        : 'This wallet has no Venus Core Pool position.',
    };

  const loan = { collateral, debt };
  /* A few dollars of an asset does not change the answer, so it does not change the wording either. */
  const matters = (usd: number) => usd >= owed * 0.01;
  const sides = [...sidesOf(loan)];
  const shared = sides.filter(([, side]) => matters(matched(side))).map(([asset]) => asset);
  const rest = sides.filter(([, side]) => matters(side.owed - matched(side))).map(([asset]) => asset);
  const moving = rest.filter((asset) => !STABLE.has(asset.toUpperCase()));
  const repay = Math.max(0, owed - weighted / target);
  const fall = fallOfAll(healthFactor, loan);

  const perAsset = Object.fromEntries(
    Object.keys(collateral).map((symbol) => {
      const alone = fallOfOne(symbol, healthFactor, loan);
      const both = shared.includes(assetOf(symbol));
      if (alone === null)
        return [
          symbol,
          {
            liquidates_alone: false,
            note: `This asset going to zero alone would not liquidate the loan${both ? `, because the ${assetOf(symbol)} debt falls with it` : ''}.`,
          },
        ];
      return [symbol, { liquidates_alone: true, price_drop_pct: percent(alone) }];
    }),
  );

  const outlook =
    fall === null
      ? 'Falling prices alone would not liquidate it: it owes the same assets it supplies. Interest still counts against it.'
      : `It can be liquidated if all collateral falls ${percent(fall)}% together${shared.length ? `, with the ${listed(shared)} on both sides cancelling out` : ''}.`;

  return {
    ...facts,
    summary:
      status === 'liquidatable'
        ? `This loan can be liquidated now: its health factor is ${round(healthFactor, 3)}. Repaying ${round(repay)} USD restores ${target}.`
        : `Health factor ${round(healthFactor, 3)} (${status.replace('-', ' ')}). ${outlook}`,
    liquidation: {
      /* Null means no fall in prices gets there. That is not a fall of zero. */
      all_collateral_drop_pct: fall === null ? null : percent(fall),
      per_asset: perAsset,
      assumption: [...assumptions(shared, rest, moving), ...pegs(position, matters)].join(' '),
    },
    restore: {
      target_health_factor: target,
      repay_usd: round(repay),
      or_add_weighted_collateral_usd: round(Math.max(0, target * owed - weighted)),
      note:
        repay === 0
          ? `Already at or above ${target}.`
          : 'Either one alone restores the target. Added collateral counts at its market’s threshold, so supply more than this in dollars.',
    },
  };
}

/** What the price drops above take for granted about the debt. */
function assumptions(shared: string[], rest: string[], moving: string[]): string[] {
  const lines: string[] = [];
  if (shared.length)
    lines.push(
      `${listed(shared)} ${shared.length > 1 ? 'are' : 'is'} both collateral and debt, so a price change moves both sides and only the difference counts.`,
    );
  if (moving.length)
    lines.push(`The debt includes ${listed(moving)}, whose price moves too, so treat these as approximate.`);
  else if (rest.length)
    lines.push(`${shared.length ? 'The rest of the debt' : 'The debt'} is in stablecoins, held at the oracle’s price.`);
  return lines;
}

/** Staked BNB against BNB, and the like: the fall that matters is one losing value against the other. */
function pegs({ collateral, debt }: Position, matters: (usd: number) => boolean): string[] {
  const held = Object.entries(collateral).filter(([, { usd, threshold }]) => matters(usd * threshold));
  const owed = Object.entries(debt).filter(([, usd]) => matters(usd));
  return held.flatMap(([asset]) =>
    owed
      .filter(([other]) => assetOf(other) !== assetOf(asset) && familyOf(other) === familyOf(asset))
      .map(
        ([other]) =>
          `${asset} and ${other} move together, so a fall here means ${asset} losing value against ${other}.`,
      ),
  );
}
