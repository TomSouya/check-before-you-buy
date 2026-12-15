# Check Before You Buy

**Paste a Solana token address — or search by name — and get a one-minute
safety report in plain language.** Traffic-light verdict, liquidity, holder
concentration, trust score, and "what could go wrong", written for people
who don't trade, not for traders.

▶ Live demo: https://tomsouya.github.io/check-before-you-buy/

Built for the Superteam Earn **Long Tail Consumer Apps with CoinGecko Data**
hackathon (built during the hackathon window, from 2026-12-01).

![Home](screenshots/1-home.png)
![USDC report](screenshots/2-usdc.png)

## The problem

A friend sends you a token link. The charts, pool stats and holder tables
on trading sites assume you already know what liquidity depth, FDV and
top-10 concentration mean. Most people don't — so they either buy blind or
miss out. Check Before You Buy translates the same on-chain data into one
verdict and a short list of risks in everyday words, in under a minute,
with two preloaded examples (USDC and BONK) so you can see how it works
before typing anything.

## How it works

**CoinGecko Onchain API** (GeckoTerminal-powered) is the data core — every
number on the report comes from it:

- `GET /onchain/networks/solana/tokens/{address}?include=top_pools` — price,
  total liquidity (reserve), 24h volume, market cap / FDV, top pools with
  24h price change and pool creation dates.
- `GET /onchain/networks/solana/tokens/{address}/info` — GT Score and its
  breakdown, verified flag, holder count and top-10 holder distribution.
- `GET /onchain/search/pools?query=…&network=solana` — find a token by name.

Two ways to run it:

1. **Static demo (GitHub Pages)** — `index.html` calls the public
   GeckoTerminal API (the same CoinGecko onchain dataset) directly from the
   browser. No key needed, nothing to install.
2. **Server build** — `server.js` proxies the CoinGecko API with your free
   Demo key kept server-side (never in the browser or this repo), caches
   reports for 5 minutes, and serves stale data if the upstream rate-limits.

The report logic only ever displays fields the API actually returned.
Risk flags are plain-language translations of liquidity depth, top-10
concentration, 24h price moves, pool age, FDV/market-cap gap and GT Score.
One subtlety: `include=top_pools` returns only the top pools, so a young
"oldest top pool" does not mean a young token (USDC's top pools can all be
days old) — the pool-age warning only fires when nothing else establishes
the token.

**Solana** is the network throughout: every lookup is a Solana mint address
and its on-chain DEX pools.

## Run the server build

```bash
cp .env.example .env   # add your free CoinGecko Demo key
COINGECKO_API_KEY=your_key node server.js
# open http://localhost:8791
```

Without a key the server falls back to the public GeckoTerminal API (same
onchain dataset) for local development; production uses CoinGecko.

## Attribution & disclaimer

Data by CoinGecko / GeckoTerminal. This is a risk summary, **not financial
advice**. A green light means no major red flags were found in the data —
it never means a token is safe or will go up.
