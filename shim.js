// Replaces Claude's artifact storage with this site's /api/card (Upstash Redis on Vercel).
(() => {
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
  let uid = ls("card.uid"); if (!uid) { uid = "u" + hex(10); ls("card.uid", uid); }
  let token = ls("card.token"); if (!token) { token = hex(24); ls("card.token", token); }
  const qs = new URLSearchParams(location.search);
  if (qs.has("key")) {
    ls("card.key", qs.get("key")); qs.delete("key");
    history.replaceState(null, "", location.pathname + (qs.toString() ? "?" + qs : "") + location.hash);
  }
  const key = ls("card.key") || "";
  const myName = () => (ls("card.name") || "").trim();
  const names = {};

  let last = null, lastAt = 0, inflight = null;
  async function fetchAll(maxAge = 0) {
    if (last && Date.now() - lastAt <= maxAge) return last;
    if (inflight) return inflight;
    inflight = fetch("/api/card", { headers: { "x-owner-key": key }, cache: "no-store" })
      .then(async r => { const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error || r.status), { code: j.code }); return j; })
      .then(j => { last = j; lastAt = Date.now(); for (const [id, d] of Object.entries(j.notes || {})) if (d && d.name) names[id] = d.name; return j; })
      .finally(() => { inflight = null; });
    return inflight;
  }
  async function post(body) {
    let r;
    try {
      r = await fetch("/api/card", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, uid, token, key, name: myName() }) });
    } catch (e) { throw Object.assign(new Error("network"), { code: "unavailable" }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || "HTTP " + r.status), { code: j.code || "unavailable" });
    lastAt = 0;
    return j;
  }

  function noteDoc(id) {
    return {
      async get() { const j = await fetchAll(); const d = (j.notes || {})[id]; return { exists: !!d, data: () => d ? { items: d.items, at: d.at } : undefined }; },
      async set(v) { await post({ op: "save", id, items: Array.isArray(v && v.items) ? v.items : [] }); },
      async delete() { await post({ op: "delete", id }); }
    };
  }
  const configDoc = {
    async get() { const j = await fetchAll(3000); return { exists: true, data: () => ({ design: j.design || "birthday" }) }; },
    async set(v) { await post({ op: "design", design: v && v.design }); }
  };
  const db = {
    doc(path) { return path === "card/config" ? configDoc : noteDoc(String(path).split("/")[1]); },
    collection() {
      return {
        onSnapshot(cb) {
          let prev = new Map(), first = true, stop = false;
          async function tick() {
            if (stop) return;
            if (!first && document.hidden) { setTimeout(tick, 4000); return; }
            try {
              const j = await fetchAll(), cur = new Map(), changes = [];
              for (const [id, d] of Object.entries(j.notes || {})) {
                cur.set(id, d.at);
                if (prev.get(id) !== d.at) changes.push({ type: prev.has(id) ? "modified" : "added", doc: { id, data: () => ({ items: d.items, at: d.at }) } });
              }
              for (const id of prev.keys()) if (!cur.has(id)) changes.push({ type: "removed", doc: { id, data: () => null } });
              prev = cur;
              if (changes.length || first) cb({ docChanges: () => changes, metadata: { fromCache: false } });
              first = false;
            } catch (e) { console.warn("card sync", e); }
            setTimeout(tick, first ? 2500 : 4000);
          }
          tick();
          return () => { stop = true; };
        }
      };
    }
  };
  const isOwner = async () => { try { return !!(await fetchAll(3000)).owner; } catch { return false; } };
  const user = {
    async id() { return uid; },
    async can() { return true; },
    isOwner, canEdit: isOwner,
    async profiles(ids) { try { await fetchAll(3000); } catch {} const o = {}; for (const i of ids) o[i] = { name: i === uid ? (myName() || names[i] || "") : (names[i] || "") }; return o; }
  };
  window.__cardName = u => (u ? names[u] || "" : myName());
  window.claude = { use: async n => (n === "db" ? db : n === "user" ? user : null) };

  // Ask for a name the first time someone signs.
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("#b-sign");
    if (!b || myName()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const box = document.getElementById("namebox"), inp = document.getElementById("namebox-i");
    box.hidden = false; inp.value = ""; setTimeout(() => inp.focus(), 50);
    const form = box.querySelector("form");
    form.onsubmit = ev => { ev.preventDefault(); const v = inp.value.trim(); if (!v) return; ls("card.name", v.slice(0, 60)); names[uid] = v; box.hidden = true; b.click(); };
    document.getElementById("namebox-x").onclick = () => { box.hidden = true; };
  }, true);
})();
