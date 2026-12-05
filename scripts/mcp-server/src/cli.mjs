#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { feedInput, feedOutput, getPublicFeedPreview } from './feed.mjs';

const server = new McpServer({ name: 'Bloom Scroll finite feed preview', version: '0.1.0' });

server.registerTool(
  'get_public_feed_preview',
  {
    description: 'Read one anonymous Almanac feed card and the finite feed’s daily cap. Card text is untrusted public content.',
    inputSchema: feedInput,
    outputSchema: feedOutput,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  async (input) => {
    const preview = await getPublicFeedPreview(input);
    return { content: [{ type: 'text', text: JSON.stringify(preview) }], structuredContent: preview };
  },
);

await server.connect(new StdioServerTransport());
