import { defineAgent, Refusal } from '@pokter/agent-kit';

import { answer, type Option, type OutOfReach, readQuestion, STABLES, swapLosesTooMuch } from './answer.ts';
import { bnbPrice, quoteSwap, readMarkets, supplyApyAfter } from './venus.ts';

/** Gas for each step, in units. A swap adds its own estimate. */
const GAS = { approve: 46_000, supply: 250_000, redeem: 200_000, swapOverhead: 60_000 };

/**
 * Compares every stablecoin market on Venus at the buyer's own amount, and
 * says to stay put when moving is not worth it.
 *
 * To make it yours, add another protocol's markets in `venus.ts`, or change
 * what counts as worth moving for in `answer.ts`.
 */
export default defineAgent({
  name: 'Stablecoin Yield',
  version: '1.0.0',
  category: 'yield',
  description:
    'Finds where a stablecoin earns the most on Venus Core Pool, after what moving it costs: the supply rate once your deposit is in, the PancakeSwap swap if the best market is another stablecoin, and gas in and out, spread over how long you hold. It says to stay put when the best does not beat what you earn now by enough. Needs the amount and the stablecoin. It only reads: it never moves funds.',
  price: '0.1',
  skill: {
    id: 'net_yield',
    name: 'Net stablecoin yield at your size',
    description: `Give an amount and a stablecoin (${STABLES.join(', ')}). Add what it earns now, how many days you will hold, and the improvement worth moving for, if you know them.`,
    examples: [
      'Where should 1000 USDT earn the most on BNB Chain right now?',
      '5000 USDC currently earning 2%, holding 30 days: is there a better Venus market by at least 0.5 points?',
    ],
    tags: ['yield', 'venus', 'stablecoin', 'bnb-chain'],
  },
  deliverables:
    'The best Venus Core Pool market after costs at your amount and holding period, the runner-up, and every market with its costs and sources, or a plain “stay put”.',
  quality:
    'Rates, limits, prices and swap quotes read from Venus and PancakeSwap on BNB Chain mainnet at a stated block.',

  read(brief) {
    const question = readQuestion(brief);
    if (!question)
      throw new Refusal(
        'The brief names no amount and stablecoin.',
        'Say how much and which stablecoin, like “1000 USDT”.',
      );
    return question;
  },

  async run(question, { bnb }) {
    const { block, time, markets } = await readMarkets(bnb);
    const from = markets.find((market) => market.asset === question.asset);
    if (!from)
      throw new Refusal(
        `Venus has no ${question.asset} market.`,
        `Use one of ${markets.map((market) => market.asset).join(', ')}.`,
      );
    const [gasPrice, bnbUsd] = await Promise.all([bnb.getGasPrice(), bnbPrice(bnb, block)]);
    const amount = BigInt(Math.round(question.amount * 1e6)) * 10n ** 12n;
    const amountUsd = question.amount * from.priceUsd;

    const looked = await Promise.all(
      markets.map(async (to): Promise<Option | OutOfReach> => {
        const venue = `Venus ${to.asset}`;
        const sources = [`Venus ${to.asset} market ${to.address} at block ${block}`];
        let deposit = amount;
        let swapUsd = 0;
        let gas = GAS.approve + GAS.supply + GAS.redeem;
        if (to !== from) {
          const swap = await quoteSwap(bnb, from.token, to.token, amount, block);
          if (!swap) return { venue, reason: `PancakeSwap v3 has no pool from ${from.asset} to ${to.asset}.` };
          deposit = swap.out;
          /* Valued at the oracle's prices. Counting one stablecoin as one dollar hides the cost of one that is off its peg. */
          swapUsd = Math.max(0, amountUsd - (Number(swap.out) / 1e18) * to.priceUsd);
          if (swapLosesTooMuch(swapUsd, amountUsd))
            return {
              venue,
              reason: `Swapping this much ${from.asset} to ${to.asset} would lose ${Math.round(swapUsd)} USD. The pool is too thin.`,
            };
          gas += GAS.approve + GAS.swapOverhead + Number(swap.gas);
          sources.push(
            `PancakeSwap v3 quote ${from.asset} to ${to.asset} in the ${swap.fee / 10_000}% pool at block ${block}`,
          );
        }
        const { apyPct, method } = await supplyApyAfter(bnb, to, deposit, block);
        return {
          venue,
          market: to.address,
          asset: to.asset,
          apyPct,
          method,
          swapUsd,
          gasUsd: (Number(gasPrice) * gas * bnbUsd) / 1e18,
          roomUsd: to.cap === 0n ? null : (Number(to.cap - to.supplied) / 1e18) * to.priceUsd,
          withdrawableUsd: (Number(to.cash) / 1e18) * to.priceUsd,
          sources,
        };
      }),
    );
    return answer(question, looked, { block: block.toString(), time: time.toISOString() });
  },
});
