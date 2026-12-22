// タロットAIリーディングAPI（Cloudflare Workers）
//
// AIプロバイダは差し替え可能です:
//   1. Gemini API（第一候補）: Worker Secret「GEMINI_API_KEY」が設定されていれば使用。
//      モデルは環境変数 GEMINI_MODEL で変更可能（既定: gemini-2.5-flash）。
//   2. Workers AI（フォールバック）: AIバインディング（env.AI）を使用。
//      モデルは環境変数 WORKERS_AI_MODEL で変更可能。
// APIキー等の秘密情報はコードに書かず、必ず `wrangler secret put` で登録してください。

const MAX_BODY_BYTES = 16 * 1024;
const MAX_QUESTION_LEN = 300;
const MAX_CARDS = 21;
const MAX_OUTPUT_TOKENS = 1600;

// 簡易レート制限（同一アイソレート内のみ有効なベストエフォート対策。
// 本格運用では Cloudflare の Rate Limiting ルールや Turnstile の併用を推奨）
const RATE_LIMIT = { windowMs: 60 * 1000, max: 10 };
const hits = new Map();

function corsHeaders(env, request) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  let allowOrigin = null;
  if (allowed.length === 0) {
    // 未設定時は開発用に全許可。本番では wrangler.toml の ALLOWED_ORIGINS に
    // GitHub Pages のオリジン（例: https://<user>.github.io）を設定してください。
    allowOrigin = "*";
  } else if (allowed.includes(origin)) {
    allowOrigin = origin;
  }
  if (!allowOrigin) return null;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function rateLimited(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < RATE_LIMIT.windowMs);
  if (arr.length >= RATE_LIMIT.max) return true;
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return false;
}

function toneInstruction(tone) {
  if (tone <= 2) return "とてもふんわりと、優しく寄り添う口調で。断定を避け、希望の光を中心に語ってください。";
  if (tone <= 4) return "ふんわりと柔らかい口調で、前向きな解釈を中心に語ってください。";
  if (tone <= 6) return "穏やかさと率直さのバランスを取り、良い面と注意点の両方を語ってください。";
  if (tone <= 8) return "ズバリと率直に。結論を先に述べ、甘い言い回しを避けてください。";
  return "とてもズバリと、歯に衣着せぬ口調で。結論を最初の一文で断言し、耳の痛い指摘もはっきり述べてください。ただし人格否定はしないでください。";
}

function buildPrompt(input) {
  const cardLines = input.cards.map((c, i) =>
    `${i + 1}. 【${c.position}】${c.nameJa}（${c.nameEn}）${c.reversed ? "逆位置" : "正位置"} — キーワード: ${c.meaning}`
  ).join("\n");
  return [
    "あなたは経験豊富なタロット占い師です。以下のスプレッド結果を日本語でリーディングしてください。",
    "",
    `カテゴリ: ${input.category || "自由"}`,
    `スプレッド: ${input.spreadName}`,
    `質問: ${input.question || "（質問なし。全体の流れを見てください）"}`,
    "",
    "引かれたカード:",
    cardLines,
    "",
    "リーディングの指示:",
    `- 口調（テイスト ${input.tone}/10）: ${toneInstruction(input.tone)}`,
    "- 「全体の流れ」から始め、各カードを配置（ポジション）の意味と結びつけて解釈し、最後に具体的な助言で締めてください。",
    "- カード同士の関係や、逆位置・大アルカナの偏りにも触れてください。",
    "- 占いは娯楽・内省のためのものとして語り、医療・法律・投資の断定的な助言はしないでください。",
    "- 全体で600〜900字程度。見出しには「全体の流れ」「各カードの解釈」「助言」を使ってください。",
  ].join("\n");
}

async function callGemini(env, prompt) {
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.9 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Gemini empty response");
  return text;
}

async function callWorkersAI(env, prompt) {
  if (!env.AI) throw new Error("Workers AI binding (AI) is not configured");
  const model = env.WORKERS_AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  const result = await env.AI.run(model, {
    messages: [
      { role: "system", content: "あなたは日本語でリーディングするタロット占い師です。" },
      { role: "user", content: prompt },
    ],
    max_tokens: MAX_OUTPUT_TOKENS,
  });
  const text = (result?.response || "").trim();
  if (!text) throw new Error("Workers AI empty response");
  return text;
}

function validateInput(body) {
  if (!body || typeof body !== "object") return "invalid body";
  if (typeof body.spreadName !== "string" || body.spreadName.length > 100) return "invalid spreadName";
  if (body.question != null && (typeof body.question !== "string" || body.question.length > MAX_QUESTION_LEN)) {
    return "question too long";
  }
  if (!Array.isArray(body.cards) || body.cards.length === 0 || body.cards.length > MAX_CARDS) {
    return "invalid cards";
  }
  for (const c of body.cards) {
    if (!c || typeof c.position !== "string" || typeof c.nameJa !== "string" ||
        c.position.length > 60 || c.nameJa.length > 60) return "invalid card";
  }
  const tone = Number(body.tone);
  if (!Number.isInteger(tone) || tone < 1 || tone > 10) return "invalid tone";
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);

    if (request.method === "OPTIONS") {
      if (!cors) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: cors });
    }
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, gemini: Boolean(env.GEMINI_API_KEY), workersAI: Boolean(env.AI) }, 200, cors || {});
    }
    if (url.pathname !== "/api/reading" || request.method !== "POST") {
      return json({ error: "not found" }, 404, cors || {});
    }
    if (!cors) return json({ error: "origin not allowed" }, 403, {});
    if (rateLimited(request)) {
      return json({ error: "rate limited. しばらく待ってからお試しください。" }, 429, cors);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: "body too large" }, 413, cors);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: "invalid json" }, 400, cors); }
    const invalid = validateInput(body);
    if (invalid) return json({ error: invalid }, 400, cors);

    const prompt = buildPrompt(body);
    const errors = [];

    // 第一候補: Gemini（日本語品質優先）
    if (env.GEMINI_API_KEY) {
      try {
        const reading = await callGemini(env, prompt);
        return json({ reading, provider: "gemini" }, 200, cors);
      } catch (e) {
        errors.push(`gemini: ${e.message}`);
      }
    }
    // フォールバック: Workers AI
    try {
      const reading = await callWorkersAI(env, prompt);
      return json({ reading, provider: "workers-ai" }, 200, cors);
    } catch (e) {
      errors.push(`workers-ai: ${e.message}`);
    }
    return json({ error: "AIリーディングを利用できませんでした", detail: errors.join("; ") }, 502, cors);
  },
};
