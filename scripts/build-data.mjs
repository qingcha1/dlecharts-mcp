// Builds data/dlecharts.json from the DleCharts public content.
// Usage: node scripts/build-data.mjs <dir with games.json, charts.json, blurbs.json, meta.json>
// Live game pages are detected from https://dlecharts.com/sitemap.xml.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: build-data.mjs <data dir>');
const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const games = read('games.json');
const charts = read('charts.json');
const blurbs = read('blurbs.json');
const meta = read('meta.json');

const CATEGORIES = {
  'word-games': 'Words', 'trivia-games': 'Trivia', 'geography-games': 'Geography', 'logic-games': 'Logic',
  'visual-games': 'Visual', estimation: 'Estimation', 'math-games': 'Math', 'movies-and-tv-games': 'Movies & TV',
  'music-games': 'Music', 'sports-games': 'Sports', 'board-and-card-games': 'Board & cards', 'food-games': 'Food',
  'animal-games': 'Animals', 'arcade-games': 'Arcade', 'fandom-games': 'Fandom', 'pop-culture-games': 'Pop culture',
  'cryptic-crosswords': 'Crosswords', 'word-search': 'Word search', 'weird-games': 'Weird',
};
// Category hub pages that exist on the site; other categories link to /games.
const HUBS = { 'word-games': '/games/words', 'trivia-games': '/games/trivia', 'geography-games': '/games/geography' };

const sitemap = await (await fetch('https://dlecharts.com/sitemap.xml')).text();
const live = new Set([...sitemap.matchAll(/dlecharts\.com\/games\/([a-z0-9-]+)</g)].map((m) => m[1]));

const last = charts[charts.length - 1];
const out = games.map((g) => {
  const cat = CATEGORIES[g.genre] ? g.genre : g.genre === 'rarity-games' ? 'trivia-games' : 'other';
  const rows = charts.map((w) => w.rows.find((r) => r.slug === g.slug)).filter(Boolean);
  const cur = last.rows.find((r) => r.slug === g.slug);
  const m = meta[g.slug] || {};
  return {
    slug: g.slug,
    name: g.name,
    maker: g.maker || null,
    category: cat,
    category_name: CATEGORIES[cat] || 'Other',
    summary: blurbs[g.slug] || g.objective || '',
    play_time: g.playTime || m.tm || null,
    free: m.fr === 'free' ? 'free' : m.fr === 'extras' ? 'free daily game, paid extras on the official site' : null,
    account: m.acct === 'none' ? 'no account needed' : m.acct === 'optional' ? 'sign-in optional' : null,
    official_url: g.officialUrl || null,
    page_url: live.has(g.slug) ? `https://dlecharts.com/games/${g.slug}` : null,
    chart: {
      this_week_rank: cur ? cur.rank : null,
      peak_rank: rows.length ? Math.min(...rows.map((r) => r.rank)) : null,
      weeks_on_chart: rows.length,
      first_charted: rows.length ? charts.find((w) => w.rows.some((r) => r.slug === g.slug)).week : null,
    },
  };
});

const categories = {};
for (const g of out) {
  const c = (categories[g.category] ||= {
    id: g.category, name: g.category_name, count: 0,
    page_url: 'https://dlecharts.com' + (HUBS[g.category] || '/games'),
  });
  c.count++;
}
writeFileSync(
  new URL('../data/dlecharts.json', import.meta.url),
  JSON.stringify({ generated: new Date().toISOString().slice(0, 10), chart_week: last.week, categories: Object.values(categories), games: out }, null, 1) + '\n',
);
console.log(out.length, 'games,', out.filter((g) => g.page_url).length, 'with pages, week', last.week);
