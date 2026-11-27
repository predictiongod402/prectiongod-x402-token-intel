# PrectionGod Base Token Risk & Liquidity API (`prectiongod-x402-token-intel`)

Autonomous agent API and MCP connector (`x402 v2`, Coinbase Bazaar validated) providing real-time Base ERC-20 token risk scores, liquidity depth, 24h volume, buy/sell pressure, and trending Base tokens settled in USDC on Base (`eip155:8453`).

## Live Endpoints
- **Free Overview & Sample JSON:** `GET https://x402-token-intel.predictiongod.workers.dev/`
- **Token Risk & Liquidity Check ($0.01 USDC):** `GET https://x402-token-intel.predictiongod.workers.dev/v1/token/check?address=0x...`
- **Trending Base Tokens ($0.02 USDC):** `GET https://x402-token-intel.predictiongod.workers.dev/v1/token/trending`
- **x402 Discovery Manifest:** `GET https://x402-token-intel.predictiongod.workers.dev/.well-known/x402`

## Payment Details (x402 v2)
- **Scheme:** `exact`
- **Network:** Base (`eip155:8453`)
- **Asset:** USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
- **Recipient:** `0xe77F4Cd6497f188034256E0832490f180c1c4A34`
