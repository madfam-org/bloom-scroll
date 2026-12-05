// SPDX-License-Identifier: MPL-2.0

import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { FEED_URL, MAX_RESPONSE_BYTES, getPublicFeedPreview, projectFeed } from './src/feed.mjs';

const card = {
  id: 'synthetic-card-id',
  source_type: 'OWID',
  title: 'Synthetic feed card',
  summary: 'A public test summary.',
  original_url: 'https://linked-content.example.invalid/',
  data_payload: { rawFixture: true },
  meta: { fixtureScore: 1 },
};

function fixture(cards = [card]) {
  return {
    cards,
    pagination: {
      page: 1,
      limit: 1,
      daily_limit: 20,
      total_read_today: cards.length,
      has_next_page: cards.length > 0,
    },
    serendipity_enabled: false,
  };
}

const projected = {
  daily_limit: 20,
  card: { title: card.title, summary: card.summary, source_type: card.source_type },
};

test('uses only the fixed anonymous feed request and projects named fields', async () => {
  let requests = 0;
  const preview = await getPublicFeedPreview({}, async (url, options) => {
    requests++;
    assert.equal(url, FEED_URL);
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.signal.aborted, false);
    assert.deepEqual(options.headers, { Accept: 'application/json', 'Accept-Encoding': 'identity' });
    return Response.json(fixture());
  });
  assert.equal(requests, 1);
  assert.deepEqual(preview, projected);
});

test('preserves empty feeds and nullable summaries, and bounds rendered text', () => {
  assert.deepEqual(projectFeed(fixture([])), { daily_limit: 20, card: null });
  assert.equal(projectFeed(fixture([{ ...card, summary: null }])).card.summary, null);
  const long = { ...card, title: 'Title\nwith\ta space\u200b', summary: '😀'.repeat(501) };
  const preview = projectFeed(fixture([long]));
  assert.equal(preview.card.title, 'Title with a space');
  assert.equal(preview.card.summary, '😀'.repeat(400));
  assert.equal(projectFeed(fixture([{ ...card, summary: 'a'.repeat(799) + '😀' }])).card.summary.isWellFormed(), true);
});

test('rejects URL, page and identity inputs before issuing a request', async () => {
  const fetchFeed = () => assert.fail('unexpected network request');
  for (const input of [
    { url: 'https://example.invalid/' },
    { page: 2 },
    { read_count: 20 },
    { user_context: ['fixture'] },
  ]) await assert.rejects(getPublicFeedPreview(input, fetchFeed), /Unrecognized key/);
});

test('rejects personalization, multiple cards and mismatched finite-feed counters', () => {
  assert.throws(() => projectFeed({ ...fixture(), serendipity_enabled: true }));
  assert.throws(() => projectFeed(fixture([card, card])));
  for (const patch of [{ page: 2 }, { daily_limit: 50 }, { total_read_today: 0 }]) {
    const document = fixture();
    assert.throws(() => projectFeed({ ...document, pagination: { ...document.pagination, ...patch } }));
  }
});

test('fails closed for redirects, outage, unsupported encoding, invalid JSON and oversized bodies', async () => {
  const json = { 'Content-Type': 'application/json' };
  const responses = [
    Response.redirect('https://example.invalid/'),
    new Response('private-fixture-marker', { status: 503, headers: json }),
    new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
    new Response('{}', { headers: { ...json, 'Content-Encoding': 'gzip' } }),
    new Response('x'.repeat(MAX_RESPONSE_BYTES + 1), { headers: json }),
    new Response('{broken-json', { headers: json }),
  ];
  for (const response of responses) {
    await assert.rejects(
      getPublicFeedPreview({}, async () => response),
      /^Error: The public Almanac feed preview could not be verified\.$/,
    );
  }
});

test('negotiates stdio and exposes exactly one read tool with structured output', async () => {
  const module = `globalThis.fetch = async () => Response.json(${JSON.stringify(fixture())});`;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', `data:text/javascript,${encodeURIComponent(module)}`, fileURLToPath(new URL('./src/cli.mjs', import.meta.url))],
  });
  const client = new Client({ name: 'fixture-client', version: '1.0.0' });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const [tool] = tools;
    assert.equal(tools.length, 1);
    assert.equal(tool.name, 'get_public_feed_preview');
    assert.equal(tool.annotations.readOnlyHint, true);
    const result = await client.callTool({ name: tool.name, arguments: {} });
    assert.equal(result.isError, undefined);
    assert.deepEqual(result.structuredContent, projected);
    assert.deepEqual(JSON.parse(result.content[0].text), projected);
  } finally {
    await client.close();
  }
});
