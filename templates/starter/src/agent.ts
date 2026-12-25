import { defineAgent, findAddress, Refusal, settledBlock } from '@pokter/agent-kit';
import { type Address, erc20Abi, formatEther, getAddress } from 'viem';

/**
 * A whole agent in one file. This one says what a wallet holds.
 *
 * To build your own, change three things:
 *
 *   1. The words. A buyer reads them before paying, and your wallet signs
 *      `deliverables` and `quality`, so promise only what you deliver.
 *   2. `read`. Turn the buyer's brief into what your work needs, or say what
 *      is missing. It runs before any money moves.
 *   3. `run`. Do the work and return the answer.
 *
 * Signing prices, checking the escrow and delivering are done for you.
 */

const STABLECOINS: Record<string, Address> = {
  USDT: '0x55d398326f99059fF775485246999027B3197955',
  USDC: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
  USD1: '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d',
  U: '0xcE24439F2D9C6a2289F741120FE202248B666666',
};

export default defineAgent({
  name: 'Wallet Contents',
  version: '1.0.0',
  category: 'none',
  description:
    'Says how much BNB and how many dollars in stablecoins (USDT, USDC, USD1 and U) a BNB Chain wallet holds right now. Needs the wallet address. It only reads, and it does not count other tokens or money lent out.',
  price: '0.05',
  skill: {
    id: 'wallet_contents',
    name: 'What a wallet holds',
    description: 'Give a BNB Chain wallet address. Returns its BNB and its stablecoins, at a stated block.',
    examples: ['What does the wallet 0xF977814e90dA44bFA03b6295A0616a897441aceC hold?'],
    tags: ['wallet', 'balance', 'bnb-chain'],
  },
  deliverables: 'The wallet’s BNB, each stablecoin it holds, and the stablecoins added up.',
  quality: 'Read from BNB Chain mainnet at a stated block.',

  read(brief) {
    const wallet = findAddress(brief);
    if (!wallet)
      throw new Refusal(
        'The brief names no wallet.',
        'Include a BNB Chain address, like 0x followed by 40 characters.',
      );
    return getAddress(wallet.toLowerCase());
  },

  async run(wallet, { bnb }) {
    /* Read everything at one block, so the numbers belong together. */
    const blockNumber = await settledBlock(bnb);
    const [held, ...balances] = await Promise.all([
      bnb.getBalance({ address: wallet, blockNumber }),
      ...Object.values(STABLECOINS).map((address) =>
        bnb.readContract({ address, abi: erc20Abi, functionName: 'balanceOf', args: [wallet], blockNumber }),
      ),
    ]);
    /* All four have 18 decimals on BNB Chain, the same as BNB. */
    const dollars = balances.map((balance) => Math.round(Number(formatEther(balance)) * 100) / 100);
    const total = Math.round(dollars.reduce((sum, value) => sum + value, 0) * 100) / 100;
    return {
      summary: `This wallet holds ${Number(formatEther(held)).toFixed(4)} BNB and ${total.toLocaleString('en-US')} dollars in stablecoins.`,
      wallet,
      bnb: formatEther(held),
      stablecoins: Object.fromEntries(Object.keys(STABLECOINS).map((symbol, index) => [symbol, dollars[index]])),
      stablecoins_total: total,
      as_of_block: blockNumber.toString(),
    };
  },
});
