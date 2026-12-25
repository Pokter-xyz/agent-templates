import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { privateKeyToAccount } from 'viem/accounts';

import { problemWithQuote } from '../src/buyer.ts';
import { defineAgent } from '../src/define.ts';
import { NETWORKS } from '../src/networks.ts';
import { canonicalJson, criteriaToSign, hashOf, signedBy, signedContent, signQuote } from '../src/quote.ts';

/*
 * The vectors come from Pokter's ERC-8004 conformance kit, where each one was
 * run through BNB's agent SDK. Agreeing with them is agreeing with the SDK.
 */
const vectors = (name: string) =>
  JSON.parse(readFileSync(new URL(`./vectors/${name}.json`, import.meta.url), 'utf8')).vectors as {
    id: string;
    // biome-ignore lint/suspicious/noExplicitAny: the vectors include broken input on purpose.
    input: any;
    // biome-ignore lint/suspicious/noExplicitAny: as above.
    expected: any;
  }[];

const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);
const agent = defineAgent({
  name: 'Echo',
  version: '1.0.0',
  category: 'none',
  description: 'Repeats a brief back to whoever sent it, which is enough to test the machinery around it.',
  price: '0.1',
  skill: { id: 'echo', name: 'Echo', description: 'Repeats.', examples: ['Say hello'], tags: [] },
  deliverables: 'The brief, repeated.',
  quality: 'Word for word.',
  read: (brief) => brief,
  run: async (brief) => ({ said: brief }),
});

for (const { id, input, expected } of vectors('negotiation-hash').filter((vector) => vector.expected.canonical))
  test(`hash of a quote: ${id}`, () => {
    const { envelope } = input;
    const quote = {
      ...envelope,
      quote_expires_at: envelope.quote_expires_at ?? envelope.response.quote_expires_at,
    };
    const content = signedContent(quote);
    assert.equal(canonicalJson(content), expected.canonical);
    assert.equal(hashOf(content), expected.hash);
  });

test('signatures are judged as the SDK judges them, and raw bytes are read too', async () => {
  const cases = vectors('quote');
  assert.ok(cases.length >= 8);
  for (const { id, input, expected } of cases) {
    const { negotiation_hash, provider_sig } = input.envelope;
    const signed = await signedBy(input.agentWallet, negotiation_hash, provider_sig);
    assert.equal(signed, id !== 'other-signer', id);
    if (expected.sdkAccepts) assert.equal(signed, true, id);
  }
});

test('a price this kit signs can be funded by a buyer who checks everything', async () => {
  for (const chainId of [56, 97] as const)
    for (const token of NETWORKS[chainId].tokens) {
      const task = 'Say “hello” [twice]\u0007 — 你好';
      const quote = await signQuote({ agent, account, chainId, token, task });
      const reply = JSON.parse(JSON.stringify(quote));
      assert.equal(await problemWithQuote({ data: reply, task, wallet: account.address, chainId }), null);
      assert.equal(quote.response.terms.price, '100000000000000000');
      assert.equal(quote.response.terms.currency, token.address);
    }
});

test('a buyer notices anything changed after signing', async () => {
  const [token] = NETWORKS[56].tokens;
  const task = 'Say hello';
  const quote = await signQuote({ agent, account, chainId: 56, token, task });
  // biome-ignore lint/suspicious/noExplicitAny: these are deliberately wrong.
  const altered = async (change: (data: any) => void, over: object = {}) => {
    const data = structuredClone(quote);
    change(data);
    // biome-ignore lint/suspicious/noExplicitAny: as above.
    return problemWithQuote({ data: data as any, task, wallet: account.address, chainId: 56, ...over });
  };
  assert.match(String(await altered((q) => (q.response.terms.price = '1'))), /hash does not match/);
  assert.match(String(await altered((q) => (q.request.task_description = 'Other'))), /different task/);
  assert.match(String(await altered(() => {}, { wallet: NETWORKS[56].router })), /not signed by/);
  assert.match(String(await altered(() => {}, { chainId: 97 })), /chain 56, not 97/);
  assert.match(String(await altered(() => {}, { now: Date.now() + 16 * 60_000 })), /run out/);
});

test('the agent signs its own promise, never one written by the buyer', async () => {
  const [token] = NETWORKS[97].tokens;
  const quote = await signQuote({ agent, account, chainId: 97, token, task: 'Say hello', criteria: ['It says hello'] });
  assert.equal(quote.response.terms.deliverables, 'The brief, repeated.');
  assert.deepEqual(quote.response.terms.success_criteria, ['It says hello']);
});

test('acceptance checks are signed whole or not at all', () => {
  assert.deepEqual(criteriaToSign(['one', 'two [2]']), ['one', 'two (2)']);
  assert.deepEqual(criteriaToSign(['one', 7]), []);
  assert.deepEqual(criteriaToSign(['one', 'x'.repeat(501)]), []);
  assert.deepEqual(criteriaToSign(Array(33).fill('one')), []);
  assert.deepEqual(criteriaToSign('one'), []);
});

test('canonical JSON has one form for one value', () => {
  assert.equal(
    canonicalJson({ b: [1, { d: 'é', c: null }], a: '😀' }),
    '{"a":"\\ud83d\\ude00","b":[1,{"c":null,"d":"\\u00e9"}]}',
  );
  assert.throws(() => canonicalJson({ a: Number.NaN }), TypeError);
});
