// SPDX-License-Identifier: MPL-2.0

import { z } from 'zod';

export const FEED_URL = 'https://api.almanac.solar/api/v1/feed?limit=1';
export const MAX_RESPONSE_BYTES = 128 * 1024;
const DAILY_LIMIT = 20;
const TITLE_LIMIT = 180;
const SUMMARY_LIMIT = 800;
const sourceType = z.string().regex(/^[A-Z][A-Z0-9_]{0,49}$/);

export const feedInput = z.strictObject({});
export const feedOutput = z.strictObject({
  daily_limit: z.literal(DAILY_LIMIT),
  card: z.strictObject({
    title: z.string().min(1).max(TITLE_LIMIT),
    summary: z.string().min(1).max(SUMMARY_LIMIT).nullable(),
    source_type: sourceType,
  }).nullable(),
});

const apiFeed = z.object({
  cards: z.array(z.object({
    title: z.string(),
    summary: z.string().nullable(),
    source_type: sourceType,
  })).max(1),
  pagination: z.object({
    page: z.literal(1),
    limit: z.literal(1),
    daily_limit: z.literal(DAILY_LIMIT),
    total_read_today: z.number().int().min(0).max(1),
  }),
  serendipity_enabled: z.literal(false),
});

function boundedText(value, limit) {
  return value.replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
    .slice(0, limit).toWellFormed().trimEnd();
}

export function projectFeed(document) {
  const { cards, pagination } = apiFeed.parse(document);
  if (pagination.total_read_today !== cards.length) {
    throw new Error('Almanac returned inconsistent feed pagination.');
  }

  const [card] = cards;
  return feedOutput.parse({
    daily_limit: pagination.daily_limit,
    card: card ? {
      title: boundedText(card.title, TITLE_LIMIT),
      summary: card.summary === null ? null : boundedText(card.summary, SUMMARY_LIMIT) || null,
      source_type: card.source_type,
    } : null,
  });
}

async function readFeedJson(response) {
  const type = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  const encoding = response.headers.get('content-encoding')?.toLowerCase();
  if (!response.ok || type !== 'application/json' || (encoding && encoding !== 'identity')) {
    await response.body?.cancel();
    throw new Error('Almanac public feed is unavailable.');
  }

  if (!response.body) throw new Error('Almanac public feed is unavailable.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) throw new Error('Almanac feed response exceeds the size limit.');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
}

export async function getPublicFeedPreview(input, fetchFeed = fetch) {
  feedInput.parse(input);
  try {
    const response = await fetchFeed(FEED_URL, {
      method: 'GET',
      headers: { Accept: 'application/json', 'Accept-Encoding': 'identity' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    return projectFeed(await readFeedJson(response));
  } catch {
    throw new Error('The public Almanac feed preview could not be verified.');
  }
}
