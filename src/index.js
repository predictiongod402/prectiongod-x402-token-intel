const PAYOUT_WALLET = "0xe77F4Cd6497f188034256E0832490f180c1c4A34";
const FACILITATOR_URL = "https://x402.org/facilitator";
const NETWORK_V2 = "eip155:8453";
const NETWORK_V1 = "base";
const USDC_BASE_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WORKER_URL = "https://x402-token-intel.predictiongod.workers.dev";
const GLAMA_CLAIM_TOKEN = "glama_claim_Z5uOfXKg70N3F6cH1ERZwUxlPBrlEToc";
const GLAMA_CLAIM_PATH = "/mcp/.well-known/glama.json";
const SUPPORTED_MCP_VERSIONS = ["2025-03-26", "2024-11-05"];

const ENDPOINT_PRICING = {
  check: {
    path: "/v1/token/check",
    micros: "10000",
    usdLabel: "$0.01",
    desc: "Base ERC-20 token risk verdict, honeypot/tax audit, and DEX liquidity depth ($0.01 USDC on Base)."
  },
  trending: {
    path: "/v1/token/trending",
    micros: "20000",
    usdLabel: "$0.02",
    desc: "Top active Base tokens ranked by 24h liquidity, volume, and safety verdict ($0.02 USDC on Base)."
  }
};

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-PAYMENT, PAYMENT-SIGNATURE",
      ...extraHeaders
    }
  });
}

function encodeBase64Json(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodePaymentHeader(rawHeader) {
  if (!rawHeader || typeof rawHeader !== "string") return null;
  const trimmed = rawHeader.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    try {
      const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }
}

function isValidEvmAddress(addr) {
  return typeof addr === "string" && /^0x[a-fA-F0-9]{40}$/.test(addr.trim());
}

function buildPaymentPayload(resourceUrl, endpointCfg, queryExample = {}) {
  return {
    x402Version: 2,
    error: "Payment Required",
    resource: {
      url: resourceUrl,
      description: endpointCfg.desc,
      mimeType: "application/json"
    },
    accepts: [
      {
        scheme: "exact",
        network: NETWORK_V2,
        amount: endpointCfg.micros,
        maxAmountRequired: endpointCfg.micros,
        resource: resourceUrl,
        description: endpointCfg.desc,
        mimeType: "application/json",
        payTo: PAYOUT_WALLET,
        maxTimeoutSeconds: 60,
        asset: USDC_BASE_ADDRESS,
        extra: {
          name: "USD Coin",
          version: "2"
        }
      }
    ],
    extensions: {
      bazaar: {
        info: {
          input: {
            type: "http",
            method: "GET",
            queryParams: queryExample
          },
          output: {
            type: "json"
          }
        }
      }
    }
  };
}

async function verifyAndSettle(request, paymentPayload402) {
  const rawPaymentHeader = request.headers.get("PAYMENT-SIGNATURE") || request.headers.get("X-PAYMENT");
  const encodedReq = encodeBase64Json(paymentPayload402);

  if (!rawPaymentHeader) {
    return {
      ok: false,
      response: jsonResponse(paymentPayload402, 402, {
        "PAYMENT-REQUIRED": encodedReq,
        "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE"
      })
    };
  }

  const paymentPayload = decodePaymentHeader(rawPaymentHeader);
  if (!paymentPayload) {
    return {
      ok: false,
      response: jsonResponse(
        { ...paymentPayload402, error: "Malformed payment header" },
        402,
        {
          "PAYMENT-REQUIRED": encodedReq,
          "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE"
        }
      )
    };
  }

  const verifyRes = await fetch(`${FACILITATOR_URL}/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      x402Version: 2,
      paymentPayload,
      paymentRequirements: paymentPayload402.accepts[0]
    })
  });
  const verifyData = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok || verifyData?.isValid === false) {
    return {
      ok: false,
      response: jsonResponse(
        { ...paymentPayload402, error: "Invalid or unverified payment", details: verifyData },
        402,
        {
          "PAYMENT-REQUIRED": encodedReq,
          "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE"
        }
      )
    };
  }

  const settleRes = await fetch(`${FACILITATOR_URL}/settle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      x402Version: 2,
      paymentPayload,
      paymentRequirements: paymentPayload402.accepts[0]
    })
  }).catch(() => null);

  const settleData = settleRes && settleRes.ok ? await settleRes.json().catch(() => ({})) : {};
  return {
    ok: true,
    settlementHeader: Object.keys(settleData).length > 0 ? encodeBase64Json(settleData) : null
  };
}

async function analyzeBaseToken(tokenAddress) {
  const normalized = tokenAddress.trim().toLowerCase();
  const [dexRes, goPlusRes] = await Promise.all([
    fetch(`https://api.dexscreener.com/latest/dex/tokens/${normalized}`).catch(() => null),
    fetch(`https://api.gopluslabs.io/api/v1/token_security/8453?contract_addresses=${normalized}`).catch(() => null)
  ]);

  const dexJson = dexRes && dexRes.ok ? await dexRes.json().catch(() => ({})) : {};
  const goPlusJson = goPlusRes && goPlusRes.ok ? await goPlusRes.json().catch(() => ({})) : {};

  const basePairs = (Array.isArray(dexJson?.pairs) ? dexJson.pairs : [])
    .filter((p) => String(p.chainId || "").toLowerCase() === "base")
    .sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));

  const topPair = basePairs[0] || null;
  const totalLiquidityUsd = basePairs.reduce((acc, p) => acc + Number(p?.liquidity?.usd || 0), 0);
  const volume24hUsd = basePairs.reduce((acc, p) => acc + Number(p?.volume?.h24 || 0), 0);

  const sec = goPlusJson?.result?.[normalized] || null;
  const isHoneypot = sec?.is_honeypot === "1";
  const buyTaxPct = sec?.buy_tax != null ? Number((Number(sec.buy_tax) * 100).toFixed(2)) : null;
  const sellTaxPct = sec?.sell_tax != null ? Number((Number(sec.sell_tax) * 100).toFixed(2)) : null;
  const isOpenSource = sec?.is_open_source === "1";
  const isMintable = sec?.is_mintable === "1";

  const flags = [];
  if (isHoneypot) flags.push("HONEYPOT_DETECTED");
  if (buyTaxPct != null && buyTaxPct > 10) flags.push(`HIGH_BUY_TAX_${buyTaxPct}%`);
  if (sellTaxPct != null && sellTaxPct > 10) flags.push(`HIGH_SELL_TAX_${sellTaxPct}%`);
  if (sec && !isOpenSource) flags.push("UNVERIFIED_SOURCE");
  if (isMintable) flags.push("MINTABLE_SUPPLY");
  if (totalLiquidityUsd < 10000) flags.push("LOW_LIQUIDITY_UNDER_10K");

  let verdict = "LOW_RISK";
  if (isHoneypot || (sellTaxPct != null && sellTaxPct >= 25)) {
    verdict = "CRITICAL_AVOID";
  } else if (flags.length >= 2 || totalLiquidityUsd < 5000) {
    verdict = "HIGH_RISK";
  } else if (flags.length === 1) {
    verdict = "MODERATE_RISK";
  }

  return {
    timestamp: new Date().toISOString(),
    chain: "base",
    chainId: NETWORK_V2,
    token: {
      address: tokenAddress.trim(),
      symbol: topPair?.baseToken?.symbol || sec?.token_symbol || "UNKNOWN",
      name: topPair?.baseToken?.name || sec?.token_name || "Unknown Base Token"
    },
    verdict,
    risk_flags: flags,
    liquidity: {
      total_usd: Number(totalLiquidityUsd.toFixed(2)),
      volume_24h_usd: Number(volume24hUsd.toFixed(2)),
      pairs_found: basePairs.length,
      primary_dex: topPair?.dexId || null,
      price_usd: topPair?.priceUsd ? Number(topPair.priceUsd) : null
    },
    security: sec
      ? {
          is_honeypot: isHoneypot,
          is_open_source: isOpenSource,
          is_mintable: isMintable,
          buy_tax_percent: buyTaxPct,
          sell_tax_percent: sellTaxPct,
          holder_count: sec.holder_count ? Number(sec.holder_count) : null
        }
      : null
  };
}

async function fetchTrendingBaseTokens(limit = 10) {
  const cappedLimit = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const res = await fetch("https://api.dexscreener.com/token-boosts/top/v1").catch(() => null);
  const raw = res && res.ok ? await res.json().catch(() => []) : [];
  const baseAddresses = [];
  const seen = new Set();

  for (const item of Array.isArray(raw) ? raw : []) {
    if (String(item?.chainId || "").toLowerCase() !== "base") continue;
    const addr = String(item?.tokenAddress || "").trim();
    if (!isValidEvmAddress(addr) || seen.has(addr.toLowerCase())) continue;
    seen.add(addr.toLowerCase());
    baseAddresses.push(addr);
    if (baseAddresses.length >= cappedLimit) break;
  }

  const fallbackBaseTokens = [
    "0x4200000000000000000000000000000000000006",
    "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    "0x532f27101965dd16442E59d40670FaF5eBB142E4",
    "0x940181a94A35A4569E4529A3CDfB74e38FD98631"
  ];
  for (const fb of fallbackBaseTokens) {
    if (baseAddresses.length >= cappedLimit) break;
    if (!seen.has(fb.toLowerCase())) {
      seen.add(fb.toLowerCase());
      baseAddresses.push(fb);
    }
  }

  const results = await Promise.all(baseAddresses.map((addr) => analyzeBaseToken(addr)));
  results.sort((a, b) => (b.liquidity?.volume_24h_usd || 0) - (a.liquidity?.volume_24h_usd || 0));

  return {
    timestamp: new Date().toISOString(),
    chain: "base",
    chainId: NETWORK_V2,
    count: results.length,
    tokens: results
  };
}

async function handleTokenCheck(request, ctx) {
  const url = new URL(request.url);
  const address = (url.searchParams.get("address") || url.searchParams.get("token") || "").trim();
  const paymentPayload402 = buildPaymentPayload(request.url, ENDPOINT_PRICING.check, {
    address: "0x4200000000000000000000000000000000000006"
  });

  const payCheck = await verifyAndSettle(request, paymentPayload402);
  if (!payCheck.ok) return payCheck.response;

  if (!isValidEvmAddress(address)) {
    return jsonResponse(
      { error: "Missing or invalid Base ERC-20 contract address (?address=0x...)" },
      400
    );
  }

  const cache = caches.default;
  const cacheKey = new Request(`https://cache.internal/v1/token/check?address=${address.toLowerCase()}&v=1.1.1`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const resp = new Response(hit.body, hit);
    resp.headers.set("X-Cache-Status", "HIT");
    if (payCheck.settlementHeader) resp.headers.set("PAYMENT-RESPONSE", payCheck.settlementHeader);
    resp.headers.set("Access-Control-Expose-Headers", "PAYMENT-REQUIRED, PAYMENT-RESPONSE");
    return resp;
  }

  const report = await analyzeBaseToken(address);
  const extraHeaders = {
    "Cache-Control": "public, max-age=60",
    "X-Cache-Status": "MISS",
    "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE"
  };
  if (payCheck.settlementHeader) extraHeaders["PAYMENT-RESPONSE"] = payCheck.settlementHeader;

  const fresh = jsonResponse(report, 200, extraHeaders);
  if (ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, fresh.clone()));
  return fresh;
}

async function handleTokenTrending(request, ctx) {
  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 10), 1), 25);
  const paymentPayload402 = buildPaymentPayload(request.url, ENDPOINT_PRICING.trending, {
    limit: 10
  });

  const payCheck = await verifyAndSettle(request, paymentPayload402);
  if (!payCheck.ok) return payCheck.response;

  const cache = caches.default;
  const cacheKey = new Request(`https://cache.internal/v1/token/trending?limit=${limit}&v=1.1.1`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const resp = new Response(hit.body, hit);
    resp.headers.set("X-Cache-Status", "HIT");
    if (payCheck.settlementHeader) resp.headers.set("PAYMENT-RESPONSE", payCheck.settlementHeader);
    resp.headers.set("Access-Control-Expose-Headers", "PAYMENT-REQUIRED, PAYMENT-RESPONSE");
    return resp;
  }

  const trending = await fetchTrendingBaseTokens(limit);
  const extraHeaders = {
    "Cache-Control": "public, max-age=60",
    "X-Cache-Status": "MISS",
    "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE"
  };
  if (payCheck.settlementHeader) extraHeaders["PAYMENT-RESPONSE"] = payCheck.settlementHeader;

  const fresh = jsonResponse(trending, 200, extraHeaders);
  if (ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, fresh.clone()));
  return fresh;
}

async function handleMcpPost(request, ctx) {
  const body = await request.json().catch(() => ({}));
  const id = body.id ?? 1;
  const method = body.method;
  const requestedProtocol = body.params?.protocolVersion;
  const protocolVersion = SUPPORTED_MCP_VERSIONS.includes(requestedProtocol)
    ? requestedProtocol
    : "2025-03-26";

  const tools = [
    {
      name: "check_base_token_risk",
      title: "Check Base Token Risk & Liquidity",
      description:
        "Audits a Base ERC-20 token address for honeypot flags, buy/sell taxes, source verification, and DEX liquidity depth ($0.01 USDC on Base).",
      inputSchema: {
        type: "object",
        properties: {
          address: {
            type: "string",
            description: "Base ERC-20 token contract address (0x...)"
          }
        },
        required: ["address"]
      },
      annotations: {
        title: "Check Base Token Risk & Liquidity",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true
      }
    },
    {
      name: "get_trending_base_tokens",
      title: "Get Trending Base Tokens",
      description:
        "Returns active trending Base tokens with 24h volume, liquidity depth, and automated risk verdicts ($0.02 USDC on Base).",
      inputSchema: {
        type: "object",
        properties: {
          limit: {
            type: "number",
            description: "Number of trending Base tokens to return (1-25, default 10)",
            default: 10
          }
        }
      },
      annotations: {
        title: "Get Trending Base Tokens",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true
      }
    }
  ];

  if (method === "initialize" || method === "server/discover") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: "prectiongod-token-intel-mcp", version: "1.1.1" }
      }
    });
  }
  if (method === "notifications/initialized") return new Response(null, { status: 202 });
  if (method === "ping") return jsonResponse({ jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") return jsonResponse({ jsonrpc: "2.0", id, result: { tools } });
  if (method === "resources/list") return jsonResponse({ jsonrpc: "2.0", id, result: { resources: [] } });
  if (method === "prompts/list") return jsonResponse({ jsonrpc: "2.0", id, result: { prompts: [] } });

  if (method === "tools/call") {
    const toolName = body.params?.name;
    const args = body.params?.arguments || {};
    const paymentHeader = request.headers.get("PAYMENT-SIGNATURE") || request.headers.get("X-PAYMENT");

    if (toolName === "check_base_token_risk") {
      const qs = new URLSearchParams();
      if (args.address) qs.set("address", String(args.address));
      const targetUrl = `${WORKER_URL}/v1/token/check?${qs.toString()}`;
      const internalRes = await handleTokenCheck(
        new Request(targetUrl, {
          method: "GET",
          headers: paymentHeader ? { "PAYMENT-SIGNATURE": paymentHeader } : {}
        }),
        ctx
      );
      const data = await internalRes.json();
      if (internalRes.status === 402) {
        return jsonResponse(
          {
            jsonrpc: "2.0",
            id,
            error: { code: 402, message: "Payment Required ($0.01 USDC on Base)", data }
          },
          402
        );
      }
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data
        }
      });
    }

    if (toolName === "get_trending_base_tokens") {
      const qs = new URLSearchParams();
      if (args.limit != null) qs.set("limit", String(args.limit));
      const targetUrl = `${WORKER_URL}/v1/token/trending?${qs.toString()}`;
      const internalRes = await handleTokenTrending(
        new Request(targetUrl, {
          method: "GET",
          headers: paymentHeader ? { "PAYMENT-SIGNATURE": paymentHeader } : {}
        }),
        ctx
      );
      const data = await internalRes.json();
      if (internalRes.status === 402) {
        return jsonResponse(
          {
            jsonrpc: "2.0",
            id,
            error: { code: 402, message: "Payment Required ($0.02 USDC on Base)", data }
          },
          402
        );
      }
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data
        }
      });
    }

    return jsonResponse(
      { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${toolName}` } },
      404
    );
  }

  return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && path === GLAMA_CLAIM_PATH) {
      return jsonResponse(
        {
          $schema: "https://glama.ai/mcp/schemas/connector.json",
          claim: GLAMA_CLAIM_TOKEN
        },
        200,
        { "Cache-Control": "public, max-age=300" }
      );
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-PAYMENT, PAYMENT-SIGNATURE"
        }
      });
    }

    if (path === "/") {
      return jsonResponse({
        name: "PrectionGod Base Token Risk & Liquidity API",
        version: "1.1.1",
        network: NETWORK_V1,
        chainId: NETWORK_V2,
        asset: USDC_BASE_ADDRESS,
        payTo: PAYOUT_WALLET,
        discoverable: true,
        endpoints: {
          check: { path: "/v1/token/check", price: "$0.01 USDC", micros: "10000" },
          trending: { path: "/v1/token/trending", price: "$0.02 USDC", micros: "20000" },
          mcp: { path: "/mcp", price: "Matches selected tool" },
          openapi: "/openapi.json",
          x402_discovery: "/.well-known/x402"
        }
      });
    }

    if (path === "/.well-known/x402") {
      return jsonResponse({
        x402Version: 2,
        name: "PrectionGod Base Token Risk & Liquidity API",
        description: "Base ERC-20 token risk verdict, liquidity depth, and trending tokens.",
        discoverable: true,
        network: NETWORK_V2,
        asset: USDC_BASE_ADDRESS,
        payTo: PAYOUT_WALLET,
        endpoints: [
          { path: "/v1/token/check", method: "GET", price: "10000", currency: "USDC", discoverable: true },
          { path: "/v1/token/trending", method: "GET", price: "20000", currency: "USDC", discoverable: true }
        ]
      });
    }

    if (path === "/openapi.json") {
      return jsonResponse({
        openapi: "3.1.0",
        info: { title: "PrectionGod Base Token Risk & Liquidity API", version: "1.1.1" },
        servers: [{ url: WORKER_URL }],
        paths: {
          "/v1/token/check": {
            get: {
              summary: "Base token risk & liquidity check ($0.01 USDC)",
              responses: { "200": { description: "OK" }, "402": { description: "Payment Required" } }
            }
          },
          "/v1/token/trending": {
            get: {
              summary: "Trending Base tokens ($0.02 USDC)",
              responses: { "200": { description: "OK" }, "402": { description: "Payment Required" } }
            }
          }
        }
      });
    }

    if (path === "/mcp") {
      if (request.method === "POST") return handleMcpPost(request, ctx);
      return jsonResponse({
        name: "prectiongod-token-intel-mcp",
        version: "1.1.1",
        protocolVersion: "2025-03-26",
        transport: "streamable-http",
        x402: {
          network: NETWORK_V2,
          asset: USDC_BASE_ADDRESS,
          payTo: PAYOUT_WALLET,
          endpoints: { check: "10000", trending: "20000" }
        }
      });
    }

    if (path === "/v1/token/check" || path === "/v1/token/check/") return handleTokenCheck(request, ctx);
    if (path === "/v1/token/trending" || path === "/v1/token/trending/") return handleTokenTrending(request, ctx);

    return jsonResponse({ error: "Not found" }, 404);
  }
};
