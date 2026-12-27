"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.inflateZip = inflateZip;
exports.readZipEntry = readZipEntry;
exports.extractExtPackage = extractExtPackage;
exports.serve = serve;
exports.startServer = startServer;
exports.latestPkgDir = latestPkgDir;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const http = __importStar(require("http"));
const zlib_1 = require("zlib");
const crypto_1 = require("crypto");
function inflateZip(buf, dest) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && eocd < 0; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50)
            eocd = i;
    }
    if (eocd < 0)
        throw new Error("bad zip");
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let k = 0; k < count; k++) {
        if (buf.readUInt32LE(p) !== 0x02014b50)
            break;
        const method = buf.readUInt16LE(p + 10);
        const comp = buf.readUInt32LE(p + 20);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const localOff = buf.readUInt32LE(p + 42);
        const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
        if (name.indexOf("..") >= 0 || name.startsWith("/") || /^[a-zA-Z]:/.test(name)) {
            p += 46 + nameLen + extraLen + commentLen;
            continue;
        }
        const dataOff = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
        let out;
        if (method === 0)
            out = buf.slice(dataOff, dataOff + comp);
        else if (method === 8)
            out = (0, zlib_1.inflateRawSync)(buf.slice(dataOff, dataOff + comp));
        else {
            p += 46 + nameLen + extraLen + commentLen;
            continue;
        }
        if (!name.endsWith("/")) {
            const target = path.join(dest, name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, out);
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
}
function readZipEntry(buf, want) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && eocd < 0; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50)
            eocd = i;
    }
    if (eocd < 0)
        return null;
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let k = 0; k < count; k++) {
        if (buf.readUInt32LE(p) !== 0x02014b50)
            return null;
        const method = buf.readUInt16LE(p + 10);
        const comp = buf.readUInt32LE(p + 20);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const localOff = buf.readUInt32LE(p + 42);
        const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
        if (name === want || name.endsWith("/" + want)) {
            const dataOff = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
            const raw = buf.slice(dataOff, dataOff + comp);
            const out = method === 0 ? raw : (0, zlib_1.inflateRawSync)(raw);
            return out.toString("utf8");
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
    return null;
}
function extractExtPackage(file, tmpRoot) {
    try {
        const tmp = path.join(tmpRoot, "dgb-ext-" + Date.now());
        let data = fs.readFileSync(file);
        if (file.toLowerCase().endsWith(".crx")) {
            if (data.length < 16 || data.toString("latin1", 0, 4) !== "Cr24")
                return null;
            const ver = data.readUInt32LE(4);
            let zipStart = 16;
            if (ver === 2) {
                const plen = data.readUInt32LE(8), slen = data.readUInt32LE(12);
                zipStart = 16 + plen + slen;
            }
            else if (ver === 3) {
                const hlen = data.readUInt32LE(8);
                zipStart = 16 + hlen;
            }
            else
                return null;
            data = data.slice(zipStart);
        }
        fs.mkdirSync(tmp, { recursive: true });
        inflateZip(data, tmp);
        return tmp;
    }
    catch (e) {
        return null;
    }
}
function readJson(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    }
    catch (e) {
        return fallback;
    }
}
function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 1));
}
function storeDir(ctx) {
    return path.join(ctx.dir, "extstore");
}
function metaFile(ctx) {
    return path.join(storeDir(ctx), "extensions.json");
}
function commentsFile(ctx) {
    return path.join(storeDir(ctx), "comments.json");
}
function ratingsFile(ctx) {
    return path.join(storeDir(ctx), "ratings.json");
}
function pkgDir(ctx, id) {
    return path.join(storeDir(ctx), "packages", id);
}
function listExts(ctx) {
    return readJson(metaFile(ctx), []);
}
const sessions = new Map();
function usersFile(ctx) {
    return path.join(storeDir(ctx), "users.json");
}
function readUsers(ctx) {
    return readJson(usersFile(ctx), []);
}
function hashPass(pass, salt) {
    return (0, crypto_1.createHash)("sha256").update(pass + "::dgb::" + salt).digest("hex");
}
function authUser(ctx, token) {
    if (!token)
        return null;
    const s = sessions.get(String(token));
    if (!s)
        return null;
    const u = readUsers(ctx).find(x => x.name.toLowerCase() === s.name.toLowerCase());
    if (!u)
        return null;
    return { name: u.name, role: u.role };
}
function serve(ctx, method, url, body) {
    const u = new URL(url, "http://x");
    const p = u.pathname;
    const seg = p.split("/").filter(Boolean).map(s => { try {
        return decodeURIComponent(s);
    }
    catch (e) {
        return s;
    } });
    if (method === "GET" && p === "/api/extensions") {
        return { status: 200, json: listExts(ctx) };
    }
    if (method === "GET" && seg[0] === "api" && seg[1] === "extensions" && seg.length === 3) {
        const ext = listExts(ctx).find(e => e.id === seg[2]);
        if (!ext)
            return { status: 404, json: { err: "not found" } };
        const comments = readJson(commentsFile(ctx), []).filter(c => c.extId === ext.id);
        const ratings = readJson(ratingsFile(ctx), []).filter(r => r.extId === ext.id);
        const avg = ratings.length ? Math.round(ratings.reduce((a, r) => a + r.score, 0) / ratings.length * 10) / 10 : 0;
        return { status: 200, json: { ...ext, comments, avg, ratingCount: ratings.length } };
    }
    if (method === "GET" && seg[0] === "api" && seg[1] === "package" && seg.length === 4) {
        const f = path.join(pkgDir(ctx, seg[2]), seg[3] + ".zip");
        if (!fs.existsSync(f))
            return { status: 404, json: { err: "not found" } };
        return { status: 200, json: { ok: true }, zip: fs.readFileSync(f) };
    }
    if (method === "POST" && p === "/api/download-count") {
        const b = body || {};
        const exts = listExts(ctx);
        const old = exts.find(e => e.id === b.id);
        if (old) {
            old.downloads = (old.downloads || 0) + 1;
            writeJson(metaFile(ctx), exts);
        }
        return { status: 200, json: { ok: true } };
    }
    if (method === "POST" && p === "/api/register") {
        const b = body || {};
        const name = String(b.name || "").trim();
        const pass = String(b.pass || "");
        const role = b.role === "dev" ? "dev" : "user";
        if (name.length < 2 || name.length > 20)
            return { status: 400, json: { err: "用户名需 2-20 个字符" } };
        if (pass.length < 6)
            return { status: 400, json: { err: "密码至少 6 位" } };
        const users = readUsers(ctx);
        if (users.some(u => u.name.toLowerCase() === name.toLowerCase()))
            return { status: 409, json: { err: "用户名已被注册" } };
        const salt = (0, crypto_1.randomBytes)(8).toString("hex");
        const u = { name, pass: hashPass(pass, salt), salt, role, at: Date.now() };
        users.push(u);
        writeJson(usersFile(ctx), users);
        const token = (0, crypto_1.randomBytes)(16).toString("hex");
        sessions.set(token, { name, role });
        return { status: 200, json: { ok: true, token, name, role } };
    }
    if (method === "POST" && p === "/api/login") {
        const b = body || {};
        const name = String(b.name || "").trim();
        const pass = String(b.pass || "");
        const u = readUsers(ctx).find(x => x.name.toLowerCase() === name.toLowerCase());
        if (!u || u.pass !== hashPass(pass, u.salt))
            return { status: 401, json: { err: "用户名或密码错误" } };
        const token = (0, crypto_1.randomBytes)(16).toString("hex");
        sessions.set(token, { name: u.name, role: u.role });
        return { status: 200, json: { ok: true, token, name: u.name, role: u.role } };
    }
    if (method === "POST" && p === "/api/logout") {
        const b = body || {};
        if (b.token)
            sessions.delete(String(b.token));
        return { status: 200, json: { ok: true } };
    }
    if (method === "POST" && p === "/api/me") {
        const b = body || {};
        const u = authUser(ctx, b.token);
        if (!u)
            return { status: 401, json: { err: "not logged in" } };
        return { status: 200, json: { ok: true, name: u.name, role: u.role } };
    }
    if (method === "POST" && p === "/api/publish") {
        const user = authUser(ctx, String(u.searchParams.get("token") || ""));
        if (!user)
            return { status: 401, json: { err: "请先登录" } };
        if (user.role !== "dev")
            return { status: 403, json: { err: "仅个人开发者可发布扩展，请注册开发者账号" } };
        if (!Buffer.isBuffer(body) || !body.length)
            return { status: 400, json: { err: "empty file" } };
        const data = body;
        let zip = data;
        if (data.length >= 4 && data.toString("latin1", 0, 4) === "Cr24") {
            const ver = data.readUInt32LE(4);
            if (ver === 2)
                zip = data.slice(16 + data.readUInt32LE(8) + data.readUInt32LE(12));
            else if (ver === 3)
                zip = data.slice(16 + data.readUInt32LE(8));
            else
                return { status: 400, json: { err: "bad crx version" } };
        }
        const mfRaw = readZipEntry(zip, "manifest.json");
        if (!mfRaw)
            return { status: 400, json: { err: "manifest.json missing" } };
        let mf;
        try {
            mf = JSON.parse(mfRaw);
        }
        catch (e) {
            return { status: 400, json: { err: "manifest.json broken" } };
        }
        if (!mf.name || !mf.version)
            return { status: 400, json: { err: "manifest name/version required" } };
        const id = "ext-" + String(mf.name).replace(/[^a-z0-9\u4e00-\u9fa5]/gi, "-").toLowerCase();
        const ver = String(mf.version).replace(/[^0-9a-z.]/gi, "");
        const dest = path.join(pkgDir(ctx, id), ver);
        try {
            inflateZip(zip, dest);
        }
        catch (e) {
            return { status: 400, json: { err: "package extract failed" } };
        }
        try {
            fs.writeFileSync(path.join(pkgDir(ctx, id), ver + ".zip"), zip);
        }
        catch (e) { }
        const icon = fs.existsSync(path.join(dest, "icon.png")) || fs.existsSync(path.join(dest, "icons", "icon128.png"));
        const exts = listExts(ctx);
        const old = exts.findIndex(e => e.id === id);
        const rec = {
            id, name: String(mf.name), desc: String(u.searchParams.get("desc") || ""), author: user.name, version: ver,
            publishedAt: old >= 0 ? exts[old].publishedAt : new Date().toISOString(), downloads: old >= 0 ? exts[old].downloads : 0,
            size: data.length, hasIcon: icon, homepage: String(mf.homepage_url || "").slice(0, 500),
        };
        if (old >= 0)
            exts[old] = rec;
        else
            exts.push(rec);
        writeJson(metaFile(ctx), exts);
        return { status: 200, json: { ok: true, id, name: String(mf.name), version: ver } };
    }
    if (method === "POST" && p === "/api/rate") {
        const b = body || {};
        const u = authUser(ctx, b.token);
        if (!u)
            return { status: 401, json: { err: "请先登录后再评分" } };
        if (!b.id)
            return { status: 400, json: { err: "id required" } };
        const score = Math.max(1, Math.min(5, Math.round(Number(b.score) || 5)));
        const ratings = readJson(ratingsFile(ctx), []).filter(r => !(r.extId === b.id && r.user === u.name));
        ratings.push({ extId: b.id, user: u.name, score, at: Date.now() });
        writeJson(ratingsFile(ctx), ratings);
        return { status: 200, json: { ok: true, score } };
    }
    if (method === "POST" && p === "/api/comment") {
        const b = body || {};
        const u = authUser(ctx, b.token);
        if (!u)
            return { status: 401, json: { err: "请先登录后再评论" } };
        if (!b.id || !b.text)
            return { status: 400, json: { err: "id text required" } };
        const comments = readJson(commentsFile(ctx), []);
        comments.push({ extId: b.id, user: u.name, text: String(b.text).slice(0, 500), at: Date.now() });
        writeJson(commentsFile(ctx), comments);
        return { status: 200, json: { ok: true } };
    }
    if (method === "POST" && p === "/api/update") {
        const b = body || {};
        const u = authUser(ctx, b.token);
        if (!u)
            return { status: 401, json: { err: "请先登录" } };
        if (u.role !== "dev")
            return { status: 403, json: { err: "仅个人开发者可更新扩展" } };
        if (!b.id || !b.path)
            return { status: 400, json: { err: "id and path required" } };
        const exts = listExts(ctx);
        const old = exts.find(e => e.id === b.id);
        if (!old)
            return { status: 404, json: { err: "not found" } };
        const data = fs.readFileSync(b.path);
        let zip = data;
        if (/\.crx$/i.test(b.path)) {
            const ver = data.readUInt32LE(4);
            if (ver === 2)
                zip = data.slice(16 + data.readUInt32LE(8) + data.readUInt32LE(12));
            else if (ver === 3)
                zip = data.slice(16 + data.readUInt32LE(8));
        }
        const mfRaw = readZipEntry(zip, "manifest.json");
        if (!mfRaw)
            return { status: 400, json: { err: "manifest missing" } };
        let mf;
        try {
            mf = JSON.parse(mfRaw);
        }
        catch (e) {
            return { status: 400, json: { err: "manifest broken" } };
        }
        const ver = String(mf.version || "").replace(/[^0-9a-z.]/gi, "");
        if (!ver)
            return { status: 400, json: { err: "version required" } };
        const dest = path.join(pkgDir(ctx, b.id), ver);
        const tmp = extractExtPackage(b.path, path.join(storeDir(ctx), "tmp"));
        if (!tmp)
            return { status: 400, json: { err: "extract failed" } };
        fs.rmSync(dest, { recursive: true, force: true });
        fs.mkdirSync(dest, { recursive: true });
        fs.cpSync(tmp, dest, { recursive: true });
        try {
            fs.rmSync(tmp, { recursive: true, force: true });
        }
        catch (e) { }
        old.version = ver;
        writeJson(metaFile(ctx), exts);
        return { status: 200, json: { ok: true, id: b.id, version: ver } };
    }
    return { status: 404, json: { err: "no route " + method + " " + p } };
}
function startServer(ctx, port) {
    const srv = http.createServer((req, res) => {
        const chunks = [];
        req.on("data", (c) => { chunks.push(c); });
        req.on("end", () => {
            let parsed = null;
            const ct = String(req.headers["content-type"] || "").toLowerCase();
            const buf = Buffer.concat(chunks);
            if (ct.indexOf("octet-stream") >= 0 || ct.indexOf("application/zip") >= 0 || ct.indexOf("x-zip") >= 0)
                parsed = buf;
            else if (buf.length) {
                try {
                    parsed = JSON.parse(buf.toString());
                }
                catch (e) { }
            }
            const r = serve(ctx, req.method || "GET", req.url || "/", parsed);
            if (r.zip) {
                res.writeHead(200, { "Content-Type": "application/zip", "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "*" });
                res.end(r.zip);
                return;
            }
            res.writeHead(r.status, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*" });
            res.end(JSON.stringify(r.json));
        });
    });
    srv.on("error", () => { });
    srv.listen(port, "127.0.0.1");
    return srv;
}
function latestPkgDir(ctx, id) {
    const dir = pkgDir(ctx, id);
    if (!fs.existsSync(dir))
        return null;
    let best = null;
    let bestV = "";
    for (const v of fs.readdirSync(dir)) {
        if (v > bestV) {
            bestV = v;
            best = v;
        }
    }
    return best ? path.join(dir, best) : null;
}
