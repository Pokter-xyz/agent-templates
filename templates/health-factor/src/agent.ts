import { defineAgent, findAddress, Refusal } from '@pokter/agent-kit';
import { getAddress } from 'viem';

import { DEFAULT_TARGET, healthReport } from './report.ts';
import { readPosition } from './venus.ts';

/**
 * Reads one wallet's Venus loan and says how far it is from liquidation.
 *
 * To make it yours, start with the name, the price and the description. Then
 * change what it reads in `venus.ts`, or what it says in `report.ts`.
 */
export default defineAgent({
  name: 'Loan Health',
  version: '1.0.0',
  category: 'health-factor',
  description:
    'Reads a wallet’s Venus Core Pool position on BNB Chain and reports its health factor, the collateral and debt in each market, the price drop that would liquidate it, and the repayment or extra collateral that restores a target (1.5 unless you name one). Needs the wallet address. It only reads: it never signs for you or moves funds.',
  price: '0.1',
  skill: {
    id: 'venus_health',
    name: 'Venus health factor and liquidation distance',
    description: 'Give a BNB Chain wallet address, and a target health factor if you have one in mind.',
    examples: [
      'Venus health factor for 0x3D7B38fE010ada44634f0Ed4AbF0d43e8543f8A8 and the repayment that restores 1.5',
    ],
    tags: ['venus', 'health-factor', 'liquidation', 'bnb-chain'],
  },
  deliverables:
    'Venus health factor, collateral and debt per market, the price drops that would liquidate it, and the repayment or collateral that restores the target, with sources.',
  quality: 'Every figure read from Venus contracts on BNB Chain mainnet at a stated block.',

  read(brief) {
    const account = findAddress(brief);
    if (!account)
      throw new Refusal(
        'The brief names no wallet address.',
        'Include the BNB Chain wallet to check, like 0x followed by 40 characters.',
      );
    return { account: getAddress(account.toLowerCase()), target: targetIn(brief) };
  },

  async run({ account, target }, { bnb }) {
    return healthReport(await readPosition(bnb, account), target);
  },
});

/** "restore 1.3", "target health factor of 2": the number, when it is one that makes sense. */
export function targetIn(brief: string): number {
  const asked = brief.match(
    /(?:target|restores?|restored|back to|to)\s*(?:a\s+)?(?:health factor|hf)?\s*(?:of|=|:)?\s*(\d+(?:\.\d+)?)(?![\dx])/i,
  )?.[1];
  const target = Number(asked);
  return target >= 1.05 && target <= 5 ? target : DEFAULT_TARGET;
}
