import type { Token } from './token.ts';

/**
 * From facts to an answer.
 *
 *   Avoid     it cannot be sold, or a trade takes 10% or more.
 *   Caution   it could not be tested, takes a smaller tax, has an owner who can
 *             change the rules, has code that can be replaced, or little money
 *             in its pool.
 *   Safe      none of those. It says nothing about whether it is worth buying.
 */
export type Verdict = 'Safe' | 'Caution' | 'Avoid';
export interface Reason {
  level: 'avoid' | 'caution' | 'ok';
  finding: string;
}

const HIGH_TAX = 0.1;
const SOME_TAX = 0.01;
const LITTLE_MONEY_USD = 20_000;
/** Below this, one holder of the pool can often empty it, so who holds it matters. */
const SMALL_POOL_USD = 250_000;

const percent = (fraction: number) => `${Math.round(fraction * 1_000) / 10}%`;
const dollars = (value: number) => `${Math.round(value).toLocaleString('en-US')} USD`;

export function judge(token: Omit<Token, 'address' | 'block' | 'time'>): { verdict: Verdict; reasons: Reason[] } {
  const reasons = token.isContract
    ? [...tradeReasons(token), ...ownerReasons(token), ...poolReasons(token)]
    : [{ level: 'avoid' as const, finding: 'There is no contract at this address. It is a wallet, not a token.' }];
  const has = (level: Reason['level']) => reasons.some((reason) => reason.level === level);
  return { verdict: has('avoid') ? 'Avoid' : has('caution') ? 'Caution' : 'Safe', reasons };
}

type Facts = Parameters<typeof judge>[0];

function tradeReasons({ trade, isWrappedBnb }: Facts): Reason[] {
  if (isWrappedBnb)
    return [{ level: 'ok', finding: 'This is BNB, wrapped one for one by its own contract. It has no trade tax.' }];
  switch (trade?.stopped) {
    case undefined:
    case 'no pool':
      return [
        {
          level: 'caution',
          finding:
            'It has no PancakeSwap v2 pool with BNB, so a buy and sell could not be practised. Its tax is unknown.',
        },
      ];
    case 'buy failed':
      return [
        {
          level: 'caution',
          finding: 'A practice buy failed. Trading may be off, limited to some wallets, or happen on another exchange.',
        },
      ];
    case 'nothing received':
      return [{ level: 'avoid', finding: 'A practice buy went through and delivered no tokens.' }];
    case 'approve failed':
      return [
        {
          level: 'avoid',
          finding:
            'After a practice buy, the tokens could not be approved for sale. They may be locked in the buyer’s wallet.',
        },
      ];
    case 'no sell price':
      return [{ level: 'caution', finding: 'After a practice buy, no selling price was offered.' }];
    case 'sell failed':
      return [{ level: 'avoid', finding: 'It could be bought in practice, and then not sold. That is a honeypot.' }];
    case 'done': {
      const [buy, sell] = [trade?.buyTax ?? 0, trade?.sellTax ?? 0];
      const worst = Math.max(buy, sell);
      const level = worst >= HIGH_TAX ? 'avoid' : worst >= SOME_TAX ? 'caution' : 'ok';
      return [
        {
          level,
          finding: `A practice buy and sell both worked. Buying takes ${percent(buy)} and selling takes ${percent(sell)}.`,
        },
      ];
    }
  }
}

function ownerReasons({ owner, powers, implementation, ownerHolds }: Facts): Reason[] {
  const reasons: Reason[] = [];
  if (owner.renounced)
    reasons.push({ level: 'ok', finding: 'The owner gave up control, so nobody can change its settings.' });
  else if (powers.length) {
    const who = owner.address
      ? `Its owner, ${owner.isContract === null ? '' : owner.isContract ? 'the contract ' : 'the wallet '}${owner.address},`
      : 'Whoever controls it';
    const limits = owner.isContract ? ' That contract acts only as its own code allows, so look at what it is.' : '';
    reasons.push({ level: 'caution', finding: `${who} can: ${powers.join(', ')}.${limits}` });
  } else
    reasons.push({
      level: 'ok',
      finding: `${owner.address ? `It has an owner, ${owner.address}, but no` : 'No'} way to mint, block wallets, change fees or stop trading was found.`,
    });
  if (implementation)
    reasons.push({
      level: 'caution',
      finding: 'Its code can be replaced by whoever controls it, and that could change everything here.',
    });
  if (ownerHolds !== null && ownerHolds >= 0.2)
    reasons.push({ level: 'caution', finding: `The owner holds ${percent(ownerHolds)} of all tokens.` });
  return reasons;
}

function poolReasons({ poolUsd, poolLocked, owner }: Facts): Reason[] {
  if (poolUsd === null) return [];
  const little = poolUsd < LITTLE_MONEY_USD;
  const reasons: Reason[] = [
    {
      level: little ? 'caution' : 'ok',
      finding: `Its PancakeSwap v2 pool holds about ${dollars(poolUsd)}${little ? ', so even a small trade moves the price' : ''}.`,
    },
  ];
  if (poolLocked === null || poolUsd >= SMALL_POOL_USD) return reasons;
  if (poolLocked >= 0.9)
    reasons.push({ level: 'ok', finding: `${percent(poolLocked)} of that pool is locked for good.` });
  else if (!owner.renounced)
    reasons.push({
      level: 'caution',
      finding: `Only ${percent(poolLocked)} of that small pool is locked for good. Whoever holds the rest can take it out.`,
    });
  return reasons;
}
