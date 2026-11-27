const PAY_TO = "0xe77F4Cd6497f188034256E0832490f180c1c4A34";
const ASSET = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // Base USDC
const NETWORK = "eip155:8453";
const FACILITATOR_URL = "https://x402.org/facilitator";

const TIERS = {
  "/v1/token/check": {
    priceUsd: "$0.01",
    amount: "10000",
    description: "Real-time Base ERC-20 token risk verdict, liquidity depth, 24h volume, and buy/sell pressure",
    outputExample: {
      chain: "base",
      address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      symbol: "USDC",
      risk_score: 10,
      verdict: "LOW_RISK",
      liquidity_usd: 12500000,
      volume_24h_usd: 48000000,
      buys_24h: 18420,
      sells_24h: 17910,
      flags: []
    }
  },
  "/v1/token/trending": {
    priceUsd: "$0.02",
    amount: "20000",
    description: "Top active & boosted Base tokens ranked by 24h volume and liquidity",
    outputExample: {
      chain: "base",
      count: 1,
      tokens: [
        {
          address: "0x4200000000000000000000000000000000000006",
          symbol: "WETH",
          price_usd: "3120.50",
          liquidity_usd: 42000000,
          volume_24h_usd: 95000000
        }
      ]
    }
  }
};

const MCP_TOOLS = [
  {
    name: "check_base_token_risk",
    title: "Check Base ERC-20 Token Risk & Liquidity",
    description:
      "Returns real-time Base token risk score, verdict, liquidity depth, 24h volume, and buy/sell activity ($0.01 USDC via x402 on Base).",
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description: "Base ERC-20 contract address (0x...)"
        }
      },
      required: ["address"]
    }
  },
  {
    name: "get_trending_base_tokens",
    title: "Get Trending Base Tokens",
    description:
      "Returns top active and boosted Base tokens with liquidity and 24h volume metrics ($0.02 USDC via x402 on Base).",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Max tokens to return (1-20, default 10)"
        }
      }
    }
  }
];

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        "Content-Type, Accept, X-PAYMENT, PAYMENT-SIGNATURE, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      ...extraHeaders
    }
  });
}

function buildPaymentRequired(url, path) {
  const tier = TIERS[path];
  const isTokenCheck = path === "/v1/token/check";

  const inputInfo = isTokenCheck
    ? {
        type: "http",
        method: "GET",
        queryParams: {
          address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
        }
      }
    : {
        type: "http",
        method: "GET",
        queryParams: {
          limit: 10
        }
      };

  const inputSchema = isTokenCheck
    ? {
        type: "object",
        properties: {
          type: { type: "string" },
          method: { type: "string" },
          queryParams: {
            type: "object",
            properties: {
              address: { type: "string" }
            },
            required: ["address"]
          }
        },
        required: ["type", "method", "queryParams"]
      }
    : {
        type: "object",
        properties: {
          type: { type: "string" },
          method: { type: "string" },
          queryParams: {
            type: "object",
            properties: {
              limit: { type: "number" }
            }
          }
        },
        required: ["type", "method"]
      };

  return {
    x402Version: 2,
    error: "Payment Required",
    resource: {
      url: `${url.origin}${path}`,
      description: tier.description,
      mimeType: "application/json"
    },
    accepts: [
      {
        scheme: "exact",
        network: NETWORK,
        amount: tier.amount,
        asset: ASSET,
        payTo: PAY_TO,
        maxTimeoutSeconds: 60,
        extra: {
          name: "USD Coin",
          version: "2"
        }
      }
    ],
    extensions: {
      bazaar: {
        discoverable: true,
        info: {
          input: inputInfo,
          output: {
            type: "json",
            example: tier.outputExample
          }
        },
        schema: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          type: "object",
          properties: {
            input: inputSchema,
            output: {
              type: "object",
              properties: {
                type: { type: "string" },
                example: { type: "object" }
              },
              required: ["type"]
            }
          },
          required: ["input"]
        }
      }
    }
  };
}

async function verifyAndSettlePayment(paymentHeader, paymentRequirements) {
  let paymentPayload;
  try {
    paymentPayload = JSON.parse(atob(paymentHeader));
  } catch {
    try {
      paymentPayload = JSON.parse(paymentHeader);
    } catch {
      return { ok: false, error: "Invalid payment header encoding" };
    }
  }

  const verifyRes = await fetch(`${FACILITATOR_URL}/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ x402Version: 2, paymentPayload, paymentRequirements })
  });
  const verifyData = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok || !verifyData.isValid) {
    return { ok: false, error: verifyData.invalidReason || "Payment verification failed" };
  }

  const settleRes = await fetch(`${FACILITATOR_URL}/settle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ x402Version: 2, paymentPayload, paymentRequirements })
  });
  const settleData = await settleRes.json().catch(() => ({}));
  if (!settleRes.ok || !settleData.success) {
    return { ok: false, error: settleData.errorReason || "Payment settlement failed" };
  }

  return { ok: true, settlement: settleData };
}

async function fetchTokenCheck(address) {
  const clean = (address || "").trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
    return {
      error: "Invalid Base contract address. Pass ?address=0x...",
      example: "/v1/token/check?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
    };
  }

  const res = await fetch(`https://api.dexscreener.com/token-pairs/v1/base/${clean}`);
  const pairs = await res.json().catch(() => []);
  if (!Array.isArray(pairs) || pairs.length === 0) {
    return {
      chain: "base",
      address: clean,
      found: false,
      risk_score: 95,
      verdict: "NO_LIQUIDITY_FOUND",
      flags: ["NO_ACTIVE_BASE_DEX_PAIRS"]
    };
  }

  pairs.sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
  const top = pairs[0];
  const liq = Number(top.liquidity?.usd || 0);
  const vol24 = Number(top.volume?.h24 || 0);
  const buys = Number(top.txns?.h24?.buys || 0);
  const sells = Number(top.txns?.h24?.sells || 0);
  const ageHours = top.pairCreatedAt ? Math.round((Date.now() - top.pairCreatedAt) / 3600000) : null;

  const flags = [];
  let risk = 15;
  if (liq < 5000) {
    flags.push("VERY_LOW_LIQUIDITY");
    risk += 40;
  } else if (liq < 25000) {
    flags.push("LOW_LIQUIDITY");
    risk += 20;
  }
  if (vol24 < 1000) {
    flags.push("LOW_24H_VOLUME");
    risk += 15;
  }
  if (buys > 20 && sells === 0) {
    flags.push("ZERO_SELLS_HONEYPOT_WARNING");
    risk += 45;
  }
  if (ageHours !== null && ageHours < 6) {
    flags.push("NEW_POOL_UNDER_6H");
    risk += 15;
  }

  risk = Math.min(100, risk);
  const verdict = risk >= 70 ? "HIGH_RISK" : risk >= 40 ? "MEDIUM_RISK" : "LOW_RISK";

  return {
    chain: "base",
    address: clean,
    symbol: top.baseToken?.symbol || "UNKNOWN",
    name: top.baseToken?.name || "Unknown Token",
    dex: top.dexId,
    pair_address: top.pairAddress,
    price_usd: top.priceUsd || null,
    liquidity_usd: liq,
    volume_24h_usd: vol24,
    price_change_24h_pct: top.priceChange?.h24 ?? null,
    buys_24h: buys,
    sells_24h: sells,
    pool_age_hours: ageHours,
    pools_found: pairs.length,
    risk_score: risk,
    verdict,
    flags,
    timestamp: new Date().toISOString()
  };
}

async function fetchTrendingBase(limit = 10) {
  const max = Math.min(20, Math.max(1, Number(limit) || 10));
  const res = await fetch("https://api.dexscreener.com/token-boosts/top/v1");
  const raw = await res.json().catch(() => []);
  const baseTokens = (Array.isArray(raw) ? raw : [])
    .filter((item) => item.chainId === "base" && item.tokenAddress)
    .slice(0, max);

  if (baseTokens.length === 0) {
    return { chain: "base", count: 0, tokens: [], timestamp: new Date().toISOString() };
  }

  const addresses = baseTokens.map((t) => t.tokenAddress).join(",");
  const pairsRes = await fetch(`https://api.dexscreener.com/tokens/v1/base/${addresses}`);
  const pairList = await pairsRes.json().catch(() => []);

  const tokens = (Array.isArray(pairList) ? pairList : []).slice(0, max).map((p) => ({
    address: p.baseToken?.address,
    symbol: p.baseToken?.symbol,
    name: p.baseToken?.name,
    dex: p.dexId,
    price_usd: p.priceUsd || null,
    liquidity_usd: Number(p.liquidity?.usd || 0),
    volume_24h_usd: Number(p.volume?.h24 || 0),
    price_change_24h_pct: p.priceChange?.h24 ?? null
  }));

  return {
    chain: "base",
    count: tokens.length,
    tokens,
    timestamp: new Date().toISOString()
  };
}

async function handleMcpRequest(request, url) {
  if (request.method === "GET") {
    return jsonResponse({
      name: "prectiongod-token-intel-mcp",
      version: "1.0.0",
      protocolVersion: "2026-07-28",
      transport: "streamable-http",
      endpoint: `${url.origin}/mcp`,
      tools: MCP_TOOLS.map((t) => t.name)
    });
  }

  if (request.method === "DELETE") {
    return new Response(null, { status: 204 });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }

  const id = body.id ?? null;
  const method = body.method;

  if (method === "notifications/initialized") {
    return new Response(null, { status: 202 });
  }

  if (method === "initialize" || method === "server/discover") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2026-07-28",
        capabilities: { tools: {} },
        serverInfo: {
          name: "prectiongod-token-intel-mcp",
          version: "1.0.0"
        }
      }
    });
  }

  if (method === "tools/list") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS }
    });
  }

  if (method === "tools/call") {
    const toolName = body.params?.name;
    const args = body.params?.arguments || {};
    const route =
      toolName === "check_base_token_risk"
        ? "/v1/token/check"
        : toolName === "get_trending_base_tokens"
          ? "/v1/token/trending"
          : null;

    if (!route) {
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown tool: ${toolName}` }
      });
    }

    const paymentHeader =
      request.headers.get("PAYMENT-SIGNATURE") ||
      request.headers.get("X-PAYMENT") ||
      "";
    const paymentRequired = buildPaymentRequired(url, route);

    if (!paymentHeader) {
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id,
          error: {
            code: 402,
            message: "Payment Required via x402 on Base (USDC)",
            data: paymentRequired
          }
        },
        402,
        { "PAYMENT-REQUIRED": btoa(JSON.stringify(paymentRequired)) }
      );
    }

    const settled = await verifyAndSettlePayment(paymentHeader, paymentRequired.accepts[0]);
    if (!settled.ok) {
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id,
          error: {
            code: 402,
            message: settled.error,
            data: paymentRequired
          }
        },
        402
      );
    }

    const payload =
      route === "/v1/token/check"
        ? await fetchTokenCheck(args.address)
        : await fetchTrendingBase(args.limit);

    return jsonResponse(
      {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload) }],
          structuredContent: payload
        }
      },
      200,
      { "PAYMENT-RESPONSE": btoa(JSON.stringify(settled.settlement)) }
    );
  }

  return jsonResponse({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` }
  });
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return jsonResponse({ ok: true });
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/mcp") {
      return handleMcpRequest(request, url);
    }

    if (path === "/") {
      return jsonResponse({
        name: "PrectionGod Base Token Risk & Liquidity API",
        version: "1.0.0",
        network: "base",
        chainId: NETWORK,
        asset: ASSET,
        payTo: PAY_TO,
        discoverable: true,
        endpoints: {
          mcp_streamable_http: `${url.origin}/mcp`,
          token_check: {
            path: "/v1/token/check?address=0x...",
            price: "$0.01 USDC",
            micros: "10000"
          },
          trending_base: {
            path: "/v1/token/trending",
            price: "$0.02 USDC",
            micros: "20000"
          },
          x402_discovery: "/.well-known/x402"
        },
        sample_verdict: {
          chain: "base",
          symbol: "USDC",
          risk_score: 10,
          verdict: "LOW_RISK",
          liquidity_usd: 12500000,
          volume_24h_usd: 48000000,
          flags: []
        }
      });
    }

    if (path === "/.well-known/x402") {
      return jsonResponse({
        version: 2,
        resources: [
          `${url.origin}/v1/token/check`,
          `${url.origin}/v1/token/trending`
        ]
      });
    }

    if (TIERS[path]) {
      const paymentHeader =
        request.headers.get("PAYMENT-SIGNATURE") ||
        request.headers.get("X-PAYMENT") ||
        "";

      const paymentRequired = buildPaymentRequired(url, path);

      if (!paymentHeader) {
        const encoded = btoa(JSON.stringify(paymentRequired));
        return jsonResponse(paymentRequired, 402, {
          "PAYMENT-REQUIRED": encoded
        });
      }

      const settled = await verifyAndSettlePayment(paymentHeader, paymentRequired.accepts[0]);
      if (!settled.ok) {
        return jsonResponse({ error: settled.error, paymentRequired }, 402);
      }

      const payload =
        path === "/v1/token/check"
          ? await fetchTokenCheck(url.searchParams.get("address"))
          : await fetchTrendingBase(url.searchParams.get("limit"));

      return jsonResponse(payload, 200, {
        "PAYMENT-RESPONSE": btoa(JSON.stringify(settled.settlement))
      });
    }

    return jsonResponse({ error: "Not found" }, 404);
  }
};
