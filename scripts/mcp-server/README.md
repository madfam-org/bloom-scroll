# Bloom Scroll finite feed MCP

The local stdio server exposes one tool, `get_public_feed_preview`. It takes
no arguments and reads one anonymous card from the [public Almanac
feed](https://api.almanac.solar/api/v1/feed?limit=1), the same DB-backed GET
used in the [production smoke](../prod-smoke.sh).

It returns the feed’s daily cap and, when present, one card with a title,
optional summary and source type. Card text is untrusted feed content and
can be shortened. An empty feed returns `card: null`.

```sh
cd scripts/mcp-server
pnpm install --ignore-workspace --frozen-lockfile
pnpm test
pnpm start
```

Configure your MCP client to run `pnpm start` in this directory or use the
locally installed `bloom-scroll-feed-mcp` executable. The tool uses the fixed
feed URL with no credentials, personalization, pagination or linked reads.

Licensed under [MPL 2.0](../../LICENSE).
