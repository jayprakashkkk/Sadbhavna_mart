/**
 * Cloudflare Pages Function for Shared Real-Time Orders (/api/orders)
 *
 * Supports two backends automatically:
 *   1) Neon PostgreSQL (if NEON_SQL_URL & NEON_CONN_STR are set)
 *   2) GitHub Repo `orders.json` (if GITHUB_TOKEN is set — uses [skip ci] commits)
 *
 * Falls back gracefully with HTTP 503 `{ fallback: true }` if neither is configured.
 */

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

async function runSql(env, query, params = []) {
  const res = await fetch(env.NEON_SQL_URL, {
    method: "POST",
    headers: {
      "Neon-Connection-String": env.NEON_CONN_STR,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ query, params })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || "Database error");
  }
  const data = await res.json();
  return data.rows || [];
}

async function ensureOrdersTable(env) {
  await runSql(
    env,
    `CREATE TABLE IF NOT EXISTS sadbhavna_orders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      room TEXT NOT NULL,
      hostel TEXT NOT NULL,
      phone TEXT NOT NULL,
      payment TEXT NOT NULL,
      note TEXT DEFAULT '',
      items TEXT NOT NULL,
      total INTEGER NOT NULL DEFAULT 0,
      date_str TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  );
}

function b64EncodeUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64DecodeUtf8(b64) {
  const bin = atob(String(b64 || "").replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function ghGetOrdersFile(env) {
  const repo = env.GITHUB_REPO || "jayprakashkkk/Sadbhavna_mart";
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/orders.json?ref=${branch}&t=${Date.now()}`, {
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "User-Agent": "Sadbhavna-Mart-Orders"
    }
  });
  if (res.status === 404) return { sha: null, orders: [] };
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `GitHub HTTP ${res.status}`);
  let orders = [];
  try { orders = JSON.parse(b64DecodeUtf8(data.content)) || []; } catch (e) { orders = []; }
  return { sha: data.sha, orders: Array.isArray(orders) ? orders : [] };
}

async function ghSaveOrdersFile(env, orders, sha, message) {
  const repo = env.GITHUB_REPO || "jayprakashkkk/Sadbhavna_mart";
  const branch = env.GITHUB_BRANCH || "main";
  const payload = {
    message,
    content: b64EncodeUtf8(JSON.stringify(orders, null, 2) + "\n"),
    branch
  };
  if (sha) payload.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/orders.json`, {
    method: "PUT",
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "User-Agent": "Sadbhavna-Mart-Orders",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `GitHub PUT HTTP ${res.status}`);
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === "OPTIONS") return jsonResponse({}, 204);

  const hasNeon = Boolean(env.NEON_SQL_URL && env.NEON_CONN_STR);
  const hasGithub = Boolean(env.GITHUB_TOKEN);

  if (!hasNeon && !hasGithub) {
    return jsonResponse({ fallback: true, orders: [], message: "Shared orders backend not configured" }, 503);
  }

  try {
    if (hasNeon) {
      await ensureOrdersTable(env);

      if (request.method === "GET") {
        const rows = await runSql(
          env,
          `SELECT id, name, room, hostel, phone, payment, note, items, total, date_str AS date
           FROM sadbhavna_orders
           ORDER BY created_at DESC
           LIMIT 200;`
        );
        return jsonResponse({ ok: true, source: "neon", orders: rows });
      }

      if (request.method === "POST") {
        const o = await request.json().catch(() => ({}));
        if (!o.id || !o.name || !o.items) {
          return jsonResponse({ ok: false, error: "Invalid order payload" }, 400);
        }
        await runSql(
          env,
          `INSERT INTO sadbhavna_orders (id, name, room, hostel, phone, payment, note, items, total, date_str)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (id) DO NOTHING;`,
          [
            String(o.id), String(o.name), String(o.room || ""), String(o.hostel || ""),
            String(o.phone || ""), String(o.payment || ""), String(o.note || ""),
            String(o.items), parseInt(o.total, 10) || 0, String(o.date || new Date().toLocaleString())
          ]
        );
        return jsonResponse({ ok: true, source: "neon" });
      }
    }

    // GitHub-backed shared orders.json
    if (request.method === "GET") {
      const { orders } = await ghGetOrdersFile(env);
      return jsonResponse({ ok: true, source: "github", orders: orders.slice().reverse() });
    }

    if (request.method === "POST") {
      const o = await request.json().catch(() => ({}));
      if (!o.id || !o.name || !o.items) {
        return jsonResponse({ ok: false, error: "Invalid order payload" }, 400);
      }

      // Retry once on SHA conflict from concurrent orders
      for (let attempt = 0; attempt < 2; attempt++) {
        const { sha, orders } = await ghGetOrdersFile(env);
        if (!orders.some(x => x && x.id === o.id)) {
          orders.push({
            id: String(o.id),
            name: String(o.name),
            room: String(o.room || ""),
            hostel: String(o.hostel || ""),
            phone: String(o.phone || ""),
            payment: String(o.payment || ""),
            note: String(o.note || ""),
            items: String(o.items),
            total: parseInt(o.total, 10) || 0,
            date: String(o.date || new Date().toLocaleString())
          });
        }
        try {
          await ghSaveOrdersFile(env, orders.slice(-300), sha, `Record order ${o.id} [skip ci]`);
          return jsonResponse({ ok: true, source: "github" });
        } catch (err) {
          if (attempt === 1) throw err;
        }
      }
    }

    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || "Orders error" }, 500);
  }
}
