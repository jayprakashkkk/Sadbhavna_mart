/**
 * Cloudflare Pages Function for OTP-Free Phone Number Accounts (/api/users)
 *
 * Stores per-phone user profiles, saved wishlist (`favs`), and cart across devices.
 * Also fetches matching past orders for that phone number so logging in on any
 * device restores the student's profile, wishlist, cart, and order history.
 *
 * Supports Neon PostgreSQL OR GitHub Repo (`users.json` + `orders.json` via GITHUB_TOKEN).
 */

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
}

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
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

async function ensureUsersTable(env) {
  await runSql(
    env,
    `CREATE TABLE IF NOT EXISTS sadbhavna_users (
      phone TEXT PRIMARY KEY,
      name TEXT DEFAULT '',
      room TEXT DEFAULT '',
      hostel TEXT DEFAULT '',
      favs JSONB DEFAULT '[]'::jsonb,
      cart JSONB DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  );
}

async function ghGetJsonFile(env, filePath, fallbackVal) {
  const repo = env.GITHUB_REPO || "jayprakashkkk/Sadbhavna_mart";
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${filePath}?ref=${branch}&t=${Date.now()}`, {
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "User-Agent": "Sadbhavna-Mart-Users"
    }
  });
  if (res.status === 404) return { sha: null, data: fallbackVal };
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `GitHub HTTP ${res.status}`);
  let parsed = fallbackVal;
  try {
    parsed = JSON.parse(b64DecodeUtf8(data.content));
  } catch (e) {}
  return { sha: data.sha, data: parsed };
}

async function ghSaveJsonFile(env, filePath, payload, sha, message) {
  const repo = env.GITHUB_REPO || "jayprakashkkk/Sadbhavna_mart";
  const branch = env.GITHUB_BRANCH || "main";
  const body = {
    message,
    content: b64EncodeUtf8(JSON.stringify(payload, null, 2) + "\n"),
    branch
  };
  if (sha) body.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${filePath}`, {
    method: "PUT",
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "User-Agent": "Sadbhavna-Mart-Users",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `GitHub PUT HTTP ${res.status}`);
}

async function getOrdersForPhone(env, phone, hasNeon) {
  try {
    if (hasNeon) {
      const rows = await runSql(
        env,
        `SELECT id, name, room, hostel, phone, payment, note, items, total, date_text AS date FROM sadbhavna_orders ORDER BY created_at DESC LIMIT 300;`
      ).catch(() => []);
      return rows.filter(o => normalizePhone(o.phone) === phone);
    }
    if (env.GITHUB_TOKEN) {
      const { data } = await ghGetJsonFile(env, "orders.json", []);
      return (Array.isArray(data) ? data : []).filter(o => normalizePhone(o.phone) === phone);
    }
  } catch (e) {}
  return [];
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === "OPTIONS") {
    return jsonResponse({}, 204);
  }

  const hasNeon = Boolean(env.NEON_SQL_URL && env.NEON_CONN_STR);
  const hasGitHub = Boolean(env.GITHUB_TOKEN);

  if (!hasNeon && !hasGitHub) {
    return jsonResponse({ fallback: true, message: "Database not configured" }, 503);
  }

  try {
    if (request.method === "GET") {
      const url = new URL(request.url);
      const phone = normalizePhone(url.searchParams.get("phone"));
      if (phone.length < 10) {
        return jsonResponse({ ok: false, error: "Valid 10-digit phone required" }, 400);
      }

      const orders = await getOrdersForPhone(env, phone, hasNeon);
      if (hasNeon) {
        await ensureUsersTable(env);
        const rows = await runSql(env, `SELECT phone, name, room, hostel, favs, cart, updated_at FROM sadbhavna_users WHERE phone = $1;`, [phone]);
        const user = rows[0] || null;
        return jsonResponse({ ok: true, returning: Boolean(user || orders.length), user, orders });
      }

      const { data: usersMap } = await ghGetJsonFile(env, "users.json", {});
      const user = (usersMap && typeof usersMap === "object" && usersMap[phone]) || null;
      return jsonResponse({ ok: true, returning: Boolean(user || orders.length), user, orders });
    }

    if (request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
      }

      const phone = normalizePhone(body.phone);
      if (phone.length < 10) {
        return jsonResponse({ ok: false, error: "Enter valid 10-digit phone number" }, 400);
      }

      const action = body.action || "login";
      const orders = await getOrdersForPhone(env, phone, hasNeon);

      if (hasNeon) {
        await ensureUsersTable(env);
        const existingRows = await runSql(env, `SELECT phone, name, room, hostel, favs, cart FROM sadbhavna_users WHERE phone = $1;`, [phone]);
        const existing = existingRows[0] || null;
        const returning = Boolean(existing || orders.length);

        const latestOrder = orders[0] || {};
        const merged = {
          phone,
          name: body.name !== undefined ? String(body.name) : (existing?.name || latestOrder.name || ""),
          room: body.room !== undefined ? String(body.room) : (existing?.room || latestOrder.room || ""),
          hostel: body.hostel !== undefined ? String(body.hostel) : (existing?.hostel || latestOrder.hostel || ""),
          favs: Array.isArray(body.favs) ? body.favs : (Array.isArray(existing?.favs) ? existing.favs : []),
          cart: body.cart && typeof body.cart === "object" ? body.cart : (existing?.cart && typeof existing.cart === "object" ? existing.cart : {})
        };

        await runSql(
          env,
          `INSERT INTO sadbhavna_users (phone, name, room, hostel, favs, cart, updated_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, NOW())
           ON CONFLICT (phone) DO UPDATE SET
             name = EXCLUDED.name,
             room = EXCLUDED.room,
             hostel = EXCLUDED.hostel,
             favs = EXCLUDED.favs,
             cart = EXCLUDED.cart,
             updated_at = NOW();`,
          [merged.phone, merged.name, merged.room, merged.hostel, JSON.stringify(merged.favs), JSON.stringify(merged.cart)]
        );

        return jsonResponse({ ok: true, action, returning, user: merged, orders });
      }

      // GitHub users.json backend with SHA retry
      let resultUser = null;
      let returning = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const { sha, data } = await ghGetJsonFile(env, "users.json", {});
        const usersMap = data && typeof data === "object" && !Array.isArray(data) ? data : {};
        const existing = usersMap[phone] || null;
        returning = Boolean(existing || orders.length);

        const latestOrder = orders[0] || {};
        const merged = {
          phone,
          name: body.name !== undefined ? String(body.name) : (existing?.name || latestOrder.name || ""),
          room: body.room !== undefined ? String(body.room) : (existing?.room || latestOrder.room || ""),
          hostel: body.hostel !== undefined ? String(body.hostel) : (existing?.hostel || latestOrder.hostel || ""),
          favs: Array.isArray(body.favs) ? body.favs : (Array.isArray(existing?.favs) ? existing.favs : []),
          cart: body.cart && typeof body.cart === "object" ? body.cart : (existing?.cart && typeof existing.cart === "object" ? existing.cart : {}),
          updatedAt: Date.now()
        };

        usersMap[phone] = merged;
        resultUser = merged;
        try {
          await ghSaveJsonFile(env, "users.json", usersMap, sha, `${action === "sync" ? "Sync" : "Login"} user ${phone} [skip ci]`);
          break;
        } catch (err) {
          if (attempt === 1 || !String(err.message || "").toLowerCase().includes("match")) throw err;
        }
      }

      return jsonResponse({ ok: true, action, returning, user: resultUser, orders });
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || "Users API error" }, 500);
  }
}
