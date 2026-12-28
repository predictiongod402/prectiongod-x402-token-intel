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
| `POST /mcp` | Per tool | MCP server |
| `GET /` | Free | Overview and price list |
| `GET /openapi.json` | Free | OpenAPI description |
| `GET /.well-known/x402` | Free | x402 discovery |
| `GET /.well-known/agent.json` | Free | Agent manifest |
| `GET /.well-known/agent-card.json` | Free | Agent card |

## MCP tools
| Tool | Arguments | Price |
|---|---|---|
| `check_base_token_risk` | `address` (required): `0x` followed by 40 hex characters | $0.01 |
| `get_trending_base_tokens` | `limit` (optional, 1-25) | $0.02 |

Listing tools is free. A tool call without payment returns the payment requirements; pay with an x402-capable MCP client. Symbols and names are not accepted as addresses.

## Example
Request without payment to see the price (HTTP 402):

```bash
curl -i "https://x402-token-intel.predictiongod.workers.dev/v1/token/check?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
```

Shape of a paid response (shortened, values are illustrative):

```json
{
  "chain": "base",
  "token": { "address": "0x...", "symbol": "EXAMPLE", "name": "Example Token" },
  "verdict": "HIGH_RISK",
  "risk_flags": ["TOP_10_WALLETS_HOLD_OVER_50%", "LIQUIDITY_MOSTLY_UNLOCKED"],
  "holders": { "top_10_wallets_percent": 63.2, "creator_percent": 4.1 },
  "liquidity_lock": { "locked_or_burned_percent": 0 },
  "owner_controls": { "hidden_owner": false, "transfers_can_be_paused": null },
  "liquidity": { "total_usd": 48210.5, "volume_24h_usd": 9120.0, "pairs_found": 2 },
  "security": { "is_honeypot": false, "buy_tax_percent": 0, "sell_tax_percent": 0 }
}
```

## Payment (x402 v2)
- **Scheme:** `exact`
- **Network:** Base (`eip155:8453`)
- **Asset:** USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
- **Recipient:** `0xe77F4Cd6497f188034256E0832490f180c1c4A34`
- **Facilitator:** PayAI (default)

Order of a paid call: verify the payment, run the check, settle, then return the data. Data is only returned after settlement is confirmed. A paid request with a missing or invalid address is rejected without charge.

A result with `UNKNOWN` or missing fields is still a paid result.

## Deploy your own
The whole service is one Cloudflare Worker, `worker.js`. Change the payout address and `WORKER_URL` in the code before deploying a copy.

| Setting | Type | Purpose |
|---|---|---|
| `DB` | D1 binding (optional) | Usage and revenue counts. Create the tables with `schema.sql` |
| `TELEMETRY_SALT` | Secret (recommended) | Hashes client identifiers |
| `FACILITATOR_URL` | Variable (optional) | Overrides the default facilitator |
| `FACILITATOR_AUTHORIZATION` | Secret (optional) | For facilitators that require authentication |

## Limits
- Data comes from [GoPlus](https://gopluslabs.io) and [DexScreener](https://dexscreener.com).
- `null` means the source did not report it. It does not mean safe.
- `UNKNOWN` means there was not enough data to judge the token.
- Tokens GoPlus marks as trusted keep their verdict even if owner-control flags are listed.
- Results may be cached for about 60 seconds.
- This is automated screening, not financial advice. `LOW_RISK` does not guarantee a token is safe.
