// Stores the card's notes in Upstash Redis (Vercel Marketplace: Storage → Upstash for Redis).
const crypto = require("crypto");

const { createClient } = require("redis");

const REDIS_URL = process.env.REDIS_URL;
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const OWNER = process.env.OWNER_KEY || "";
const DESIGNS = ["birthday", "farewell", "anniversary", "baby"];
const MAX_NOTES = 500, MAX_ITEMS = 6, MAX_BYTES = 60000;

// Works with a plain REDIS_URL (Vercel Marketplace Redis) or an Upstash REST URL + token.
let client = null;
async function tcp() {
  if (client && client.isOpen) return client;
  client = createClient({ url: REDIS_URL, socket: { connectTimeout: 8000 } });
  client.on("error", e => console.error("redis", e && e.message));
  await client.connect();
  return client;
}
async function redis(...cmd) {
  if (REDIS_URL) return (await tcp()).sendCommand(cmd.map(String));
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: "Bearer " + TOKEN }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const isOwner = k => {
  if (!OWNER || typeof k !== "string" || k.length !== OWNER.length) return false;
  return crypto.timingSafeEqual(Buffer.from(k), Buffer.from(OWNER));
};
const fail = (res, status, code, error) => res.status(status).json({ code, error });

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!REDIS_URL && !(URL_ && TOKEN)) return fail(res, 500, "unavailable", "Storage is not connected. Add a Redis database in Vercel → Storage.");
  try {
    if (req.method === "GET") {
      const [flat, design] = await Promise.all([redis("HGETALL", "card:notes"), redis("GET", "card:design")]);
      const notes = {};
      for (let i = 0; flat && i < flat.length; i += 2) { try { notes[flat[i]] = JSON.parse(flat[i + 1]); } catch {} }
      return res.status(200).json({ notes, design: design || null, owner: isOwner(req.headers["x-owner-key"]) });
    }
    if (req.method !== "POST") return fail(res, 405, "invalid_argument", "Method not allowed");

    let b = req.body;
    if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = null; } }
    b = b || {};
    const owner = isOwner(b.key);

    if (b.op === "design") {
      if (!owner) return fail(res, 403, "permission_denied", "Only the owner can change the design");
      if (!DESIGNS.includes(b.design)) return fail(res, 400, "invalid_argument", "Unknown design");
      await redis("SET", "card:design", b.design);
      return res.status(200).json({ ok: true });
    }

    const id = String(b.id || "");
    if (!/^[a-z0-9]{4,40}$/i.test(id)) return fail(res, 400, "invalid_argument", "Bad id");

    // A browser may only change its own note (proved by its secret token); the owner may change any.
    let allowed = false;
    if (id === b.uid && typeof b.token === "string" && b.token.length >= 20) {
      const h = sha(b.token);
      allowed = (await redis("HSETNX", "card:tokens", id, h)) === 1 || (await redis("HGET", "card:tokens", id)) === h;
    }
    if (!allowed && owner) allowed = true;
    if (!allowed) return fail(res, 403, "permission_denied", "Not your note");

    if (b.op === "delete") {
      await redis("HDEL", "card:notes", id);
      return res.status(200).json({ ok: true });
    }
    if (b.op !== "save") return fail(res, 400, "invalid_argument", "Unknown op");

    const items = b.items;
    if (!Array.isArray(items) || items.length > MAX_ITEMS) return fail(res, 400, "invalid_argument", "Bad note");
    if (!items.length) { await redis("HDEL", "card:notes", id); return res.status(200).json({ ok: true }); }

    let name = id === b.uid ? String(b.name || "").trim().slice(0, 60) : "";
    const old = await redis("HGET", "card:notes", id);
    if (!old && (await redis("HLEN", "card:notes")) >= MAX_NOTES) return fail(res, 507, "quota_exceeded", "This card is full");
    if (!name && old) { try { name = JSON.parse(old).name || ""; } catch {} }

    const val = JSON.stringify({ items, at: Date.now(), name });
    if (val.length > MAX_BYTES) return fail(res, 413, "invalid_argument", "Note too big");
    await redis("HSET", "card:notes", id, val);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return fail(res, 500, "unavailable", "Storage error");
  }
};
