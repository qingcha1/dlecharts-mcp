#!/usr/bin/env node
// DleCharts MCP server: read-only, zero dependencies, MCP Streamable HTTP (stateless, JSON responses).
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const VERSION = '0.1.0';
const SITE = 'https://dlecharts.com';
const PORT = Number(process.env.PORT || 18090);
const HOST = process.env.HOST || '127.0.0.1';
const LIMIT_PER_MIN = Number(process.env.RATE_LIMIT || 60);
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const DATA = JSON.parse(readFileSync(new URL('./data/dlecharts.json', import.meta.url), 'utf8'));
const GAMES = DATA.games;
const BY_SLUG = new Map(GAMES.map((g) => [g.slug, g]));
const CAT_BY_ID = new Map(DATA.categories.map((c) => [c.id, c]));

const link = (g) => g.page_url || `${SITE}/games`;
const brief = (g) => ({
  slug: g.slug, name: g.name, category: g.category_name, summary: g.summary,
  this_week_rank: g.chart.this_week_rank, page_url: link(g), official_url: g.official_url,
});
const clamp = (v, d, max) => Math.max(1, Math.min(max, Number.isInteger(v) ? v : d));
const resolveCategory = (q) => {
  if (!q) return null;
  const s = String(q).toLowerCase().trim();
  return DATA.categories.find((c) => c.id === s || c.name.toLowerCase() === s || c.id.replace(/-games$/, '') === s) || false;
};

const CAT_ENUM = `One of: ${DATA.categories.map((c) => c.id).join(', ')}. Short names such as "words" or "trivia" also work.`;
const TOOLS = [
  {
    name: 'list_games',
    description: 'List the daily games (Wordle-style and other once-a-day browser games) tracked by DleCharts. Without a category it returns the category list with game counts and category page links. With a category it returns that category\'s games, best this-week chart position first. Each game includes its DleCharts page link.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: CAT_ENUM },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max games to return (default 30).' },
        offset: { type: 'integer', minimum: 0, description: 'Skip this many games (default 0).' },
      },
    },
  },
  {
    name: 'get_game',
    description: 'Get one daily game: what it is, how long it takes, whether it is free, its weekly chart history (this-week rank, peak rank, weeks on the chart), its official site and its DleCharts page. Use a slug from list_games or search_games, e.g. "krillion".',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string', description: 'Game slug, e.g. "krillion", "crowdle". A game name also works.' } },
      required: ['slug'],
    },
  },
  {
    name: 'search_games',
    description: 'Search daily games by name, maker or what the game is about (e.g. "rare answers", "geography", "daily trivia"). Returns the best matches with DleCharts page links.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search words.' },
        category: { type: 'string', description: 'Optional category filter. ' + CAT_ENUM },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max results (default 10).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'today_games',
    description: 'The recommended daily games to play now: the latest DleCharts weekly chart (top 40 daily games, ranked by the public Playlin 40), best first. Optionally filter by category. Returns the chart week and the link to the full chart.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 40, description: 'How many games (default 10).' },
        category: { type: 'string', description: 'Optional category filter. ' + CAT_ENUM },
      },
    },
  },
  {
    name: 'chart_link',
    description: 'Get the link to make a shareable "My chart" page on DleCharts (pick your own favorite daily games and share the ranking with friends). Optionally pass game slugs to get a checklist with each game\'s page. The chart itself is built in the browser on the returned page; this tool does not create it.',
    inputSchema: {
      type: 'object',
      properties: {
        games: { type: 'array', items: { type: 'string' }, maxItems: 10, description: 'Optional game slugs you plan to include (max 10).' },
      },
    },
  },
];
for (const t of TOOLS) t.annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const find = (s) => {
  const q = String(s || '').toLowerCase().trim();
  if (!q) return null;
  return BY_SLUG.get(q) || BY_SLUG.get(q.replace(/\s+/g, '-')) || GAMES.find((g) => g.name.toLowerCase() === q) || null;
};
const byRank = (a, b) => (a.chart.this_week_rank ?? 999) - (b.chart.this_week_rank ?? 999) || a.name.localeCompare(b.name);

const IMPL = {
  list_games({ category, limit, offset } = {}) {
    const cat = resolveCategory(category);
    if (cat === false) throw new Error(`Unknown category "${category}". ${CAT_ENUM}`);
    if (!cat) {
      return { week: DATA.chart_week, total_games: GAMES.length, categories: DATA.categories, all_games_url: `${SITE}/games` };
    }
    const all = GAMES.filter((g) => g.category === cat.id).sort(byRank);
    const o = Math.max(0, Number.isInteger(offset) ? offset : 0);
    const l = clamp(limit, 30, 100);
    return { category: cat, total: all.length, offset: o, games: all.slice(o, o + l).map(brief), more: o + l < all.length };
  },
  get_game({ slug }) {
    const g = find(slug);
    if (!g) throw new Error(`No game "${slug}". Try search_games.`);
    return { ...g, page_url: link(g), has_dlecharts_page: !!g.page_url, chart_week: DATA.chart_week, chart_url: `${SITE}/chart`, how_we_rank_url: `${SITE}/how-we-rank` };
  },
  search_games({ query, category, limit }) {
    const cat = resolveCategory(category);
    if (cat === false) throw new Error(`Unknown category "${category}". ${CAT_ENUM}`);
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) throw new Error('query is required');
    const scored = [];
    for (const g of GAMES) {
      if (cat && g.category !== cat.id) continue;
      const name = g.name.toLowerCase();
      const rest = `${g.slug} ${g.maker || ''} ${g.category_name} ${g.summary}`.toLowerCase();
      let s = 0;
      for (const w of words) {
        if (name.includes(w)) s += name === w ? 10 : 5;
        else if (rest.includes(w)) s += 1;
        else { s = 0; break; }
      }
      if (s) scored.push([s, g]);
    }
    scored.sort((a, b) => b[0] - a[0] || byRank(a[1], b[1]));
    const res = scored.slice(0, clamp(limit, 10, 50)).map(([, g]) => brief(g));
    return { query, matches: scored.length, results: res, browse_url: `${SITE}/games?q=${encodeURIComponent(query)}` };
  },
  today_games({ limit, category } = {}) {
    const cat = resolveCategory(category);
    if (cat === false) throw new Error(`Unknown category "${category}". ${CAT_ENUM}`);
    const list = GAMES.filter((g) => g.chart.this_week_rank && (!cat || g.category === cat.id)).sort(byRank).slice(0, clamp(limit, 10, 40));
    return { chart_week: DATA.chart_week, source: 'DleCharts weekly chart (public Playlin 40)', games: list.map(brief), chart_url: `${SITE}/chart` };
  },
  chart_link({ games } = {}) {
    const picked = [];
    const unknown = [];
    for (const s of (Array.isArray(games) ? games : []).slice(0, 10)) (find(s) ? picked.push(find(s)) : unknown.push(String(s)));
    return {
      my_chart_url: `${SITE}/my-chart`,
      instructions: 'Open the link, pick your games in order, enter a name and share the resulting page link with friends.',
      games: picked.map((g) => ({ slug: g.slug, name: g.name, page_url: link(g) })),
      unknown_games: unknown,
      weekly_chart_url: `${SITE}/chart`,
    };
  },
};

function callTool(name, args) {
  if (!IMPL[name]) return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
  try {
    const data = IMPL[name](args && typeof args === 'object' ? args : {});
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 1) }], structuredContent: data };
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: String(e.message || e) }] };
  }
}

function handle(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
  const hasId = msg.id !== undefined && msg.id !== null;
  if (!hasId) return null; // notifications: no response
  const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  switch (msg.method) {
    case 'initialize': {
      const want = msg.params?.protocolVersion;
      return ok({
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'dlecharts', title: 'DleCharts daily games', version: VERSION, websiteUrl: SITE },
        instructions: 'Read-only directory of daily (once-a-day) browser games and their weekly chart on dlecharts.com. Start with today_games or search_games; every result carries a dlecharts.com page link.',
      });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': return ok(callTool(msg.params?.name, msg.params?.arguments));
    default: return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
  }
}

// Per-IP fixed-window rate limit (nginx also limits). shortcut: in-memory, single process.
const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();
const limited = (ip) => { const n = (hits.get(ip) || 0) + 1; hits.set(ip, n); return n > LIMIT_PER_MIN; };

const send = (res, code, body, extra = {}) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/healthz') return send(res, 200, { ok: true, version: VERSION, games: GAMES.length });
  if (url !== '/mcp' && url !== '/') return send(res, 404, { error: 'not found' });
  if (req.method === 'OPTIONS') return send(res, 204, undefined, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id' });
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST (MCP Streamable HTTP, stateless)' }, { allow: 'POST, OPTIONS' });
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
  if (limited(ip)) return send(res, 429, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Rate limit: 60 requests per minute' } }, { 'retry-after': '30' });
  let size = 0; const chunks = [];
  req.on('data', (c) => { size += c.length; if (size > 24_000) { send(res, 413, { error: 'too large' }); req.destroy(); } else chunks.push(c); });
  req.on('end', () => {
    if (res.writableEnded) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const cors = { 'access-control-allow-origin': '*' };
    if (Array.isArray(body)) {
      const out = body.slice(0, 20).map(handle).filter(Boolean);
      return out.length ? send(res, 200, out, cors) : send(res, 202, undefined, cors);
    }
    const out = handle(body);
    return out ? send(res, 200, out, cors) : send(res, 202, undefined, cors);
  });
}).listen(PORT, HOST, () => console.log(`dlecharts-mcp ${VERSION} on ${HOST}:${PORT}`));
