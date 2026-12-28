# PredictionGod Base Token Risk & Liquidity API (`prectiongod-x402-token-intel`)

Pay-per-call REST API and MCP server for checking ERC-20 tokens on Base. Payments use x402 v2 and settle in USDC on Base (`eip155:8453`). No account or API key is needed.

Version **1.3.0**.

## What it does
**Token check** returns, for one token address:
- **Verdict:** `LOW_RISK`, `MODERATE_RISK`, `HIGH_RISK`, `CRITICAL_AVOID` or `UNKNOWN`, with the flags behind it
- **Security:** honeypot, buy and sell tax, source verification, mintable supply, holder count
- **Holder concentration:** share held by the top 10 wallets (excluding contracts, locked and burn addresses) and by the creator
- **Liquidity lock:** share of liquidity tokens locked or burned
- **Owner controls:** balance changes, hidden owner, ownership reclaim, pausing, blacklist, tax changes, sell limits, proxy, creator's honeypot history
- **Market:** total liquidity, 24h volume, pair count, main DEX, price

**Trending tokens** returns up to 25 Base tokens (default 10) with the same checks, sorted by 24h volume. The list comes from DexScreener's top *boosted* tokens (boosts are paid promotion), topped up with established Base tokens if there are not enough.

## Endpoints
Base URL: `https://x402-token-intel.predictiongod.workers.dev`

| Endpoint | Price | Description |
|---|---|---|
| `GET /v1/token/check?address=0x...` | $0.01 | Token check |
| `GET /v1/token/trending?limit=10` | $0.02 | Trending Base tokens |
| `POST
