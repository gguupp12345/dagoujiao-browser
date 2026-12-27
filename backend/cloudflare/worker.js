/**
 * 大狗叫扩展商店 - Cloudflare Worker 版
 * 存储：KV（扩展列表/评论/评分/用户/扩展包 zip，无需绑卡）
 * 部署：网页控制台粘贴本文件 + 绑定 KV 命名空间 STORE_KV
 */
const META = "ext:meta";
const COMMENTS = "ext:comments";
const RATINGS = "ext:ratings";
const USERS = "ext:users";
const PKG = "pkg:";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "content-type,x-token",
  "Access-Control-Expose-Headers": "*",
};
const rd16 = (b, o) => (b[o] | b[o + 1] << 8);
const rd32 = (b, o) => ((b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0);
const utf8 = (b, o, l) => new TextDecoder().decode(b.subarray(o, o + l));

async function inflateRaw(data) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function parseZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && eocd < 0; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) eocd = i;
  }
  if (eocd < 0) throw new Error("bad zip");
  const count = rd16(buf, eocd + 10);
  let p = rd32(buf, eocd + 16);
  const entries = [];
  for (let k = 0; k < count; k++) {
    if (rd32(buf, p) !== 0x02014b50) break;
    const method = rd16(buf, p + 10);
    const comp = rd32(buf, p + 20);
    const nameLen = rd16(buf, p + 28);
    const extraLen = rd16(buf, p + 30);
    const cmtLen = rd16(buf, p + 32);
    const localOff = rd32(buf, p + 42);
    const name = utf8(buf, p + 46, nameLen);
    p += 46 + nameLen + extraLen + cmtLen;
    entries.push({ name, method, comp, localOff });
  }
  let mf = null;
  let hasIcon = false;
  for (const e of entries) {
    if (e.name.indexOf("..") >= 0 || e.name.startsWith("/") || /^[a-zA-Z]:/.test(e.name)) continue;
    const lh = e.localOff;
    const dataOff = lh + 30 + rd16(buf, lh + 26) + rd16(buf, lh + 28);
    let data = null;
    if (e.method === 0) data = buf.subarray(dataOff, dataOff + e.comp);
    else if (e.method === 8) data = await inflateRaw(buf.subarray(dataOff, dataOff + e.comp));
    else continue;
    if (!data) continue;
    const clean = e.name.replace(/\/+$/, "");
    if (clean === "manifest.json") { try { mf = JSON.parse(utf8(data, 0, data.length)); } catch (e) { } }
    if (clean === "icon.png" || clean === "icons/icon128.png" || clean === "icons/48.png" || clean === "icon48.png" || clean === "icon128.png") hasIcon = true;
  }
  return { mf, hasIcon };
}

const getJson = async (kv, key, fb) => { const v = await kv.get(key); return v ? JSON.parse(v) : fb; };
const setJson = (kv, key, val) => kv.put(key, JSON.stringify(val));
const hashPass = async (pass, salt) => {
  const buf = new TextEncoder().encode(salt + "::dgb::" + pass);
  const d = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(d)).map(x => x.toString(16).padStart(2, "0")).join("");
};
const token = () => {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a).map(x => x.toString(16).padStart(2, "0")).join("");
};
async function auth(env, t) {
  if (!t) return null;
  const s = await env.STORE_KV.get("ext:ses:" + t);
  if (!s) return null;
  const u = JSON.parse(s);
  const users = await getJson(env.STORE_KV, USERS, []);
  const real = users.find(x => x.name.toLowerCase() === u.name.toLowerCase());
  return real ? { name: real.name, role: real.role } : null;
}
const json = (status, body) => ({ status, body });
function bufToB64(buf) {
  let s = "";
  const step = 0x8000;
  for (let i = 0; i < buf.length; i += step) s += String.fromCharCode.apply(null, buf.subarray(i, i + step));
  return btoa(s);
}
function b64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function handle(req, env) {
  const url = new URL(req.url);
  const p = url.pathname;
  const seg = p.split("/").filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch (e) { return s; } });
  const token = url.searchParams.get("token") || req.headers.get("x-token") || "";

  if (req.method === "GET" && p === "/api/extensions") {
    return json(200, await getJson(env.STORE_KV, META, []));
  }
  if (req.method === "GET" && seg[0] === "api" && seg[1] === "extensions" && seg.length === 3) {
    const exts = await getJson(env.STORE_KV, META, []);
    const ext = exts.find(e => e.id === seg[2]);
    if (!ext) return json(404, { err: "not found" });
    const comments = (await getJson(env.STORE_KV, COMMENTS, [])).filter(c => c.extId === ext.id);
    const ratings = (await getJson(env.STORE_KV, RATINGS, [])).filter(r => r.extId === ext.id);
    const avg = ratings.length ? Math.round(ratings.reduce((a, x) => a + x.score, 0) / ratings.length * 10) / 10 : 0;
    return json(200, { ...ext, comments, avg, ratingCount: ratings.length });
  }
  if (req.method === "GET" && seg[0] === "api" && seg[1] === "package" && seg.length === 4) {
    const b64 = await env.STORE_KV.get(PKG + seg[2] + ":" + seg[3]);
    if (!b64) return json(404, { err: "not found" });
    return { status: 200, body: b64ToBuf(b64), zip: true };
  }
  if (req.method === "POST" && p === "/api/register") {
    const b = await req.json().catch(() => ({}));
    const name = String(b.name || "").trim();
    const pass = String(b.pass || "");
    const role = b.role === "dev" ? "dev" : "user";
    if (name.length < 2 || name.length > 20) return json(400, { err: "用户名需 2-20 个字符" });
    if (pass.length < 6) return json(400, { err: "密码至少 6 位" });
    const users = await getJson(env.STORE_KV, USERS, []);
    if (users.some(u => u.name.toLowerCase() === name.toLowerCase())) return json(409, { err: "用户名已被注册" });
    const salt = token();
    const t = token();
    const u = { name, pass: await hashPass(pass, salt), salt, role, at: Date.now() };
    users.push(u);
    await setJson(env.STORE_KV, USERS, users);
    await env.STORE_KV.put("ext:ses:" + t, JSON.stringify({ name, role }), { expirationTtl: 604800 });
    return json(200, { ok: true, token: t, name, role });
  }
  if (req.method === "POST" && p === "/api/login") {
    const b = await req.json().catch(() => ({}));
    const name = String(b.name || "").trim();
    const pass = String(b.pass || "");
    const users = await getJson(env.STORE_KV, USERS, []);
    const u = users.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!u || u.pass !== await hashPass(pass, u.salt)) return json(401, { err: "用户名或密码错误" });
    const t = token();
    await env.STORE_KV.put("ext:ses:" + t, JSON.stringify({ name: u.name, role: u.role }), { expirationTtl: 604800 });
    return json(200, { ok: true, token: t, name: u.name, role: u.role });
  }
  if (req.method === "POST" && p === "/api/logout") {
    const b = await req.json().catch(() => ({}));
    if (b.token) await env.STORE_KV.delete("ext:ses:" + b.token);
    return json(200, { ok: true });
  }
  if (req.method === "POST" && p === "/api/me") {
    const b = await req.json().catch(() => ({}));
    const u = await auth(env, b.token);
    if (!u) return json(401, { err: "not logged in" });
    return json(200, { ok: true, name: u.name, role: u.role });
  }
  if (req.method === "POST" && p === "/api/publish") {
    const u = await auth(env, token);
    if (!u) return json(401, { err: "请先登录" });
    if (u.role !== "dev") return json(403, { err: "仅个人开发者可发布扩展，请注册开发者账号" });
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length) return json(400, { err: "empty file" });
    let data = buf;
    if (buf.length >= 4 && String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) === "Cr24") {
      const ver = rd32(buf, 4);
      if (ver === 2) data = buf.slice(16 + rd32(buf, 8) + rd32(buf, 12));
      else if (ver === 3) data = buf.slice(16 + rd32(buf, 8));
      else return json(400, { err: "bad crx version" });
    }
    const z = await parseZip(data);
    if (!z.mf) return json(400, { err: "manifest.json missing or broken" });
    const mf = z.mf;
    if (!mf.name || !mf.version) return json(400, { err: "manifest name/version required" });
    const id = "ext-" + String(mf.name).replace(/[^a-z0-9\u4e00-\u9fa5]/gi, "-").toLowerCase();
    const ver = String(mf.version).replace(/[^0-9a-z.]/gi, "");
    const exts = await getJson(env.STORE_KV, META, []);
    const old = exts.findIndex(e => e.id === id);
    const rec = {
      id, name: String(mf.name), desc: url.searchParams.get("desc") || "", author: u.name, version: ver,
      publishedAt: old >= 0 ? exts[old].publishedAt : new Date().toISOString(),
      downloads: old >= 0 ? exts[old].downloads : 0, size: data.length, hasIcon: z.hasIcon, homepage: String((z.mf && z.mf.homepage_url) || "").slice(0, 500),
    };
    if (old >= 0) exts[old] = rec; else exts.push(rec);
    await setJson(env.STORE_KV, META, exts);
    await env.STORE_KV.put(PKG + id + ":" + ver, bufToB64(data));
    return json(200, { ok: true, id, name: String(mf.name), version: ver });
  }
  if (req.method === "POST" && p === "/api/rate") {
    const b = await req.json().catch(() => ({}));
    const u = await auth(env, b.token);
    if (!u) return json(401, { err: "请先登录后再评分" });
    if (!b.id) return json(400, { err: "id required" });
    const score = Math.max(1, Math.min(5, Math.round(Number(b.score) || 5)));
    const ratings = (await getJson(env.STORE_KV, RATINGS, [])).filter(r => !(r.extId === b.id && r.user === u.name));
    ratings.push({ extId: b.id, user: u.name, score, at: Date.now() });
    await setJson(env.STORE_KV, RATINGS, ratings);
    return json(200, { ok: true, score });
  }
  if (req.method === "POST" && p === "/api/comment") {
    const b = await req.json().catch(() => ({}));
    const u = await auth(env, b.token);
    if (!u) return json(401, { err: "请先登录后再评论" });
    if (!b.id || !b.text) return json(400, { err: "id text required" });
    const comments = await getJson(env.STORE_KV, COMMENTS, []);
    comments.push({ extId: b.id, user: u.name, text: String(b.text).slice(0, 500), at: Date.now() });
    await setJson(env.STORE_KV, COMMENTS, comments);
    return json(200, { ok: true });
  }
  if (req.method === "POST" && p === "/api/download-count") {
    const b = await req.json().catch(() => ({}));
    const exts = await getJson(env.STORE_KV, META, []);
    const old = exts.find(e => e.id === b.id);
    if (old) { old.downloads = (old.downloads || 0) + 1; await setJson(env.STORE_KV, META, exts); }
    return json(200, { ok: true });
  }
  return json(404, { err: "no route " + req.method + " " + p });
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try {
      const r = await handle(req, env);
      if (r.zip) {
        const head = new Headers(CORS);
        head.set("Content-Type", "application/zip");
        head.set("Content-Disposition", "attachment; filename=ext.zip");
        return new Response(r.body, { status: 200, headers: head });
      }
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
    } catch (e) {
      return new Response(JSON.stringify({ err: String((e && e.message) || e) }), { status: 500, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
    }
  },
};
