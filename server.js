// Check Before You Buy — server proxy + cache.
// CoinGecko Demo key stays server-side (env COINGECKO_API_KEY), never sent to browser.
// Without a key, falls back to the public GeckoTerminal API (same onchain dataset)
// so the app still runs for local development.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const KEY = process.env.COINGECKO_API_KEY || '';
const CG = 'https://api.coingecko.com/api/v3/onchain';
const GT = 'https://api.geckoterminal.com/api/v2';
const cache = new Map(); // url -> {at, body}
const TTL = 5 * 60 * 1000;

async function upstream(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL) return { ...hit, cached: true };
  const url = KEY ? CG + path : GT + path;
  const headers = { accept: 'application/json' };
  if (KEY) headers['x-cg-demo-api-key'] = KEY;
  const r = await fetch(url, { headers });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (hit) return { ...hit, cached: true, stale: true };
    const e = new Error(body?.error || `upstream ${r.status}`);
    e.status = r.status === 429 ? 429 : 502;
    throw e;
  }
  const entry = { at: Date.now(), body };
  cache.set(path, entry);
  return { ...entry, cached: false };
}

const num = v => (v == null ? null : Number(v));

function buildReport(token, info) {
  const a = token.data.attributes;
  const pools = (token.included || []).filter(p => p.type === 'pool');
  const top = pools.sort((x, y) => num(y.attributes.reserve_in_usd) - num(x.attributes.reserve_in_usd))[0];
  const ia = info?.data?.attributes || {};
  const holders = ia.holders || null;
  const top10 = holders?.distribution_percentage?.top_10 != null
    ? num(holders.distribution_percentage.top_10) : null;
  const liquidity = num(a.total_reserve_in_usd);
  const volume24 = num(a.volume_usd?.h24);
  const mcap = num(a.market_cap_usd);
  const fdv = num(a.fdv_usd);
  const gtScore = ia.gt_score != null ? num(ia.gt_score) : null;
  const change24 = top ? num(top.attributes.price_change_percentage?.h24) : null;
  const oldestPool = pools.map(p => Date.parse(p.attributes.pool_created_at)).filter(Boolean);
  const poolAgeDays = oldestPool.length
    ? Math.floor((Date.now() - Math.min(...oldestPool)) / 864e5) : null;

  // Plain-language risk flags — only from fields actually returned.
  const flags = [];
  if (liquidity != null && liquidity < 50000)
    flags.push({ level: 'bad', text: `Only $${fmt(liquidity)} of liquidity — selling even a small amount could crash the price, or be impossible.` });
  else if (liquidity != null && liquidity < 500000)
    flags.push({ level: 'warn', text: `Liquidity is thin ($${fmt(liquidity)}). Prices can swing hard on small trades.` });
  if (top10 != null && top10 > 50)
    flags.push({ level: 'bad', text: `The top 10 wallets hold ${top10.toFixed(1)}% of all tokens. If they sell, everyone else pays.` });
  else if (top10 != null && top10 > 30)
    flags.push({ level: 'warn', text: `Top 10 wallets hold ${top10.toFixed(1)}% — fairly concentrated.` });
  if (change24 != null && Math.abs(change24) > 50)
    flags.push({ level: 'warn', text: `Price moved ${change24.toFixed(0)}% in 24 hours. That kind of move usually reverses just as fast.` });
  // include=top_pools only returns the top pools, not every pool the token
  // has ever had — so a young "oldest top pool" does not mean a young token
  // (USDC's top pools can all be days old). Only warn when nothing else
  // establishes the token: unverified, few holders, and thin liquidity.
  const established = ia.gt_verified
    || (holders?.count != null && holders.count > 50000)
    || (liquidity != null && liquidity >= 5000000);
  if (poolAgeDays != null && poolAgeDays < 7 && !established)
    flags.push({ level: 'warn', text: `Even its oldest top trading pool is only ${poolAgeDays} day(s) old. New pools are where most rug pulls happen.` });
  if (mcap && fdv && fdv > mcap * 3)
    flags.push({ level: 'warn', text: `Fully diluted value is ${(fdv / mcap).toFixed(1)}× the market cap — lots of tokens not yet in circulation can dilute you later.` });
  if (gtScore != null && gtScore < 40)
    flags.push({ level: 'bad', text: `GeckoTerminal trust score is low (${gtScore.toFixed(0)}/100).` });
  if (ia.gt_verified)
    flags.push({ level: 'good', text: 'Token info is verified on GeckoTerminal.' });
  if (liquidity != null && liquidity >= 5000000)
    flags.push({ level: 'good', text: `Deep liquidity ($${fmt(liquidity)}) — normal-sized trades won't move the price much.` });
  if (holders?.count != null && holders.count > 50000)
    flags.push({ level: 'good', text: `${fmt(holders.count)} holders — widely held, not a one-wallet show.` });

  const bad = flags.filter(f => f.level === 'bad').length;
  const warn = flags.filter(f => f.level === 'warn').length;
  const verdict = bad > 0 ? 'red' : warn >= 2 ? 'amber' : 'green';
  const headline = {
    red: 'High risk — think twice',
    amber: 'Proceed with caution',
    green: 'No major red flags found',
  }[verdict];

  return {
    name: a.name, symbol: a.symbol, address: a.address, image: a.image_url,
    price: num(a.price_usd), liquidity, volume24, mcap, fdv, gtScore,
    gtScoreDetails: ia.gt_score_details || null, verified: !!ia.gt_verified,
    holders: holders?.count ?? null, top10, change24, poolAgeDays,
    poolCount: pools.length,
    topPool: top ? { name: top.attributes.name, reserve: num(top.attributes.reserve_in_usd), dex: top.relationships?.dex?.data?.id } : null,
    verdict, headline, flags,
    source: KEY ? 'CoinGecko Onchain API' : 'GeckoTerminal public API (dev fallback)',
  };
}

function fmt(n) {
  if (n == null) return '—';
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toFixed(2);
}

async function report(address) {
  const [token, info] = await Promise.all([
    upstream(`/networks/solana/tokens/${address}?include=top_pools`),
    upstream(`/networks/solana/tokens/${address}/info`).catch(() => null),
  ]);
  return { ...buildReport(token.body, info?.body), cached: token.cached, stale: !!token.stale };
}

async function search(q) {
  const { body } = await upstream(`/search/pools?query=${encodeURIComponent(q)}&network=solana`);
  const seen = new Map();
  for (const p of body.data || []) {
    const base = p.relationships?.base_token?.data?.id?.replace('solana_', '');
    if (base && !seen.has(base))
      seen.set(base, { address: base, pool: p.attributes.name, reserve: num(p.attributes.reserve_in_usd) });
  }
  return [...seen.values()].slice(0, 6);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  try {
    if (u.pathname === '/api/report') {
      const address = (u.searchParams.get('address') || '').trim();
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return json(400, { error: 'That does not look like a Solana token address.' });
      return json(200, await report(address));
    }
    if (u.pathname === '/api/search') return json(200, await search(u.searchParams.get('q') || ''));
    const file = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
    const data = await readFile(join(ROOT, file));
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'text/plain' });
    res.end(data);
  } catch (e) {
    json(e.status || 500, { error: e.message });
  }
});
const PORT = process.env.PORT || 8791;
server.listen(PORT, () => console.log(`Check Before You Buy on :${PORT} (key: ${KEY ? 'CoinGecko' : 'dev fallback'})`));
