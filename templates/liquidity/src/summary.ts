export interface Counts {
  /** Held by the wallet, or by the farm for it. */
  held: number;
  /** Looked at for liquidity: every one held, up to a limit. */
  looked: number;
  open: number;
  /** Listed in the answer, open ones first. */
  listed: number;
  inRange: number;
  outOfRange: number;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * The first line of the answer, and a note when it leaves positions out. A
 * wallet that was not looked through to the end is never said to have none
 * open, or an exact number of them.
 */
export function summarise({ held, looked, open, listed, inRange, outOfRange }: Counts): {
  summary: string;
  note?: string;
} {
  if (!held) return { summary: 'This wallet has no PancakeSwap v3 positions, and none staked in the farm.' };
  const unseen = held - looked;
  const shown = inRange + outOfRange;
  const summary = open
    ? `${unseen ? 'At least ' : ''}${plural(open, 'open position')}${shown < open ? `. Of the ${shown} newest` : ''}: ${inRange} in range, ${outOfRange} out of range and earning nothing.`
    : unseen
      ? `None of the ${looked} positions looked at is open. The wallet holds ${held}.`
      : `No open position. ${plural(held, 'closed one')}.`;
  if (listed === held) return { summary };
  const rest = unseen
    ? `${plural(unseen, 'position')} not looked at, which may be open.`
    : open > shown
      ? `${plural(open - shown, 'open position')} not listed.`
      : 'Those left out are closed.';
  return { summary, note: `This covers ${listed} of ${held} positions, open ones first. ${rest}` };
}
