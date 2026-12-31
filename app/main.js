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
const electron_1 = require("electron");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const vm = __importStar(require("vm"));
const child_process_1 = require("child_process");
const net_1 = require("net");
const url_1 = require("url");
const extloader_1 = require("./extloader");
const TOOLBAR_H = 90;
const PROTO = "app";
let win = null;
let tabs = [];
let uid = 0;
let activeId = 0;
let panelOpen = false;
let trackerBlock = true;
let malwareBlock = true;
let adBlock = true;
let dlScan = true;
let accel = true;
let watch = true;
const popHistory = {};
function popFlood(tabId) {
    if (!watch)
        return false;
    const now = Date.now();
    popHistory[tabId] = (popHistory[tabId] || []).filter(t => now - t < 5000);
    if (popHistory[tabId].length >= 3)
        return true;
    popHistory[tabId].push(now);
    return false;
}
let httpsOnly = false;
let downloadDir = electron_1.app.getPath("downloads");
let navCount = 0;
let searchCount = 0;
let httpsCount = 0;
let incCount = 0;
let blockedList = [];
let TRACKERS = [];
let MALICIOUS = [];
let kernelApi = null;
let kernelReady = false;
function loadTrackers() {
    try {
        const code = fs.readFileSync(path.join(__dirname, "renderer", "kernel.js"), "utf8");
        const sandbox = { console, URL, encodeURIComponent, decodeURIComponent, JSON };
        vm.createContext(sandbox);
        vm.runInContext(code, sandbox);
        const k = sandbox.DGBrowser;
        kernelApi = sandbox.DGBrowser;
        TRACKERS = k.trackers();
        MALICIOUS = k.malicious();
        kernelReady = true;
    }
    catch (e) { }
}
function kernelCheck(url) {
    try {
        const k = kernelApi;
        return k ? k.checkUrl(url) : null;
    }
    catch (e) {
        return null;
    }
}
const SAFE_HOSTS = ["bing.com", "google.com", "google.com.hk", "google.co.jp", "microsoft.com", "apple.com", "amazon.com", "amazonaws.com", "github.com", "wikipedia.org", "youtube.com", "youtu.be", "facebook.com", "instagram.com", "twitter.com", "x.com", "linkedin.com", "cloudflare.com", "w3.org", "mozilla.org", "mozilla.com", "firefox.com", "opera.com", "brave.com", "qq.com", "weixin.qq.com", "taobao.com", "tmall.com", "jd.com", "baidu.com", "sina.com.cn", "zhihu.com", "bilibili.com", "douyin.com", "bytedance.com", "netflix.com", "spotify.com", "adobe.com", "oracle.com", "ibm.com", "intel.com", "nvidia.com", "amd.com", "cnn.com", "bbc.com", "nytimes.com", "163.com", "sohu.com", "fenxiang.pro", "godotengine.org", "unity.com", "epicgames.com", "valvesoftware.com", "steampowered.com", "steamcommunity.com", "discord.com", "twitch.tv", "telegram.org", "whatsapp.com", "microsoftedge.microsoft.com", "microsoftedgeinsider.com", "chrome.google.com", "chromewebstore.google.com", "firefox.com.cn", "addons.mozilla.org"];
function isSafeHost(host) {
    const h = String(host || "").toLowerCase();
    return SAFE_HOSTS.some(t => h === t || h.endsWith("." + t));
}
function blockHost(host) {
    const h = host.toLowerCase();
    if (isSafeHost(h))
        return "";
    if (MALICIOUS.some(t => h === t || h.endsWith("." + t)))
        return "malicious";
    if (TRACKERS.some(t => h === t || h.endsWith("." + t)))
        return "tracker";
    return "";
}
function sendStats() {
    if (!win)
        return;
    win.webContents.send("stats:update", {
        nav: navCount, search: searchCount, https: httpsCount,
        inc: incCount, blocked: blockedList.slice(),
        trackerBlock, httpsOnly, malwareBlock, adBlock, dlScan, accel, watch,
    });
}
function sendTabs() {
    if (!win)
        return;
    win.webContents.send("tabs:update", tabs.map(t => {
        let canBack = false, canFwd = false;
        try {
            const nh = t.view.webContents.navigationHistory;
            canBack = nh.canGoBack();
            canFwd = nh.canGoForward();
        }
        catch (e) { }
        return {
            id: t.id, title: t.title, url: t.url, loading: t.loading,
            incognito: t.incognito, active: t.id === activeId,
            canBack, canFwd,
        };
    }));
}
let dlView = null;
let dlViewReady = false;
let dlCount = 0;
function setupDlView() {
    if (!win)
        return;
    try {
        dlView = new electron_1.WebContentsView({
            webPreferences: {
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
                transparent: true,
                preload: path.join(__dirname, "renderer", "preload.js"),
            },
        });
        dlView.setBackgroundColor("#00000000");
        win.contentView.addChildView(dlView);
        dlView.webContents.on("did-finish-load", () => { console.log("[DLV] loaded"); dlViewReady = true; layoutDlView(); });
        dlView.webContents.on("did-fail-load", (_e, code, desc, url) => console.log("[DLV] fail", code, desc, url));
        dlView.webContents.on("console-message", (_e, _lvl, msg) => { if (/dl|script|error/i.test(msg))
            console.log("[DLV] console:", String(msg).slice(0, 120)); });
        dlView.webContents.loadURL(PROTO + "://browser/dlcard.html");
        layoutDlView();
    }
    catch (e) {
        console.log("[DLV] setup err", e.message);
    }
}
function layoutDlView() {
    if (!win || !dlView)
        return;
    const [w, h] = win.getContentSize();
    const cw = 330, top = 104;
    const n = dlCount > 0 ? dlCount : 0;
    const bx = { x: w - cw - 14, y: top, width: cw, height: n > 0 ? Math.min(n * 96 + 10, h - top - 20) : 0 };
    dlView.setBounds(bx);
    console.log("[DLV] bounds", JSON.stringify(bx), "count", dlCount, "ready", dlViewReady);
}
function sendDl(ev, item) {
    if (!win)
        return;
    win.webContents.send("dl:event", { ev, item });
    if (dlView && dlViewReady) {
        console.log("[DLV] send", ev, item.status || "", "count was", dlCount);
        try {
            dlView.webContents.send("dl:event", { ev, item });
        }
        catch (e) { }
        if (ev === "add") {
            dlCount++;
            setTimeout(() => layoutDlView(), 60);
        }
        else if (ev === "update" && (item.status === "fail" || item.status === "done"))
            setTimeout(() => layoutDlView(), 60);
    }
}
function activeTab() {
    return tabs.find(t => t.id === activeId) || null;
}
const policySessions = new Set();
function applyPolicy(ses) {
    if (policySessions.has(ses))
        return;
    policySessions.add(ses);
    ses.on("will-download", (_e, item) => {
        console.log("[DL] will-download:", item.getURL());
        const url = item.getURL();
        const dir = downloadDir || electron_1.app.getPath("downloads");
        try {
            if (!fs.existsSync(dir))
                fs.mkdirSync(dir, { recursive: true });
        }
        catch (e) { }
        let name = sanitize(item.getFilename() || nameFromUrl(url));
        if (!name || name === "download")
            name = "下载-" + new Date().toISOString().replace(/[:T]/g, "").slice(0, 14) + "." + (item.getFilename() && item.getFilename().includes(".") ? item.getFilename().split(".").pop() : "bin");
        const fpath = path.join(dir, name);
        try {
            item.setSavePath(fpath);
        }
        catch (e) { }
        sendDl("add", { url, name, status: "downloading", size: 0, total: item.getTotalBytes(), ts: Date.now() });
        item.on("updated", (_ev, state) => {
            if (state === "interrupted") {
                sendDl("update", { url, name, status: "fail", size: item.getReceivedBytes(), total: item.getTotalBytes() });
                return;
            }
            sendDl("update", { url, name, status: "downloading", size: item.getReceivedBytes(), total: item.getTotalBytes() });
        });
        item.on("done", (_ev, state) => {
            if (state !== "completed") {
                sendDl("update", { url, name, status: "fail", size: 0, total: item.getTotalBytes() });
                return;
            }
            scanDownload(fpath).then(sc => sendDl("update", { url, name, status: "done", size: item.getReceivedBytes(), total: item.getTotalBytes(), path: fpath, safety: sc.safety, note: sc.note }));
        });
    });
    ses.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (details, cb) => {
        let url = details.url;
        try {
            const u = new URL(url);
            if (httpsOnly && u.protocol === "http:") {
                u.protocol = "https:";
                url = u.toString();
            }
            if (!isSafeHost(u.hostname)) {
                const bReason = blockHost(u.hostname);
                if (bReason === "malicious") {
                    blockedList.unshift({ host: u.hostname, ts: Date.now(), reason: bReason });
                    if (blockedList.length > 100)
                        blockedList.length = 100;
                    sendStats();
                    const v = tabs.find(t => t.view.webContents.id === details.webContentsId);
                    if (v) {
                        const host = u.hostname;
                        const reason = bReason;
                        setTimeout(() => {
                            v.view.webContents.loadURL(PROTO + "://browser/blocked.html?host=" + encodeURIComponent(host) + "&reason=" + reason).catch(() => { });
                        }, 0);
                    }
                    cb({ cancel: true });
                    return;
                }
                if (bReason === "tracker" && trackerBlock && adBlock && details.resourceType !== "mainFrame" && details.resourceType !== "subFrame") {
                    cb({ cancel: true });
                    return;
                }
            }
        }
        catch (e) { }
        if (url !== details.url)
            cb({ redirectURL: url });
        else
            cb({});
    });
}
function rendererPath(name) {
    return path.join(__dirname, "renderer", name);
}
function ntpUrl(incognito) {
    return PROTO + "://browser/ntp.html" + (incognito ? "?inc=1" : "");
}
function layoutViews() {
    if (!win)
        return;
    const [w, h] = win.getContentSize();
    tabs.forEach(t => t.view.setBounds({ x: 0, y: TOOLBAR_H, width: w, height: Math.max(0, h - TOOLBAR_H) }));
    layoutDlView();
}
function createTab(incognito, url) {
    const id = ++uid;
    const ses = incognito ? electron_1.session.fromPartition("dgb-inc-" + id) : electron_1.session.defaultSession;
    applyPolicy(ses);
    bindProto(ses);
    const view = new electron_1.WebContentsView({
        webPreferences: {
            session: ses,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            preload: path.join(__dirname, "renderer", "preload.js"),
        },
    });
    const tab = { id, view, incognito, url: "", title: "新标签页", loading: false, zoom: 1 };
    tabs.push(tab);
    win.contentView.addChildView(view);
    if (dlView && !dlView.webContents.isDestroyed()) {
        try {
            win.contentView.addChildView(dlView);
        }
        catch (e) { }
    }
    setupContextMenu(view.webContents);
    view.webContents.setWindowOpenHandler(({ url }) => {
        if (process.env.DGB_SELFTEST11)
            console.log("SELFTEST11 open url:", JSON.stringify(url));
        if (popFlood(tab.id))
            return { action: "deny" };
        if (/^(https?|file):/i.test(url)) {
            createTab(false, url);
            return { action: "deny" };
        }
        return { action: "deny" };
    });
    view.webContents.on("did-navigate", (_e, u) => {
        tab.url = u;
        trDone[id] = false;
        delete trPrompted[id];
        if (win && !win.isDestroyed())
            win.webContents.send("tr:progress", { state: "hide" });
        navCount++;
        if (/^https:/i.test(u))
            httpsCount++;
        sendStats();
        sendTabs();
        injectContentScripts(id, u);
        if (!tab.incognito)
            win.webContents.send("nav:event", { url: u, title: tab.title || hostOf(u), ev: "navigate" });
    });
    view.webContents.on("did-finish-load", () => {
        const u = view.webContents.getURL();
        injectContentScripts(id, u);
        preloadLinks(view.webContents, u);
        if (!trDone[id])
            trPromptLater(tab, 0);
        trSendState();
    });
    view.webContents.on("did-navigate-in-page", (_e, u) => {
        tab.url = u;
        trDone[id] = false;
        delete trPrompted[id];
        if (win && !win.isDestroyed())
            win.webContents.send("tr:progress", { state: "hide" });
        trSendState();
        sendTabs();
        if (!tab.incognito)
            win.webContents.send("nav:event", { url: u, title: tab.title || hostOf(u), ev: "navigate" });
    });
    view.webContents.on("page-title-updated", (_e, t) => {
        tab.title = t;
        sendTabs();
        if (!tab.incognito)
            win.webContents.send("nav:event", { url: tab.url, title: t, ev: "title" });
    });
    view.webContents.on("did-start-loading", () => { tab.loading = true; sendTabs(); });
    view.webContents.on("did-stop-loading", () => {
        tab.loading = false;
        sendTabs();
        if (!trDone[id])
            trPromptLater(tab, 2);
    });
    if (incognito)
        incCount++;
    const target = url || ntpUrl(incognito);
    tab.url = target;
    view.webContents.loadURL(target);
    activateTab(id);
    sendStats();
    return tab;
}
function closeTab(id) {
    const i = tabs.findIndex(t => t.id === id);
    if (i < 0)
        return;
    const t = tabs[i];
    win.contentView.removeChildView(t.view);
    t.view.webContents.close();
    tabs.splice(i, 1);
    if (!tabs.length) {
        createTab(false);
        return;
    }
    if (activeId === id)
        activateTab(tabs[Math.min(i, tabs.length - 1)].id);
    else {
        sendTabs();
        layoutViews();
    }
}
function activateTab(id) {
    activeId = id;
    const t = tabs.find(x => x.id === id);
    if (!t)
        return;
    tabs.forEach(x => x.view.setVisible(x.id === id));
    win.contentView.removeChildView(t.view);
    win.contentView.addChildView(t.view);
    if (!panelOpen)
        layoutViews();
    sendTabs();
    sendStats();
    if (!trDone[id] && !t.loading)
        trPromptLater(t, 3);
}
function hostOf(u) {
    try {
        return new URL(u).hostname;
    }
    catch (e) {
        return u;
    }
}
function sanitize(name) {
    return name.replace(/[\\/:*?"<>|\r\n]/g, "_").slice(0, 120) || "download";
}
function nameFromUrl(url) {
    try {
        const u = new URL(url);
        const n = u.pathname.split("/").filter(Boolean).pop();
        return n ? decodeURIComponent(n) : u.hostname;
    }
    catch (e) {
        return "download";
    }
}
function findMpCmd() {
    const cands = [];
    try {
        const base = "C:\\ProgramData\\Microsoft\\Windows Defender\\Platform";
        fs.readdirSync(base).sort().reverse().forEach(v => {
            const p = path.join(base, v, "MpCmdRun.exe");
            if (fs.existsSync(p))
                cands.push(p);
        });
    }
    catch (e) { }
    cands.push("C:\\Program Files\\Windows Defender\\MpCmdRun.exe");
    cands.push("C:\\Program Files (x86)\\Windows Defender\\MpCmdRun.exe");
    return cands.find(p => fs.existsSync(p)) || "";
}
const MINER_DOMAINS = ["coinhive.com", "authedmine.com", "crypto-loot.com", "webminepool.com", "minecrunch.co", "coin-have.com", "realtime.cryptominer.io", "minealt.ru", "azure.cloud-mining.top", "mega.azurlane.online"];
const DANGER_SCRIPT_PAT = [
    /powershell\s+-(enc|encodedcommand|e)\b/i,
    /iex\s*\(/i,
    /downloadstring/i,
    /wscript\.shell/i,
    /activexobject/i,
    /rundll32/i,
    /mshta/i,
    /certutil\s+-decode/i,
    /vssadmin/i,
    /cmd\.exe\s+\/c/i,
    /reg\s+add/i,
    /\[byte\[\]\]|frombase64string/i,
    /-whidden|-windowstyle\s+hidden/i,
    /get-childitem.*-recurse.*delete/i,
    /taskkill.*\/f/i,
];
const SUSP_SCRIPT_PAT = [
    /eval\s*\(/i,
    /document\.write\(/i,
    /base64/i,
    /atob\s*\(/i,
    /shell\.run/i,
    /createshortcut/i,
    /downloadfile/i,
    /xmlhttprequest|fetch\s*\(/i,
];
function staticScanFile(filePath) {
    try {
        const stat = fs.statSync(filePath);
        if (!stat || stat.size > 64 * 1024 * 1024)
            return { risk: "clean", note: "" };
        const data = fs.readFileSync(filePath);
        const head = data.toString("latin1", 0, Math.min(8, data.length));
        if (head.startsWith("PK")) {
            const tmp = path.join(electron_1.app.getPath("temp"), "dgb-scan-" + Date.now());
            try {
                fs.mkdirSync(tmp, { recursive: true });
                (0, extloader_1.inflateZip)(data, tmp);
                const files = [];
                const walk = (d) => {
                    for (const f of fs.readdirSync(d)) {
                        const p = path.join(d, f);
                        if (fs.statSync(p).isDirectory())
                            walk(p);
                        else
                            files.push(p);
                    }
                };
                walk(tmp);
                let hits = [];
                for (const f of files) {
                    const ext = path.extname(f).toLowerCase();
                    if (fs.statSync(f).size > 2 * 1024 * 1024)
                        continue;
                    const buf = fs.readFileSync(f);
                    const txt = buf.toString("utf8");
                    if ([".exe", ".dll", ".scr", ".sys", ".ocx"].includes(ext)) {
                        if (/UPX!|MPRESS|\.aspack|AsProtect|Themida|VMProtect/i.test(txt))
                            hits.push("加壳程序:" + path.basename(f));
                        continue;
                    }
                    if ([".js", ".vbs", ".bat", ".cmd", ".ps1", ".hta", ".wsf", ".jar", ".msi"].includes(ext) || (!path.extname(f) && /^[A-Za-z0-9+/=]{200,}$/.test(txt.trim()))) {
                        for (const re of DANGER_SCRIPT_PAT)
                            if (re.test(txt)) {
                                hits.push(path.basename(f));
                                break;
                            }
                    }
                }
                try {
                    fs.rmSync(tmp, { recursive: true, force: true });
                }
                catch (e) { }
                if (hits.length)
                    return { risk: "danger", note: "压缩包内发现危险脚本/加壳程序：" + hits.slice(0, 3).join("、") };
                return { risk: "clean", note: "" };
            }
            catch (e) {
                try {
                    fs.rmSync(tmp, { recursive: true, force: true });
                }
                catch (e2) { }
            }
        }
        const ext = path.extname(filePath).toLowerCase();
        if ([".js", ".vbs", ".bat", ".cmd", ".ps1", ".hta", ".wsf"].includes(ext)) {
            const txt = data.toString("utf8", 0, Math.min(256 * 1024, data.length));
            for (const re of DANGER_SCRIPT_PAT)
                if (re.test(txt))
                    return { risk: "danger", note: "脚本含高危指令：" + re.source.slice(0, 40) };
            for (const re of SUSP_SCRIPT_PAT)
                if (re.test(txt))
                    return { risk: "suspicious", note: "脚本含可疑调用" };
        }
        if ([".exe", ".dll", ".scr", ".sys", ".ocx"].includes(ext)) {
            if (head.slice(0, 2) !== "MZ")
                return { risk: "suspicious", note: "可执行文件头异常（非标准 PE）" };
            if (/UPX!|MPRESS|\.aspack|AsProtect|Themida|VMProtect/i.test(data.toString("latin1", 0, Math.min(4 * 1024 * 1024, data.length))))
                return { risk: "suspicious", note: "可执行文件加壳（UPX/MPRESS 等）" };
        }
        return { risk: "clean", note: "" };
    }
    catch (e) {
        return { risk: "clean", note: "" };
    }
}
function scanDownload(filePath) {
    const st = staticScanFile(filePath);
    if (st.risk === "danger")
        return Promise.resolve({ safety: "danger", note: st.note });
    if (st.risk === "suspicious")
        return Promise.resolve({ safety: "suspicious", note: st.note });
    if (!dlScan)
        return Promise.resolve({ safety: "noengine", note: "" });
    return scanWithDefender(filePath).then(d => ({ safety: d, note: st.note }));
}
function scanWithDefender(filePath) {
    const mp = findMpCmd();
    if (!mp)
        return Promise.resolve("noengine");
    return new Promise(resolve => {
        let out = "";
        const proc = (0, child_process_1.spawn)(mp, ["-Scan", "-ScanType", "3", "-File", filePath], { windowsHide: true });
        proc.stdout.on("data", d => { out += d.toString(); });
        proc.stderr.on("data", d => { out += d.toString(); });
        proc.on("close", () => {
            if (/Threats identified:\s*0/i.test(out) || /No threats found/i.test(out))
                resolve("clean");
            else if (/Threats identified:\s*[1-9]/i.test(out) || /detected/i.test(out))
                resolve("infected");
            else
                resolve("unknown");
        });
        proc.on("error", () => resolve("unknown"));
        setTimeout(() => resolve("unknown"), 120000);
    });
}
async function downloadFile(url) {
    const name = nameFromUrl(url);
    sendDl("add", { url, name, status: "downloading", size: 0, total: 0, ts: Date.now() });
    try {
        const resp = await electron_1.net.fetch(url, { redirect: "follow" });
        if (!resp.ok || !resp.body)
            throw new Error("HTTP " + resp.status);
        const len = resp.headers.get("content-length");
        const total = len ? Number(len) : 0;
        const fpath = path.join(downloadDir || electron_1.app.getPath("downloads"), sanitize(name));
        try {
            if (!fs.existsSync(path.dirname(fpath)))
                fs.mkdirSync(path.dirname(fpath), { recursive: true });
        }
        catch (e) { }
        const out = fs.createWriteStream(fpath);
        const reader = resp.body.getReader();
        let size = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            out.write(Buffer.from(value));
            size += value.length;
            sendDl("update", { url, name, status: "downloading", size, total });
        }
        out.end();
        await new Promise(res => { out.on("finish", () => res()); out.on("error", () => res()); });
        sendDl("update", { url, name, status: "scanning", size, total, path: fpath });
        const sc = await scanDownload(fpath);
        sendDl("update", { url, name, status: "done", size, total, path: fpath, safety: sc.safety, note: sc.note });
    }
    catch (e) {
        sendDl("update", { url, name, status: "fail", size: 0, total: 0 });
        electron_1.shell.openExternal(url);
    }
}
let menuWin = null;
function ensureMenuWin() {
    if (menuWin && !menuWin.isDestroyed())
        return menuWin;
    menuWin = new electron_1.BrowserWindow({
        width: 274,
        height: 500,
        frame: false,
        transparent: true,
        resizable: false,
        show: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        hasShadow: false,
        parent: win,
        webPreferences: {
            contextIsolation: true,
            sandbox: true,
            preload: path.join(__dirname, "renderer", "preload.js"),
        },
    });
    menuWin.loadURL(PROTO + "://browser/menu.html");
    menuWin.on("blur", () => { if (menuWin)
        menuWin.hide(); });
    menuWin.on("closed", () => { menuWin = null; });
    return menuWin;
}
function toggleMenuWindow() {
    if (!win)
        return;
    const m = ensureMenuWin();
    if (m.isVisible()) {
        m.hide();
        return;
    }
    const b = win.getBounds();
    m.setBounds({ x: b.x + b.width - 274, y: b.y + 96, width: 274, height: 500 });
    m.webContents.send("menu:refresh", isDefaultRegistered());
    m.webContents.send("tr:state", trStatePayload());
    m.show();
    m.focus();
}
let exts = [];
let popupWin = null;
function extDir() { return path.join(electron_1.app.getPath("userData"), "extensions"); }
function extState() { try {
    return JSON.parse(fs.readFileSync(path.join(extDir(), "_state.json"), "utf8"));
}
catch (e) {
    return {};
} }
function saveExtState(s) { try {
    fs.writeFileSync(path.join(extDir(), "_state.json"), JSON.stringify(s));
}
catch (e) { } }
function urlMatchRe(pattern) {
    if (!pattern)
        return null;
    if (pattern === "<all_urls>")
        return /^(https?|file|ftp):\/\//;
    let p = pattern;
    if (p.indexOf("://") < 0)
        p = "*://" + p;
    const m = p.match(/^(\*|https?|file|ftp):\/\/([^/]*)(\/.*)?$/);
    if (!m)
        return null;
    const scheme = m[1] === "*" ? "(https?|file|ftp)" : m[1];
    const host = m[2].replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    const pathpart = (m[3] || "/").replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp("^" + scheme + "://" + host + pathpart + "$");
}
function loadExtFromDir(dir) {
    let mf;
    try {
        mf = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    }
    catch (e) {
        return null;
    }
    if (!mf || !mf.name || !mf.version || (mf.manifest_version !== 2 && mf.manifest_version !== 3))
        return null;
    const id = "ext-" + String(mf.name).replace(/[^a-z0-9\u4e00-\u9fa5]/gi, "-").toLowerCase() + "-" + String(mf.version).replace(/[^0-9a-z]/gi, "");
    const cs = [];
    if (Array.isArray(mf.content_scripts)) {
        mf.content_scripts.forEach((c) => {
            if (!c || !Array.isArray(c.matches))
                return;
            if (!(c.js && c.js.length) && !(c.css && c.css.length))
                return;
            cs.push({ matches: c.matches.map((m) => urlMatchRe(m)).filter(Boolean), js: c.js || [], css: c.css || [], run_at: c.run_at || "document_idle" });
        });
    }
    const ba = mf.action || mf.browser_action || {};
    return { id, dir, name: String(mf.name), version: String(mf.version), mv: mf.manifest_version, enabled: true, manifest: mf, bgWin: null, bgLoaded: false, contentScripts: cs, hasAction: !!(mf.action || mf.browser_action), actionPopup: ba.default_popup || null, storage: {} };
}
function extMatchUrl(e, url) { return e.contentScripts.some(c => c.matches.some(r => r.test(url))); }
function extStorageFile(id) { return path.join(extDir(), id + ".storage.json"); }
function extLoadStorage(e) { try {
    e.storage = JSON.parse(fs.readFileSync(extStorageFile(e.id), "utf8"));
}
catch (err) {
    e.storage = {};
} }
function extSaveStorage(e) { try {
    fs.writeFileSync(extStorageFile(e.id), JSON.stringify(e.storage));
}
catch (err) { } }
function readExtFile(dir, rel) {
    try {
        const p = path.join(dir, String(rel).split("?")[0] || "");
        if (!fs.existsSync(p) || fs.statSync(p).isDirectory())
            return null;
        return fs.readFileSync(p, "utf8");
    }
    catch (e) {
        return null;
    }
}
const BRIDGE_DEF = `(function(){var _q={},_ls={};
function _call(m,a,cb){window.__dgbExt.send("api",{e:window.__DGB_EXT_ID,m:m,a:a});_q[m+":"+JSON.stringify(a||{})]=cb||function(){};}
window.__dgbExt.on("api.res",function(r){var k=r.m+":"+JSON.stringify(r.a||{});var cb=_q[k];if(cb){cb(r.err?null:r.v);delete _q[k];}});
window.__dgbExt.on("event",function(ev){if(ev.name==="runtime.onMessage"&&_ls.runtime)_ls.runtime(ev.msg,ev.sender,function(){});});
window.chrome={runtime:{id:window.__DGB_EXT_ID,getManifest:function(){return window.__DGB_EXT_MANIFEST;},sendMessage:function(m,cb){_call("runtime.sendMessage",{m:m},cb||function(){});},onMessage:{addListener:function(f){_ls.runtime=f;}}},
storage:{local:{get:function(k,cb){_call("storage.get",{k:k},function(v){if(cb)cb(v||{});});},set:function(o,cb){_call("storage.set",{o:o},function(v){if(cb)cb(v);});},remove:function(k,cb){_call("storage.remove",{k:k},function(v){if(cb)cb(v);});},clear:function(cb){_call("storage.clear",{},function(v){if(cb)cb(v);});}}},
tabs:{query:function(q,cb){_call("tabs.query",{q:q},function(v){if(cb)cb(v||[]);});},sendMessage:function(t,m,cb){_call("tabs.sendMessage",{t:t,m:m},function(v){if(cb)cb(v);});}},
action:{onClicked:{addListener:function(f){_call("action.onClicked",{},function(){});}}}};
window.browser={runtime:{id:window.__DGB_EXT_ID,getManifest:function(){return window.__DGB_EXT_MANIFEST;},sendMessage:function(m){return new Promise(function(res){window.chrome.runtime.sendMessage(m,res);});},onMessage:{addListener:function(f){window.chrome.runtime.onMessage.addListener(f);}}},
storage:{local:{get:function(k){return new Promise(function(res){window.chrome.storage.local.get(k,res);});},set:function(o){return new Promise(function(res){window.chrome.storage.local.set(o,res);});},remove:function(k){return new Promise(function(res){window.chrome.storage.local.remove(k,res);});},clear:function(){return new Promise(function(res){window.chrome.storage.local.clear(res);});}}},
tabs:{query:function(q){return new Promise(function(res){window.chrome.tabs.query(q,res);});},sendMessage:function(t,m){return new Promise(function(res){window.chrome.tabs.sendMessage(t,m,res);});}}};
})();`;
function injectContentScripts(tabId, url) {
    const tab = tabs.find(t => t.id === tabId);
    if (!tab)
        return;
    if (/^https?:\/\//i.test(url)) {
        tab.view.webContents.executeJavaScript("(function(){if(window.__dgbtWatch)return;window.__dgbtWatch=1;window.__dgbW=window.__dgbW||{};var host=location.hostname;document.addEventListener('submit',function(e){try{var f=e.target,act=(f&&f.action)||'';if(act&&act.indexOf('http')===0){var to=new URL(act).hostname;if(to!==host&&!window.__dgbW[to]){window.__dgbW[to]=1;window.dgb.send('watch:form',{from:host,to:to});}}}catch(err){}},true);var miners=['coinhive.com','authedmine.com','crypto-loot.com','webminepool.com','minecrunch.co','coin-have.com','realtime.cryptominer.io'];var scs=document.querySelectorAll('script[src]');for(var i=0;i<scs.length;i++){try{var src=scs[i].src||'';if(src&&miners.some(function(m){return src.indexOf(m)>=0;})){window.dgb.send('watch:miner',{host:host});break;}}catch(err){}}})();", true).catch(() => { });
    }
    exts.forEach(e => {
        if (!e.enabled || !extMatchUrl(e, url))
            return;
        e.contentScripts.forEach(c => {
            const prefix = "var __DGB_EXT_ID=\"" + e.id + "\",__DGB_EXT_MANIFEST=" + JSON.stringify(e.manifest) + ";";
            c.js.forEach(jf => {
                const code = readExtFile(e.dir, jf);
                if (!code)
                    return;
                tab.view.webContents.executeJavaScript(prefix + BRIDGE_DEF + ";" + code, true).catch(() => { });
            });
            c.css.forEach(cf => {
                const code = readExtFile(e.dir, cf);
                if (!code)
                    return;
                tab.view.webContents.executeJavaScript(prefix + "var s=document.createElement('style');s.textContent=" + JSON.stringify(code) + ";document.documentElement.appendChild(s);", true).catch(() => { });
            });
        });
    });
}
function ensureSampleExtension() {
    const d = path.join(extDir(), "sample-dark");
    try {
        if (fs.existsSync(d))
            return;
        fs.mkdirSync(d, { recursive: true });
    }
    catch (e) {
        return;
    }
    const mf = { manifest_version: 3, name: "暗色护眼", version: "1.0", description: "示例扩展：给网页加暗色滤镜", permissions: ["storage"], content_scripts: [{ matches: ["http://*/*", "https://*/*"], js: ["content.js"], run_at: "document_idle" }] };
    const content = "document.documentElement.style.filter='sepia(.16) brightness(.92)';var t=document.createElement('span');t.style.cssText='position:fixed;right:8px;bottom:6px;z-index:2147483647;font:12px/1.6 sans-serif;background:rgba(0,0,0,.55);color:#fff;padding:2px 10px;border-radius:8px;pointer-events:none';t.textContent='暗色护眼已启用';document.body&&document.body.appendChild(t);";
    try {
        fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify(mf, null, 2));
        fs.writeFileSync(path.join(d, "content.js"), content);
    }
    catch (e) { }
}
function startExtBackground(e) {
    if (e.bgWin && !e.bgWin.isDestroyed())
        return;
    const bg = e.manifest.background;
    const scripts = bg ? (Array.isArray(bg.scripts) ? bg.scripts : (bg.service_worker ? [bg.service_worker] : [])) : [];
    if (!scripts.length)
        return;
    const bw = new electron_1.BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, "renderer", "preload.js") } });
    e.bgWin = bw;
    bw.webContents.on("did-finish-load", () => {
        e.bgLoaded = true;
        scripts.forEach(s => {
            const code = readExtFile(e.dir, s);
            if (!code)
                return;
            bw.webContents.executeJavaScript("var __DGB_EXT_ID=\"" + e.id + "\",__DGB_EXT_MANIFEST=" + JSON.stringify(e.manifest) + ";" + BRIDGE_DEF + ";" + code, true).catch(() => { });
        });
    });
    bw.loadURL("about:blank");
    bw.on("closed", () => { e.bgWin = null; e.bgLoaded = false; });
}
function broadcastExtList() {
    if (!win || win.isDestroyed())
        return;
    win.webContents.send("ext:list", exts.map(e => ({ id: e.id, name: e.name, version: e.version, enabled: e.enabled, hasAction: e.hasAction })));
}
function loadAllExtensions() {
    const state = extState();
    ensureSampleExtension();
    try {
        if (!fs.existsSync(extDir()))
            fs.mkdirSync(extDir(), { recursive: true });
        fs.readdirSync(extDir()).forEach(f => {
            if (f === "_state.json")
                return;
            const d = path.join(extDir(), f);
            if (!fs.statSync(d).isDirectory())
                return;
            const e = loadExtFromDir(d);
            if (!e)
                return;
            e.enabled = state[e.id] !== false;
            extLoadStorage(e);
            if (e.enabled)
                startExtBackground(e);
            exts.push(e);
        });
    }
    catch (e) { }
    broadcastExtList();
}
function installExtFrom(dir) {
    const e = loadExtFromDir(dir);
    if (!e)
        return { ok: false, err: "目录里没有合法的 manifest.json（需 manifest_version 2 或 3、name、version）" };
    const target = path.join(extDir(), e.id);
    try {
        if (fs.existsSync(target))
            return { ok: false, err: "该扩展已安装" };
        fs.mkdirSync(target, { recursive: true });
        fs.readdirSync(dir).forEach(f => {
            const s = path.join(dir, f), d2 = path.join(target, f);
            if (fs.statSync(s).isDirectory())
                copyDir(s, d2);
            else
                fs.copyFileSync(s, d2);
        });
    }
    catch (err) {
        return { ok: false, err: "复制扩展文件失败" };
    }
    const e2 = loadExtFromDir(target);
    if (!e2)
        return { ok: false, err: "复制后校验失败" };
    e2.enabled = true;
    extLoadStorage(e2);
    startExtBackground(e2);
    exts.push(e2);
    const state = extState();
    state[e2.id] = true;
    saveExtState(state);
    broadcastExtList();
    return { ok: true };
}
function copyDir(src, dst) {
    try {
        if (!fs.existsSync(dst))
            fs.mkdirSync(dst, { recursive: true });
        fs.readdirSync(src).forEach(f => {
            const s = path.join(src, f), d2 = path.join(dst, f);
            if (fs.statSync(s).isDirectory())
                copyDir(s, d2);
            else
                fs.copyFileSync(s, d2);
        });
    }
    catch (e) { }
}
function setExtEnabled(id, on) {
    const e = exts.find(x => x.id === id);
    if (!e)
        return;
    e.enabled = on;
    const state = extState();
    state[id] = on;
    saveExtState(state);
    if (on)
        startExtBackground(e);
    else if (e.bgWin) {
        try {
            e.bgWin.destroy();
        }
        catch (err) { }
        e.bgWin = null;
    }
    broadcastExtList();
}
function removeExt(id) {
    const e = exts.find(x => x.id === id);
    if (!e)
        return;
    if (e.bgWin) {
        try {
            e.bgWin.destroy();
        }
        catch (err) { }
    }
    try {
        fs.rmSync(e.dir, { recursive: true, force: true });
    }
    catch (err) { }
    exts = exts.filter(x => x.id !== id);
    broadcastExtList();
}
function handleExtApi(ev, msg) {
    const e = exts.find(x => x.id === msg.e);
    if (!e) {
        ev.sender.send("ext:api.res", { m: msg.m, a: msg.a, err: true });
        return;
    }
    const reply = (v, err) => ev.sender.send("ext:api.res", { m: msg.m, a: msg.a, v, err });
    if (msg.m === "storage.get") {
        const keys = msg.a.k;
        const out = {};
        if (keys === null || keys === undefined)
            Object.assign(out, e.storage);
        else if (typeof keys === "string")
            out[keys] = e.storage[keys];
        else if (Array.isArray(keys))
            keys.forEach((k) => { out[k] = e.storage[k]; });
        reply(out);
    }
    else if (msg.m === "storage.set") {
        Object.assign(e.storage, msg.a.o || {});
        extSaveStorage(e);
        reply({});
    }
    else if (msg.m === "storage.remove") {
        (msg.a.k || []).forEach((k) => delete e.storage[k]);
        extSaveStorage(e);
        reply({});
    }
    else if (msg.m === "storage.clear") {
        e.storage = {};
        extSaveStorage(e);
        reply({});
    }
    else if (msg.m === "runtime.sendMessage") {
        if (e.bgWin && e.bgLoaded)
            e.bgWin.webContents.send("ext:event", { name: "runtime.onMessage", msg: msg.a.m, sender: { id: e.id } });
        reply({});
    }
    else if (msg.m === "tabs.query") {
        reply(tabs.filter(t => !t.incognito).map(t => ({ id: t.id, url: t.url, title: t.title, active: t.id === activeId })));
    }
    else if (msg.m === "tabs.sendMessage") {
        const t = tabs.find(x => x.id === msg.a.t);
        if (t)
            t.view.webContents.send("ext:event", { name: "runtime.onMessage", msg: msg.a.m, sender: { id: e.id }, tabId: t.id });
        reply({});
    }
    else
        reply({});
}
function openExtPopup(id) {
    const e = exts.find(x => x.id === id);
    if (!e || !e.actionPopup)
        return;
    const p = path.join(e.dir, e.actionPopup);
    if (!fs.existsSync(p))
        return;
    if (popupWin && !popupWin.isDestroyed())
        popupWin.close();
    popupWin = new electron_1.BrowserWindow({ width: 340, height: 420, frame: false, transparent: true, resizable: false, show: false, skipTaskbar: true, alwaysOnTop: true, parent: win, webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, "renderer", "preload.js") } });
    popupWin.loadFile(p, { query: { ext: id } });
    popupWin.webContents.on("did-finish-load", () => {
        popupWin.webContents.executeJavaScript("var __DGB_EXT_ID=\"" + e.id + "\",__DGB_EXT_MANIFEST=" + JSON.stringify(e.manifest) + ";" + BRIDGE_DEF, true).catch(() => { });
    });
    popupWin.on("blur", () => { if (popupWin)
        popupWin.hide(); });
    const b = win.getBounds();
    popupWin.setBounds({ x: b.x + b.width - 350, y: b.y + 96, width: 340, height: 420 });
    popupWin.show();
}
function goActive(dir) {
    const t = activeTab();
    if (!t)
        return;
    const nh = t.view.webContents.navigationHistory;
    if (dir < 0 && nh.canGoBack())
        nh.goBack();
    else if (dir > 0 && nh.canGoForward())
        nh.goForward();
}
function accelOne(host) {
    try {
        if (!host || host === "localhost" || host.indexOf(".") < 0)
            return;
        electron_1.net.resolveHost(host).catch(() => { });
        const sock = (0, net_1.connect)({ host, port: 443 });
        const timer = setTimeout(() => { try {
            sock.destroy();
        }
        catch (e) { } }, 3000);
        sock.once("error", () => { try {
            sock.destroy();
        }
        catch (e) { } });
        sock.once("close", () => clearTimeout(timer));
    }
    catch (e) { }
}
function accelMany(hosts) {
    if (!accel || !hosts.length)
        return;
    const list = Array.from(new Set(hosts)).slice(0, 24);
    let i = 0;
    const step = () => {
        const end = Math.min(i + 4, list.length);
        for (; i < end; i++)
            accelOne(list[i]);
        if (i < list.length)
            setTimeout(step, 120);
    };
    step();
}
function preloadLinks(wc, url) {
    if (!accel || !url || url.indexOf("http") !== 0)
        return;
    try {
        wc.executeJavaScript("(()=>{const s=new Set();try{document.querySelectorAll('a[href]').forEach(a=>{try{const h=new URL(a.href,location.href).hostname;if(h&&h!==location.hostname&&h.indexOf('.')>=0&&s.size<16)s.add(h)}catch(e){}})}catch(e){}return Array.from(s)})()")
            .then((hosts) => { if (Array.isArray(hosts) && hosts.length)
            accelMany(hosts); })
            .catch(() => { });
    }
    catch (e) { }
}
function setupContextMenu(wc) {
    wc.on("context-menu", (_e, p) => {
        const items = [];
        if (p.isEditable) {
            if (p.editFlags.canUndo)
                items.push({ label: "撤销", role: "undo" });
            if (p.editFlags.canRedo)
                items.push({ label: "重做", role: "redo" });
            if (items.length)
                items.push({ type: "separator" });
            if (p.editFlags.canCut)
                items.push({ label: "剪切", role: "cut" });
            if (p.editFlags.canCopy)
                items.push({ label: "复制", role: "copy" });
            if (p.editFlags.canPaste)
                items.push({ label: "粘贴", role: "paste" });
            if (p.editFlags.canSelectAll)
                items.push({ label: "全选", role: "selectAll" });
        }
        else {
            if (p.selectionText && p.selectionText.trim()) {
                items.push({ label: "复制", role: "copy" });
            }
            if (p.linkURL) {
                if (items.length)
                    items.push({ type: "separator" });
                items.push({ label: "在新标签打开链接", click: () => createTab(false, p.linkURL) });
                items.push({ label: "复制链接地址", click: () => { if (p.linkURL)
                        electron_1.clipboard.writeText(p.linkURL); } });
            }
            if (p.mediaType === "image" && p.srcURL) {
                if (items.length)
                    items.push({ type: "separator" });
                items.push({ label: "复制图片地址", click: () => { if (p.srcURL)
                        electron_1.clipboard.writeText(p.srcURL); } });
                items.push({ label: "在新标签打开图片", click: () => { if (p.srcURL)
                        createTab(false, p.srcURL); } });
            }
            if (p.mediaType === "none" || p.mediaType === "image") {
                if (items.length)
                    items.push({ type: "separator" });
                items.push({ label: "后退", enabled: wc.canGoBack(), click: () => wc.goBack() });
                items.push({ label: "前进", enabled: wc.canGoForward(), click: () => wc.goForward() });
                items.push({ label: "刷新", click: () => wc.reload() });
                items.push({ type: "separator" });
                items.push({ label: "全选", role: "selectAll" });
                items.push({ label: "粘贴", role: "paste" });
            }
        }
        if (!items.length)
            return;
        electron_1.Menu.buildFromTemplate(items).popup({ window: electron_1.BrowserWindow.fromWebContents(wc) || win || undefined });
    });
}
let proxyMode = "off";
let proxyHost = "";
function loadProxy() {
    try {
        const j = JSON.parse(fs.readFileSync(path.join(electron_1.app.getPath("userData"), "settings.json"), "utf8"));
        proxyMode = j.proxyMode || "off";
        proxyHost = j.proxyHost || "";
    }
    catch (e) { }
}
function applyProxy() {
    const ses = electron_1.session.defaultSession;
    if (proxyMode === "system") {
        ses.setProxy({ mode: "system" }).catch(() => { });
        return;
    }
    if (proxyMode === "custom" && proxyHost) {
        const h = String(proxyHost).replace(/^https?:\/\//i, "").trim();
        if (h) {
            ses.setProxy({ mode: "fixed_servers", proxyRules: "http=" + h + ";https=" + h }).catch(() => { });
            return;
        }
    }
    ses.setProxy({ mode: "direct" }).catch(() => { });
}
let trCfg = { engine: "auto", base: "", key: "", model: "", to: "zh-CN", autoPrompt: true, skipHosts: [] };
let trBusy = false;
let trPromptWin = null;
let trPromptHost = "";
const trPrompted = {};
const trDone = {};
let TR_INJECT = "";
try {
    TR_INJECT = fs.readFileSync(path.join(__dirname, "renderer", "translate-inject.js"), "utf8");
}
catch (e) { }
const TR_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TR_LANGS = {
    "zh-CN": "简体中文", "zh-TW": "繁体中文", en: "英语", ja: "日语", ko: "韩语", fr: "法语", de: "德语",
    ru: "俄语", es: "西班牙语", pt: "葡萄牙语", it: "意大利语", ar: "阿拉伯语", th: "泰语", vi: "越南语",
    id: "印尼语", tr: "土耳其语", nl: "荷兰语", pl: "波兰语", uk: "乌克兰语", hi: "印地语", sv: "瑞典语",
};
function trLangName(code) { return TR_LANGS[code] || code || "未知语言"; }
function trNormLang(x) {
    const s = String(x || "").trim().toLowerCase().replace("_", "-");
    if (!s)
        return "";
    if (s.indexOf("zh-tw") === 0 || s.indexOf("zh-hk") === 0 || s.indexOf("zh-hant") === 0)
        return "zh-TW";
    const base = s.split("-")[0];
    if (base === "zh")
        return "zh-CN";
    return base;
}
function loadTrCfg() {
    try {
        const j = JSON.parse(fs.readFileSync(path.join(electron_1.app.getPath("userData"), "settings.json"), "utf8"));
        if (j && j.trConfig && typeof j.trConfig === "object")
            trCfg = Object.assign({}, trCfg, j.trConfig);
        if (!Array.isArray(trCfg.skipHosts))
            trCfg.skipHosts = [];
    }
    catch (e) { }
}
function saveTrCfg() {
    try {
        const f = path.join(electron_1.app.getPath("userData"), "settings.json");
        let j = {};
        try {
            j = JSON.parse(fs.readFileSync(f, "utf8"));
        }
        catch (e) { }
        j.trConfig = trCfg;
        fs.writeFileSync(f, JSON.stringify(j));
    }
    catch (e) { }
}
async function trFetch(u, init = {}, ms = 6000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
        return await electron_1.net.fetch(u, Object.assign({}, init, { signal: ctrl.signal }));
    }
    finally {
        clearTimeout(t);
    }
}
async function gtxTranslate(chunk, to) {
    const u = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&dt=t&dj=1&tl=" +
        encodeURIComponent(to) + "&q=" + encodeURIComponent(chunk);
    const r = await trFetch(u, { headers: { "User-Agent": TR_UA } });
    if (!r.ok)
        throw new Error("Google 翻译返回 " + r.status);
    const j = await r.json();
    const sentences = j && Array.isArray(j.sentences) ? j.sentences : [];
    const text = sentences.map((s) => (s && typeof s.trans === "string" ? s.trans : "")).join("");
    return { text, src: trNormLang(j && j.src ? String(j.src) : "") };
}
let msToken = "";
let msTokenExp = 0;
let msBlockedUntil = 0;
function msTarget(code) {
    const c = String(code || "zh-CN");
    if (c === "zh-CN")
        return "zh-Hans";
    if (c === "zh-TW")
        return "zh-Hant";
    return c.split("-")[0];
}
async function msAuth() {
    if (msToken && Date.now() < msTokenExp)
        return msToken;
    if (Date.now() < msBlockedUntil)
        throw new Error("微软翻译暂不可用");
    const r = await trFetch("https://edge.microsoft.com/translate/auth", { headers: { "User-Agent": TR_UA } }, 4500);
    if (!r.ok)
        throw new Error("微软翻译鉴权返回 " + r.status);
    const t = (await r.text()).trim();
    if (!t || t.length < 40)
        throw new Error("微软翻译鉴权失败");
    msToken = t;
    msTokenExp = Date.now() + 8 * 60 * 1000;
    return t;
}
async function msTranslate(texts, to) {
    const tok = await msAuth();
    const u = "https://api-edge.cognitive.microsofttranslator.com/translate?api-version=3.0&to=" + encodeURIComponent(msTarget(to));
    const r = await trFetch(u, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tok, "User-Agent": TR_UA },
        body: JSON.stringify(texts.map(x => ({ Text: x }))),
    });
    if (r.status === 401) {
        msToken = "";
        msTokenExp = 0;
    }
    if (!r.ok)
        throw new Error("微软翻译返回 " + r.status);
    const j = await r.json();
    const arr = Array.isArray(j) ? j : [];
    if (arr.length !== texts.length)
        throw new Error("微软翻译结果条数不符");
    const out = texts.map((t, i) => {
        const x = arr[i];
        const tr = x && Array.isArray(x.translations) && x.translations[0] ? x.translations[0].text : "";
        return typeof tr === "string" && tr ? tr : t;
    });
    let src = "";
    const d = arr[0] && arr[0].detectedLanguage ? arr[0].detectedLanguage.language : "";
    if (d)
        src = trNormLang(String(d));
    return { texts: out, src };
}
function ltBase() {
    const b = String(trCfg.base || "").trim().replace(/\/+$/, "");
    return b || "https://libretranslate.com";
}
async function ltJson(p, body) {
    const r = await trFetch(ltBase() + p, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": TR_UA },
        body: JSON.stringify(body),
    });
    if (!r.ok)
        throw new Error("翻译服务返回 " + r.status + "（" + ltBase() + "）");
    return r.json();
}
function ltTarget(code) {
    const c = String(code || "zh-CN");
    if (c.indexOf("zh") === 0)
        return "zh";
    return c.split("-")[0];
}
function llmBase() {
    const b = String(trCfg.base || "").trim().replace(/\/+$/, "");
    return b || "https://api.openai.com/v1";
}
async function llmTranslate(texts, to) {
    if (!trCfg.key)
        throw new Error("大模型翻译需要填写密钥");
    const sys = "你是网页翻译引擎。把用户给出的 JSON 字符串数组逐条翻译成" + trLangName(to) +
        "，保持数组长度和顺序完全一致，只输出 JSON 数组本身，不要解释、不要合并或拆分条目。保留数字、网址、代码、专有名词。";
    const r = await trFetch(llmBase() + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + trCfg.key, "User-Agent": TR_UA },
        body: JSON.stringify({
            model: trCfg.model || "gpt-4o-mini",
            temperature: 0,
            messages: [{ role: "system", content: sys }, { role: "user", content: JSON.stringify(texts) }],
        }),
    }, 45000);
    if (!r.ok)
        throw new Error("大模型接口返回 " + r.status);
    const j = await r.json();
    const content = j && j.choices && j.choices[0] && j.choices[0].message ? String(j.choices[0].message.content || "") : "";
    const a = content.indexOf("["), b = content.lastIndexOf("]");
    if (a < 0 || b <= a)
        throw new Error("大模型返回格式无法解析");
    let arr = null;
    try {
        arr = JSON.parse(content.slice(a, b + 1));
    }
    catch (e) {
        throw new Error("大模型返回格式无法解析");
    }
    if (!Array.isArray(arr) || arr.length !== texts.length)
        throw new Error("大模型返回条数与原文不符");
    return { texts: arr.map((x, i) => (typeof x === "string" && x ? x : texts[i])), src: "" };
}
async function trTranslate(texts, to) {
    const engine = trCfg.engine || "auto";
    if (engine === "libretranslate" || engine === "custom") {
        const body = { q: texts, source: "auto", target: ltTarget(to), format: "text" };
        if (trCfg.key)
            body.api_key = trCfg.key;
        const j = await ltJson("/translate", body);
        const arr = Array.isArray(j) ? j : j && typeof j.translatedText === "string" ? [j] : [];
        const out = texts.map((t, i) => {
            const x = arr[i];
            return x && typeof x.translatedText === "string" ? x.translatedText : t;
        });
        let src = "";
        if (j && j.detectedLanguage)
            src = trNormLang(String(j.detectedLanguage.language || ""));
        return { texts: out, src };
    }
    if (engine === "llm")
        return llmTranslate(texts, to);
    if (engine === "microsoft" || engine === "msedge")
        return msTranslate(texts, to);
    if (engine === "google")
        return gtxBatch(texts, to);
    if (engine === "auto" && Date.now() < msBlockedUntil)
        return await gtxBatch(texts, to);
    try {
        return await msTranslate(texts, to);
    }
    catch (e) {
        msBlockedUntil = Date.now() + 10 * 60 * 1000;
        return await gtxBatch(texts, to);
    }
}
async function gtxBatch(texts, to) {
    const joined = texts.join("\n");
    let src = "";
    try {
        if (joined.length > 1200)
            throw new Error("批量过长，逐条发送");
        const r1 = await gtxTranslate(joined, to);
        src = r1.src;
        if (!r1.text)
            throw new Error("Google 翻译返回空");
        const lines = r1.text.split("\n");
        if (lines.length === texts.length)
            return { texts: lines, src: src };
    }
    catch (e) { }
    const out = new Array(texts.length);
    const start = Date.now();
    let cursor = 0;
    async function lane() {
        while (cursor < texts.length) {
            if (Date.now() - start > 8000)
                return;
            const i = cursor++;
            if (!texts[i].trim()) {
                out[i] = texts[i];
                continue;
            }
            try {
                out[i] = (await gtxTranslate(texts[i], to)).text;
            }
            catch (e) {
                out[i] = texts[i];
            }
        }
    }
    const lanes = [];
    for (let k = 0; k < Math.min(4, texts.length); k++)
        lanes.push(lane());
    await Promise.all(lanes);
    return { texts: texts.map((t, i) => (typeof out[i] === "string" ? out[i] : t)), src: src };
}
async function trDetectSample(sample) {
    const s = String(sample || "").slice(0, 300).trim();
    if (!s)
        return "";
    const engine = trCfg.engine || "auto";
    if (engine === "libretranslate" || engine === "custom") {
        const body = { q: s };
        if (trCfg.key)
            body.api_key = trCfg.key;
        const j = await ltJson("/detect", body);
        const first = Array.isArray(j) ? j[0] : j;
        return trNormLang(String((first && first.language) || ""));
    }
    if (engine === "google") {
        const r = await gtxTranslate(s, trCfg.to === "zh-CN" ? "zh-CN" : trCfg.to);
        return r.src;
    }
    if (engine === "llm") {
        const r = await msTranslate([s], trCfg.to);
        return r.src;
    }
    try {
        const r = await msTranslate([s], trCfg.to);
        return r.src;
    }
    catch (e) {
        const r = await gtxTranslate(s, trCfg.to === "zh-CN" ? "zh-CN" : trCfg.to);
        return r.src;
    }
}
function notifyTr(msg) {
    if (win && !win.isDestroyed())
        win.webContents.send("tr:toast", msg);
}
function trStatePayload() {
    const t = tabs.find(x => x.id === activeId);
    return { translated: !!(t && trDone[t.id]), busy: trBusy, to: trCfg.to, toName: trLangName(trCfg.to) };
}
function trSendState() {
    const s = trStatePayload();
    if (win && !win.isDestroyed())
        win.webContents.send("tr:state", s);
    if (menuWin && !menuWin.isDestroyed())
        menuWin.webContents.send("tr:state", s);
}
async function trTranslateActive(to) {
    const t = tabs.find(x => x.id === activeId);
    if (!t || t.view.webContents.isDestroyed())
        return;
    const url = t.view.webContents.getURL();
    if (!/^https?:/i.test(url)) {
        notifyTr("当前页面不支持翻译");
        return;
    }
    if (trBusy) {
        notifyTr("正在翻译，请稍候");
        return;
    }
    if (!TR_INJECT) {
        notifyTr("翻译脚本缺失，请重新安装");
        return;
    }
    trBusy = true;
    trSendState();
    notifyTr("正在翻译此页面…");
    let finished = false;
    const deadline = new Promise(res => setTimeout(res, 30000));
    try {
        await t.view.webContents.executeJavaScript(TR_INJECT, true);
        const run = t.view.webContents.executeJavaScript("window.__dgjTr.run(" + JSON.stringify(to || trCfg.to) + ")", true);
        const r = await Promise.race([run, deadline.then(() => null)]);
        if (r === null) {
            notifyTr("翻译服务响应超时，请在设置里换一个引擎试试");
            try {
                t.view.webContents.send("tr:progress", { state: "hide" });
            }
            catch (e) { }
        }
        else if (r && r.ok && r.busy) {
            notifyTr("正在翻译，请稍候");
        }
        else if (r && r.ok) {
            if (r.total)
                trDone[t.id] = true;
            notifyTr(r.total ? "已翻译 " + r.done + " 段" + (r.failed ? "，" + r.failed + " 段失败" : "") : "本页没有需要翻译的文字");
        }
        else {
            notifyTr((r && r.error) || "翻译失败");
        }
        finished = true;
    }
    catch (e) {
        notifyTr("翻译失败：" + String((e && e.message) || e).slice(0, 80));
        if (win && !win.isDestroyed())
            win.webContents.send("tr:progress", { state: "hide" });
    }
    if (finished) { }
    trBusy = false;
    trSendState();
}
async function trRestoreActive() {
    const t = tabs.find(x => x.id === activeId);
    if (!t || t.view.webContents.isDestroyed())
        return;
    try {
        await t.view.webContents.executeJavaScript("window.__dgjTr&&window.__dgjTr.restore()", true);
    }
    catch (e) { }
    trDone[t.id] = false;
    if (win && !win.isDestroyed())
        win.webContents.send("tr:progress", { state: "hide" });
    notifyTr("已恢复原文");
    trSendState();
}
function hideTrPrompt() {
    if (trPromptWin && !trPromptWin.isDestroyed())
        trPromptWin.hide();
}
function ensureTrPromptWin() {
    if (trPromptWin && !trPromptWin.isDestroyed())
        return trPromptWin;
    trPromptWin = new electron_1.BrowserWindow({
        width: 404,
        height: 118,
        frame: false,
        transparent: true,
        resizable: false,
        show: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        hasShadow: false,
        parent: win,
        webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, "renderer", "preload.js") },
    });
    trPromptWin.on("blur", () => { if (trPromptWin)
        trPromptWin.hide(); });
    trPromptWin.on("closed", () => { trPromptWin = null; });
    return trPromptWin;
}
function showTrPrompt(fromLang, host) {
    if (!win)
        return;
    const w = ensureTrPromptWin();
    const b = win.getBounds();
    const q = "?from=" + encodeURIComponent(trLangName(fromLang)) + "&to=" + encodeURIComponent(trCfg.to) +
        "&toName=" + encodeURIComponent(trLangName(trCfg.to));
    w.webContents.removeAllListeners("did-fail-load");
    w.webContents.once("did-fail-load", () => {
        if (trPromptWin && !trPromptWin.isDestroyed())
            trPromptWin.hide();
        notifyTr("检测到" + trLangName(fromLang) + "页面，可在菜单点「翻译此页面」");
    });
    w.loadURL(PROTO + "://browser/translate-prompt.html" + q);
    w.setBounds({ x: b.x + b.width - 420, y: b.y + TOOLBAR_H - 26, width: 404, height: 118 });
    trPromptHost = host;
    w.show();
    setTimeout(() => { if (trPromptWin && !trPromptWin.isDestroyed())
        trPromptWin.hide(); }, 25000);
}
const TR_DETECT_JS = "(function(){var l=document.documentElement.getAttribute('lang')||'';if(!l){var m=document.querySelector('meta[http-equiv=\"content-language\"]');if(m)l=m.getAttribute('content')||'';}l=String(l).trim();if(l)return l;var t=document.body?String(document.body.innerText||'').slice(0,600):'';function c(re){var m=t.match(re);return m?m.length:0}var h=c(/[\\u4e00-\\u9fff]/g),k=c(/[\\u3040-\\u30ff]/g),ko=c(/[\\uac00-\\ud7af]/g),cy=c(/[\\u0400-\\u04ff]/g),ar=c(/[\\u0600-\\u06ff]/g),th=c(/[\\u0e00-\\u0e7f]/g),la=c(/[A-Za-z]/g);var n=h+k+ko+cy+ar+th+la;if(!n)return '';if(k>n*0.1)return 'ja';if(ko>n*0.1)return 'ko';if(cy>n*0.3)return 'ru';if(ar>n*0.3)return 'ar';if(th>n*0.3)return 'th';if(h>n*0.5)return 'zh';if(la>n*0.5)return 'en';return ''})()";
async function trMaybePrompt(t) {
    if (!trCfg.autoPrompt)
        return true;
    const u = t.view.webContents.getURL();
    if (!/^https?:/i.test(u))
        return true;
    let host = "";
    try {
        host = new URL(u).hostname;
    }
    catch (e) {
        return true;
    }
    if (!host || trCfg.skipHosts.indexOf(host) >= 0)
        return true;
    if (trPrompted[t.id] === u)
        return true;
    let lang = "";
    try {
        lang = await t.view.webContents.executeJavaScript(TR_DETECT_JS, true);
    }
    catch (e) { }
    lang = trNormLang(String(lang || ""));
    if (!lang) {
        let sample = "";
        try {
            sample = await t.view.webContents.executeJavaScript("(document.body&&document.body.innerText?String(document.body.innerText).slice(0,400):'')", true);
        }
        catch (e) { }
        sample = String(sample || "");
        if (sample.replace(/\s/g, "").length < 60)
            return false;
        const cjk = (sample.match(/[\u4e00-\u9fa5]/g) || []).length;
        if (cjk / sample.replace(/\s/g, "").length > 0.3)
            lang = "zh-CN";
        else {
            try {
                lang = await trDetectSample(sample);
            }
            catch (e) {
                lang = "";
            }
        }
    }
    if (!lang)
        return false;
    if (lang === "zh-CN" || lang === "zh-TW")
        return true;
    if (t.id !== activeId || panelOpen)
        return false;
    trPrompted[t.id] = u;
    showTrPrompt(lang, host);
    return true;
}
function trPromptLater(t, attempt = 0) {
    if (attempt > 6)
        return;
    const delay = attempt === 0 ? 300 : 700 + attempt * 500;
    setTimeout(() => {
        if (!t || t.view.webContents.isDestroyed())
            return;
        if (!trCfg.autoPrompt)
            return;
        if (t.id !== activeId || panelOpen) {
            trPromptLater(t, attempt + 1);
            return;
        }
        trMaybePrompt(t).then((done) => { if (!done)
            trPromptLater(t, attempt + 1); })
            .catch(() => trPromptLater(t, attempt + 1));
    }, delay);
}
function setupPageDownloads() {
}
function accelResolve(url) {
    try {
        accelOne(new URL(url).hostname);
    }
    catch (e) { }
}
const FILE_EXT = [".html", ".htm", ".css", ".js", ".ts"];
const ASSOC_BACKUP = () => path.join(electron_1.app.getPath("userData"), "dgb-assoc-backup.json");
function progId(ext) { return "大狗叫浏览器.File" + ext.slice(1); }
function regQueryValue(key) {
    try {
        const r = (0, child_process_1.spawnSync)("reg", ["query", key, "/ve"], { encoding: "utf8", windowsHide: true });
        if (r.status !== 0)
            return null;
        const m = r.stdout.match(/REG_SZ\s+(\S.*)$/m);
        return m ? m[1].trim() : null;
    }
    catch (e) {
        return null;
    }
}
function regAdd(args) {
    try {
        (0, child_process_1.spawnSync)("reg", ["add", ...args, "/f"], { windowsHide: true });
    }
    catch (e) { }
}
function regDel(key) {
    try {
        (0, child_process_1.spawnSync)("reg", ["delete", key, "/f"], { windowsHide: true });
    }
    catch (e) { }
}
function regImportAsync(lines) {
    return new Promise(res => {
        const tmp = path.join(electron_1.app.getPath("temp"), "dgb-" + Date.now() + ".reg");
        try {
            fs.writeFileSync(tmp, lines.join("\r\n"));
            const p = (0, child_process_1.spawn)("reg", ["import", tmp], { windowsHide: true });
            p.on("close", () => res());
            p.on("error", () => res());
        }
        catch (e) {
            res();
        }
    });
}
function registerAllDefaults() {
    if (process.platform !== "win32")
        return Promise.resolve();
    try {
        electron_1.app.setAsDefaultProtocolClient("https");
        electron_1.app.setAsDefaultProtocolClient("http");
    }
    catch (e) { }
    const exe = process.execPath;
    let backup = {};
    try {
        backup = JSON.parse(fs.readFileSync(ASSOC_BACKUP(), "utf8"));
    }
    catch (e) { }
    const lines = ["Windows Registry Editor Version 5.00", ""];
    FILE_EXT.forEach(ext => {
        if (!(ext in backup))
            backup[ext] = regQueryValue("HKCU\\Software\\Classes\\" + ext);
        const prog = progId(ext);
        const exeEsc = exe.replace(/\\/g, "\\\\");
        lines.push("[HKEY_CURRENT_USER\\Software\\Classes\\" + ext + "]", "@=\"" + prog + "\"", "");
        lines.push("[HKEY_CURRENT_USER\\Software\\Classes\\" + prog + "]", "@=\"大狗叫 " + ext + " 文件\"", "");
        lines.push("[HKEY_CURRENT_USER\\Software\\Classes\\" + prog + "\\DefaultIcon]", "@=\"\\\"" + exeEsc + "\\\",0\"", "");
        lines.push("[HKEY_CURRENT_USER\\Software\\Classes\\" + prog + "\\shell\\open\\command]", "@=\"\\\"" + exeEsc + "\\\" \\\"%1\\\"\"", "");
    });
    try {
        fs.writeFileSync(ASSOC_BACKUP(), JSON.stringify(backup));
    }
    catch (e) { }
    return regImportAsync(lines);
}
function isDefaultRegistered() {
    let ok = electron_1.app.isDefaultProtocolClient("https") && electron_1.app.isDefaultProtocolClient("http");
    if (process.platform === "win32") {
        try {
            const r = (0, child_process_1.spawnSync)("reg", ["query", "HKCU\\Software\\Classes\\.html", "/ve"], { encoding: "utf8", windowsHide: true });
            ok = ok && r.status === 0 && r.stdout.indexOf(progId(".html")) >= 0;
        }
        catch (e) { }
    }
    return ok;
}
function unregisterAllDefaults() {
    const lines = ["Windows Registry Editor Version 5.00", ""];
    if (process.platform === "win32") {
        let backup = {};
        try {
            backup = JSON.parse(fs.readFileSync(ASSOC_BACKUP(), "utf8"));
        }
        catch (e) { }
        FILE_EXT.forEach(ext => {
            lines.push("[-HKEY_CURRENT_USER\\Software\\Classes\\" + progId(ext) + "]", "");
            if (ext in backup) {
                if (backup[ext])
                    lines.push("[HKEY_CURRENT_USER\\Software\\Classes\\" + ext + "]", "@=\"" + backup[ext].replace(/\\/g, "\\\\") + "\"", "");
                else
                    lines.push("[HKEY_CURRENT_USER\\Software\\Classes\\" + ext + "]", "@=-", "");
            }
        });
        const n = electron_1.app.getName();
        lines.push("[-HKEY_CURRENT_USER\\Software\\Classes\\" + n + "]", "");
        ["http", "https"].forEach(s => {
            lines.push("[HKEY_CURRENT_USER\\Software\\Classes\\" + s + "\\OpenWithProgids]", "\"" + n + "\"=-", "");
        });
    }
    return regImportAsync(lines);
}
function zoomActive(delta) {
    const t = activeTab();
    if (!t)
        return;
    t.zoom = delta === 0 ? 1 : Math.max(0.5, Math.min(2.5, t.zoom + delta));
    t.view.webContents.setZoomFactor(t.zoom);
}
function initIpc() {
    electron_1.ipcMain.on("tab:new", (_e, incognito) => { createTab(!!incognito); });
    electron_1.ipcMain.on("tab:close", (_e, id) => { closeTab(id); });
    electron_1.ipcMain.on("tab:activate", (_e, id) => { activateTab(id); });
    electron_1.ipcMain.on("tab:back", () => { goActive(-1); });
    electron_1.ipcMain.on("tab:fwd", () => { goActive(1); });
    electron_1.ipcMain.on("tab:reload", () => { const t = activeTab(); if (t)
        t.view.webContents.reload(); });
    electron_1.ipcMain.on("tab:stop", () => { const t = activeTab(); if (t)
        t.view.webContents.stop(); });
    electron_1.ipcMain.on("tab:home", () => { const t = activeTab(); if (t)
        t.view.webContents.loadURL(ntpUrl(t.incognito)); });
    electron_1.ipcMain.on("zoom:set", (_e, delta) => { zoomActive(delta); });
    electron_1.ipcMain.on("nav:go", (_e, url, type) => {
        const t = activeTab();
        if (!t || !url)
            return;
        if (type === "search")
            searchCount++;
        sendStats();
        accelResolve(url);
        let c = null;
        try {
            c = kernelCheck(url);
        }
        catch (e) { }
        if (c && c.warn && c.reason === "suspicious" && !isSafeHost(c.host || "")) {
            t.view.webContents.loadURL(PROTO + "://browser/warning.html?url=" + encodeURIComponent(url) + "&host=" + encodeURIComponent(c.host || ""));
            return;
        }
        t.view.webContents.loadURL(url);
    });
    electron_1.ipcMain.on("nav:continue", (_e, url) => {
        const t = activeTab();
        if (t && url)
            t.view.webContents.loadURL(url);
    });
    electron_1.ipcMain.on("panel:open", (_e, on) => {
        panelOpen = !!on;
        tabs.forEach(x => x.view.setVisible(!panelOpen && x.id === activeId));
        if (!panelOpen)
            layoutViews();
    });
    electron_1.ipcMain.on("menu:open", () => { toggleMenuWindow(); });
    electron_1.ipcMain.on("menu:resize", (_e, h) => {
        if (!menuWin || menuWin.isDestroyed())
            return;
        const v = Math.round(Number(h));
        if (!(v > 80 && v < 1400))
            return;
        const b = menuWin.getBounds();
        if (b.height !== v)
            menuWin.setBounds({ x: b.x, y: b.y, width: b.width, height: v });
    });
    electron_1.ipcMain.on("menu:close", () => { if (menuWin)
        menuWin.hide(); });
    electron_1.ipcMain.on("menu:item", (_e, act) => {
        if (menuWin)
            menuWin.hide();
        if (act === "newtab")
            createTab(false);
        else if (act === "incognito")
            createTab(true);
        else if (act === "default") {
            registerAllDefaults().then(() => win?.webContents.send("default:state", isDefaultRegistered()));
        }
        else if (act === "leave") {
            unregisterAllDefaults().then(() => win?.webContents.send("default:state", isDefaultRegistered()));
        }
        else if (win)
            win.webContents.send("menu:action", act);
    });
    electron_1.ipcMain.on("tr:progress", (_e, p) => {
        if (!p || typeof p !== "object")
            return;
        if (win && !win.isDestroyed())
            win.webContents.send("tr:progress", p);
    });
    electron_1.ipcMain.handle("tr:batch", async (_e, d) => {
        try {
            const texts = Array.isArray(d && d.texts) ? d.texts.map(x => String(x == null ? "" : x)) : [];
            if (!texts.length)
                return { texts: [], src: "" };
            const r = await trTranslate(texts, (d && d.to) || trCfg.to);
            return r;
        }
        catch (e) {
            return { error: "翻译失败：" + String((e && e.message) || e).slice(0, 120) };
        }
    });
    electron_1.ipcMain.handle("tr:info", () => {
        const t = tabs.find(x => x.id === activeId);
        return { translated: !!(t && trDone[t.id]), busy: trBusy, to: trCfg.to, toName: trLangName(trCfg.to), engine: trCfg.engine };
    });
    electron_1.ipcMain.on("tr:config", (_e, c) => {
        if (!c || typeof c !== "object")
            return;
        if (typeof c.engine === "string" && c.engine)
            trCfg.engine = c.engine;
        if (typeof c.base === "string")
            trCfg.base = c.base;
        if (typeof c.key === "string")
            trCfg.key = c.key;
        if (typeof c.model === "string")
            trCfg.model = c.model;
        if (typeof c.to === "string" && c.to)
            trCfg.to = c.to;
        if (typeof c.autoPrompt === "boolean")
            trCfg.autoPrompt = c.autoPrompt;
        if (Array.isArray(c.skipHosts))
            trCfg.skipHosts = c.skipHosts.map((x) => String(x));
        saveTrCfg();
    });
    electron_1.ipcMain.on("tr:get-config", (ev) => {
        ev.sender.send("tr:config-res", { engine: trCfg.engine, base: trCfg.base, key: trCfg.key, model: trCfg.model, to: trCfg.to, autoPrompt: trCfg.autoPrompt, skipHosts: trCfg.skipHosts.slice() });
    });
    electron_1.ipcMain.on("tr:toggle", () => {
        hideTrPrompt();
        const t = tabs.find(x => x.id === activeId);
        if (t && trDone[t.id]) {
            trRestoreActive();
            return;
        }
        trTranslateActive();
    });
    electron_1.ipcMain.on("tr:run", (_e, to) => {
        hideTrPrompt();
        trTranslateActive(typeof to === "string" && to ? to : undefined);
    });
    electron_1.ipcMain.on("tr:restore", () => { hideTrPrompt(); trRestoreActive(); });
    electron_1.ipcMain.on("tr:close", () => { hideTrPrompt(); });
    electron_1.ipcMain.on("tr:never", () => {
        if (trPromptHost && trCfg.skipHosts.indexOf(trPromptHost) < 0) {
            trCfg.skipHosts.push(trPromptHost);
            saveTrCfg();
            if (win && !win.isDestroyed())
                win.webContents.send("tr:skip-hosts", trCfg.skipHosts.slice());
        }
        hideTrPrompt();
    });
    electron_1.ipcMain.on("ext:list", () => broadcastExtList());
    electron_1.ipcMain.on("ext:pick", () => {
        if (!win)
            return;
        electron_1.dialog.showOpenDialog(win, { title: "选择扩展（目录，或 .crx/.zip 扩展包）", properties: ["openFile", "openDirectory"], filters: [{ name: "扩展", extensions: ["crx", "zip"] }] }).then(res => {
            if (res.canceled || !res.filePaths.length)
                return;
            let src = res.filePaths[0];
            let cleaned = null;
            if (/\.(crx|zip)$/i.test(src)) {
                cleaned = (0, extloader_1.extractExtPackage)(src, electron_1.app.getPath("temp"));
                if (!cleaned) {
                    win.webContents.send("ext:install.result", { ok: false, err: "扩展包解析失败（需 Chrome/Edge 商店的 .crx 或 zip）" });
                    return;
                }
                src = cleaned;
            }
            const r = installExtFrom(src);
            if (cleaned) {
                try {
                    fs.rmSync(cleaned, { recursive: true, force: true });
                }
                catch (e) { }
            }
            win.webContents.send("ext:install.result", r);
        }).catch(() => { });
    });
    electron_1.ipcMain.on("ext:toggle", (_e, id, on) => setExtEnabled(id, !!on));
    electron_1.ipcMain.on("ext:remove", (_e, id) => removeExt(id));
    electron_1.ipcMain.on("ext:open-popup", (_e, id) => openExtPopup(id));
    electron_1.ipcMain.on("ext:api", (ev, msg) => handleExtApi(ev, msg));
    electron_1.ipcMain.on("net:presolve", (_e, host) => { if (accel && host)
        accelOne(String(host).replace(/^https?:\/\//i, "").split(/[/:?#]/)[0].toLowerCase()); });
    electron_1.ipcMain.on("net:presolve-many", (_e, hosts) => {
        if (!accel || !Array.isArray(hosts))
            return;
        accelMany(hosts.map((h) => String(h || "").replace(/^https?:\/\//i, "").split(/[/:?#]/)[0].toLowerCase()).filter(Boolean));
    });
    electron_1.ipcMain.on("page:open", (_e, name) => { if (win && name)
        win.webContents.send("page:open", name); });
    electron_1.ipcMain.on("privacy:config", (_e, cfg) => {
        trackerBlock = !!cfg.trackerBlock;
        httpsOnly = !!cfg.httpsOnly;
        malwareBlock = cfg.malwareBlock !== false;
        adBlock = cfg.adBlock !== false;
        dlScan = cfg.dlScan !== false;
        accel = cfg.accel !== false;
        watch = cfg.watch !== false;
    });
    electron_1.ipcMain.on("privacy:clear", async (_e, opts) => {
        try {
            const ses = electron_1.session.defaultSession;
            if (opts.cookie)
                await ses.clearStorageData();
            if (opts.cache)
                await ses.clearCache();
            await ses.clearAuthCache();
            win?.webContents.send("privacy:cleared");
        }
        catch (e) { }
    });
    electron_1.ipcMain.on("settings:dir", (_e, dir) => { downloadDir = dir || electron_1.app.getPath("downloads"); });
    electron_1.ipcMain.on("dl:add", (_e, url) => { if (url)
        downloadFile(url); });
    electron_1.ipcMain.on("dl:open", (_e, p) => { if (p)
        electron_1.shell.openPath(p).catch(() => { }); });
    electron_1.ipcMain.on("dl:show", (_e, p) => { if (p)
        electron_1.shell.showItemInFolder(p); });
    electron_1.ipcMain.on("proxy:get", (ev) => { ev.sender.send("proxy:res", { mode: proxyMode, host: proxyHost }); });
    electron_1.ipcMain.on("proxy:set", (_e, c) => {
        proxyMode = c && (c.mode === "system" || c.mode === "custom") ? c.mode : "off";
        proxyHost = c ? String(c.host || "").replace(/^https?:\/\//i, "").trim() : "";
        try {
            const f = path.join(electron_1.app.getPath("userData"), "settings.json");
            let cfg = {};
            try {
                cfg = JSON.parse(fs.readFileSync(f, "utf8"));
            }
            catch (e2) { }
            cfg.proxyMode = proxyMode;
            cfg.proxyHost = proxyHost;
            fs.writeFileSync(f, JSON.stringify(cfg));
        }
        catch (e2) { }
        applyProxy();
    });
    electron_1.ipcMain.on("dl:dismiss", () => { if (dlCount > 0)
        dlCount--; setTimeout(() => layoutDlView(), 60); });
    electron_1.ipcMain.on("watch:form", (_e, m) => {
        win?.webContents.send("toast", "注意：页面 " + (m && m.from ? m.from : "未知") + " 正把表单数据提交到 " + (m && m.to ? m.to : "未知") + "，请核对后再填写");
    });
    electron_1.ipcMain.on("watch:miner", (_e, m) => {
        win?.webContents.send("toast", "警告：检测到挖矿脚本（" + (m && m.host ? m.host : "未知站点") + "），正在后台耗用 CPU。建议关闭该页面");
    });
    electron_1.ipcMain.on("win:open", (_e, url) => { if (url)
        electron_1.shell.openExternal(url); });
    electron_1.ipcMain.on("default:check", () => {
        win?.webContents.send("default:state", isDefaultRegistered());
    });
    electron_1.ipcMain.on("default:set", () => {
        registerAllDefaults().then(() => win?.webContents.send("default:state", isDefaultRegistered()));
    });
    electron_1.ipcMain.on("default:leave", () => {
        unregisterAllDefaults().then(() => win?.webContents.send("default:state", isDefaultRegistered()));
    });
    electron_1.ipcMain.on("stats:get", () => { sendStats(); });
}
function startupTarget() {
    const args = process.argv.slice(1);
    for (const a of args) {
        if (/^https?:\/\//i.test(a))
            return a;
        if (/\.(html?|css|js|ts|txt|md|json)$/i.test(a)) {
            try {
                if (fs.existsSync(a))
                    return (0, url_1.pathToFileURL)(path.resolve(a)).toString();
            }
            catch (e) { }
        }
    }
    return null;
}
function createWindow() {
    win = new electron_1.BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 820,
        minHeight: 580,
        title: "大狗叫浏览器",
        backgroundColor: "#17181c",
        icon: path.join(__dirname, "icon.ico"),
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            preload: path.join(__dirname, "renderer", "preload.js"),
        },
    });
    win.loadURL(PROTO + "://browser/shell.html");
    setupContextMenu(win.webContents);
    win.on("resize", () => layoutViews());
    win.on("closed", () => { win = null; });
    setupDlView();
    const st = startupTarget();
    if (st) {
        try {
            createTab(false, st);
        }
        catch (e) { }
    }
    if (process.env.DGB_SELFTEST15) {
        setTimeout(async () => {
            try {
                const t = createTab(false, PROTO + "://browser/shell.html#extensions");
                await new Promise(r => setTimeout(r, 1800));
                const r = await t.view.webContents.executeJavaScript("({install:!!document.getElementById('btn-ext-install'),sec:!!document.getElementById('ps-extensions')})").catch(() => ({}));
                console.log("SELFTEST15:", JSON.stringify(r));
                console.log("SELFTEST15 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST15 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 1800);
    }
    if (process.env.DGB_SELFTEST11) {
        setTimeout(async () => {
            try {
                await new Promise(r => setTimeout(r, 3000));
                const a = tabs.find(t => t.url.indexOf("a.html") >= 0);
                if (!a) {
                    console.log("SELFTEST11 ERR no page");
                    electron_1.app.exit(1);
                    return;
                }
                await a.view.webContents.executeJavaScript("document.getElementById('lnk').click()");
                await new Promise(r => setTimeout(r, 2500));
                console.log("SELFTEST11 tabs:", JSON.stringify(tabs.map(t => t.url)));
                const b = tabs.find(t => t.url.indexOf("b.html") >= 0);
                const r = b ? await b.view.webContents.executeJavaScript("({title:document.title,text:document.body?document.body.textContent:''})").catch(() => ({})) : null;
                console.log("SELFTEST11 newtab:", JSON.stringify(b ? b.url : ""));
                console.log("SELFTEST11 page:", JSON.stringify(r));
                console.log("SELFTEST11 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST11 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
    if (process.env.DGB_SELFTEST9) {
        setTimeout(async () => {
            try {
                console.log("SELFTEST9 argv:", JSON.stringify(process.argv.slice(1)));
                console.log("SELFTEST9 target:", JSON.stringify(startupTarget()));
                await new Promise(r => setTimeout(r, 2500));
                const fileTab = tabs.find(t => t.url.indexOf("file://") === 0);
                console.log("SELFTEST9 url:", JSON.stringify(fileTab ? fileTab.url : ""));
                const r = fileTab ? await fileTab.view.webContents.executeJavaScript("({title:document.title,text:document.getElementById('t')?document.getElementById('t').textContent:''})").catch(() => ({})) : {};
                console.log("SELFTEST9 page:", JSON.stringify(r));
                console.log("SELFTEST9 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST9 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
    if (process.env.DGB_SELFTEST) {
        setTimeout(async () => {
            try {
                const img = await win.webContents.capturePage();
                fs.writeFileSync("/tmp/dgb_shell.png", img.toPNG());
                const r = await win.webContents.executeJavaScript("({tabs:document.querySelectorAll('.tab').length,hasAddr:!!document.querySelector('#address-input'),hasMenu:!!document.querySelector('#btn-menu'),theme:document.documentElement.dataset.theme})");
                console.log("SELFTEST shell:", JSON.stringify(r));
                createTab(false);
                const t1 = activeTab();
                await new Promise(res => setTimeout(res, 1600));
                const img2 = await t1.view.webContents.capturePage();
                fs.writeFileSync("/tmp/dgb_ntp.png", img2.toPNG());
                const r2 = await t1.view.webContents.executeJavaScript("({time:!!document.querySelector('#time'),scs:document.querySelectorAll('.sc').length,q:!!document.querySelector('#q'),inc:document.getElementById('inc-badge')?document.getElementById('inc-badge').hidden:true})");
                console.log("SELFTEST ntp:", JSON.stringify(r2));
                console.log("SELFTEST DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 4500);
    }
    if (process.env.DGB_SELFTEST5) {
        setTimeout(async () => {
            try {
                await win.webContents.executeJavaScript("window.dgb.send('tab:new',false)");
                await new Promise(r => setTimeout(r, 1200));
                const r1 = await win.webContents.executeJavaScript("({adds:document.querySelectorAll('#tab-add').length,tabs:document.querySelectorAll('.tab').length})");
                console.log("SELFTEST5 tabs:", JSON.stringify(r1));
                await win.webContents.executeJavaScript("document.getElementById('btn-menu').click()");
                await new Promise(r => setTimeout(r, 400));
                const r2 = await win.webContents.executeJavaScript("({menu:document.getElementById('menu-popup').classList.contains('open'),cleardata:!!document.querySelector('[data-act=cleardata]')})");
                console.log("SELFTEST5 menu:", JSON.stringify(r2));
                const img2 = await win.webContents.capturePage();
                fs.writeFileSync("/tmp/dgb_menu.png", img2.toPNG());
                await win.webContents.executeJavaScript("document.getElementById('btn-menu').click()");
                await new Promise(r => setTimeout(r, 400));
                await win.webContents.executeJavaScript("openPage('privacy')");
                await new Promise(r => setTimeout(r, 600));
                const r3 = await win.webContents.executeJavaScript("({mal:!!document.getElementById('sw-malware'),ad:!!document.getElementById('sw-adblock'),dl:!!document.getElementById('sw-dlscan'),cl:document.querySelectorAll('.clear-item').length,open:document.getElementById('page-privacy').classList.contains('open')})");
                console.log("SELFTEST5 privacy:", JSON.stringify(r3));
                const t = activeTab();
                try {
                    await t.view.webContents.loadURL("https://securepubads.g.doubleclick.net/");
                }
                catch (e) { }
                await new Promise(r => setTimeout(r, 2500));
                console.log("SELFTEST5 blocked:", JSON.stringify(blockedList.slice(0, 2)));
                await win.webContents.executeJavaScript("window.dgb.send('privacy:clear',{cache:true,cookie:true})");
                await new Promise(r => setTimeout(r, 1200));
                console.log("SELFTEST5 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST5 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
    if (process.env.DGB_SELFTEST8) {
        setTimeout(async () => {
            try {
                console.log("SELFTEST8 exts:", JSON.stringify(exts.map(e => ({ id: e.id, name: e.name, enabled: e.enabled }))));
                const t = activeTab();
                try {
                    await t.view.webContents.loadURL("https://www.baidu.com");
                }
                catch (e) { }
                await new Promise(r => setTimeout(r, 6000));
                const u = t.view.webContents.getURL();
                console.log("SELFTEST8 url:", JSON.stringify(u));
                console.log("SELFTEST8 match:", JSON.stringify(exts.map(e => ({ id: e.id, m: extMatchUrl(e, u) }))));
                injectContentScripts(t.id, u);
                await new Promise(r => setTimeout(r, 900));
                const r1 = await t.view.webContents.executeJavaScript("({dark:!!(document.documentElement.style.filter),tag:!!(document.body&&document.body.textContent.indexOf('暗色护眼已启用')>=0)})").catch(() => ({}));
                console.log("SELFTEST8 inject:", JSON.stringify(r1));
                await t.view.webContents.executeJavaScript("chrome.storage.local.set({t:7},function(){});chrome.storage.local.get('t',function(v){window.__t=v.t;})").catch(() => { });
                await new Promise(r => setTimeout(r, 800));
                const r2 = await t.view.webContents.executeJavaScript("({val:window.__t})").catch(() => ({}));
                console.log("SELFTEST8 storage:", JSON.stringify(r2));
                console.log("SELFTEST8 ui:", JSON.stringify(exts.map(e => e.name)));
                console.log("SELFTEST8 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST8 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
    if (process.env.DGB_SELFTEST7) {
        setTimeout(async () => {
            try {
                const t = activeTab();
                try {
                    await t.view.webContents.loadURL("https://www.baidu.com");
                }
                catch (e) { }
                await new Promise(r => setTimeout(r, 5000));
                console.log("SELFTEST7 page:", JSON.stringify({ title: t.title.slice(0, 20), url: t.url.slice(0, 40) }));
                await win.webContents.executeJavaScript("window.dgb.send('menu:open')");
                await new Promise(r => setTimeout(r, 900));
                console.log("SELFTEST7 menu:", JSON.stringify({ visible: !!(menuWin && menuWin.isVisible()), vb: menuWin ? menuWin.getBounds() : null, view: t.view.getBounds() }));
                const img = await win.webContents.capturePage();
                fs.writeFileSync("/tmp/dgb_menu3.png", img.toPNG());
                if (menuWin) {
                    const imgm = await menuWin.webContents.capturePage();
                    fs.writeFileSync("/tmp/dgb_menuw.png", imgm.toPNG());
                }
                await win.webContents.executeJavaScript("window.dgb.send('menu:close')");
                await new Promise(r => setTimeout(r, 400));
                console.log("SELFTEST7 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST7 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
    if (process.env.DGB_SELFTEST6) {
        setTimeout(async () => {
            try {
                await win.webContents.executeJavaScript("K.setSettings({ searchEngine: 'baidu', accent: '#e11d48' }); window.dgb.send('tab:new', false)");
                await new Promise(r => setTimeout(r, 2200));
                const t = activeTab();
                const r0 = await t.view.webContents.executeJavaScript("({eng:document.getElementById('engine').textContent,accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),go:getComputedStyle(document.getElementById('go')).backgroundColor})");
                console.log("SELFTEST6 ntp:", JSON.stringify(r0));
                await win.webContents.executeJavaScript("document.getElementById('btn-menu').click()");
                await new Promise(r => setTimeout(r, 500));
                const vb = activeTab().view.getBounds();
                const menuOpen = await win.webContents.executeJavaScript("document.getElementById('menu-popup').classList.contains('open')");
                console.log("SELFTEST6 menuView:", JSON.stringify({ menu: menuOpen, vb }));
                const img = await win.webContents.capturePage();
                fs.writeFileSync("/tmp/dgb_menu2.png", img.toPNG());
                await win.webContents.executeJavaScript("document.getElementById('btn-menu').click()");
                await new Promise(r => setTimeout(r, 300));
                const r2 = await win.webContents.executeJavaScript("({leave:document.getElementById('mi-leave').hidden,def:document.getElementById('mi-default').hidden,leaveBtn:!!document.getElementById('btn-default-leave'),accel:!!document.getElementById('sw-accel'),watch:!!document.getElementById('sw-watch')})");
                console.log("SELFTEST6 ui:", JSON.stringify(r2));
                await win.webContents.executeJavaScript("window.dgb.send('default:leave')");
                await new Promise(r => setTimeout(r, 1200));
                console.log("SELFTEST6 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST6 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
    if (process.env.DGB_SELFTEST4) {
        setTimeout(async () => {
            try {
                const r0 = await win.webContents.executeJavaScript("({top:getComputedStyle(document.querySelector('.page')).top,open1:document.getElementById('page-settings').classList.contains('open')})");
                console.log("SELFTEST4 pageTop:", JSON.stringify(r0));
                createTab(false);
                const t = activeTab();
                await new Promise(r => setTimeout(r, 4000));
                const r1 = await t.view.webContents.executeJavaScript("({favs:document.querySelectorAll('.favimg').length,loaded:document.querySelectorAll('.img-on').length,scs:document.querySelectorAll('.sc').length})");
                console.log("SELFTEST4 ntpFav:", JSON.stringify(r1));
                const img = await t.view.webContents.capturePage();
                fs.writeFileSync("/tmp/dgb_ntp2.png", img.toPNG());
                await win.webContents.executeJavaScript("go('https://alipay-verify.example.com/login')");
                await new Promise(r => setTimeout(r, 2500));
                const t2 = activeTab();
                console.log("SELFTEST4 warn:", JSON.stringify({ url: t2.url.slice(0, 70) }));
                await win.webContents.executeJavaScript("window.dgb.send('page:open','downloads')");
                await new Promise(r => setTimeout(r, 500));
                const r2 = await win.webContents.executeJavaScript("({dlOpen:document.getElementById('page-downloads').classList.contains('open')})");
                console.log("SELFTEST4 pageOpen:", JSON.stringify(r2));
                await win.webContents.downloadURL("https://www.baidu.com");
                await new Promise(r => setTimeout(r, 3000));
                const r3 = await win.webContents.executeJavaScript("({cards:document.getElementById('dl-pop').children.length,status:document.querySelector('#dl-pop .dl-st')?document.querySelector('#dl-pop .dl-st').textContent:''})");
                console.log("SELFTEST4 dlpop:", JSON.stringify(r3));
                console.log("SELFTEST4 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST4 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
    if (process.env.DGB_SELFTEST3) {
        setTimeout(async () => {
            try {
                await win.webContents.executeJavaScript("openPage('settings')");
                await new Promise(r => setTimeout(r, 500));
                const r1 = await win.webContents.executeJavaScript("({sn:document.querySelectorAll('.settings-nav .sn').length,se:document.querySelectorAll('.engine-item').length,ps:document.querySelectorAll('.settings-main .panel-sec.active').length,placeholder:document.getElementById('address-input').placeholder,ver:document.getElementById('about-ver').textContent,proxy:!!document.getElementById('sel-proxy'),proxymode:document.getElementById('sel-proxy')?document.getElementById('sel-proxy').value:''})");
                console.log("SELFTEST3 settings:", JSON.stringify(r1));
                const r2 = await win.webContents.executeJavaScript("({h:typeof toggleMenu,hb:!!document.getElementById('btn-menu')})");
                console.log("SELFTEST3 menu:", JSON.stringify(r2));
                const img = await win.webContents.capturePage();
                fs.writeFileSync("/tmp/dgb_settings.png", img.toPNG());
                console.log("SELFTEST3 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST3 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 5000);
    }
    if (process.env.DGB_SELFTEST2) {
        setTimeout(async () => {
            try {
                const t = activeTab();
                try {
                    await t.view.webContents.loadURL("https://www.baidu.com");
                    await new Promise(r => setTimeout(r, 6000));
                    console.log("SELFTEST2 baidu:", JSON.stringify({ title: t.title, url: t.url.slice(0, 48) }));
                }
                catch (e) {
                    console.log("SELFTEST2 baidu ERR", e.message);
                }
                const blBefore = blockedList.length;
                try {
                    await t.view.webContents.loadURL("https://securepubads.g.doubleclick.net/");
                }
                catch (e) { }
                await new Promise(r => setTimeout(r, 4000));
                try {
                    const img3 = await t.view.webContents.capturePage();
                    fs.writeFileSync("/tmp/dgb_blocked.png", img3.toPNG());
                }
                catch (e) { }
                console.log("SELFTEST2 blocked:", JSON.stringify({ url: t.url, title: t.title, newBlocks: blockedList.length - blBefore }));
                const dir = downloadDir || electron_1.app.getPath("downloads");
                const before = fs.readdirSync(dir).length;
                await downloadFile("https://www.baidu.com");
                const files = fs.readdirSync(dir);
                console.log("SELFTEST2 dl:", JSON.stringify({ before, after: files.length, last: files.slice(-2) }));
                console.log("SELFTEST2 DONE");
                electron_1.app.exit(0);
            }
            catch (e) {
                console.log("SELFTEST2 ERR", e.message);
                electron_1.app.exit(1);
            }
        }, 3500);
    }
}
function appProtoHandler(req) {
    const u = new URL(req.url);
    let p = u.pathname === "/" ? "/shell.html" : u.pathname;
    p = path.basename(p);
    if (p === "kernel.js" && !kernelReady)
        loadTrackers();
    return electron_1.net.fetch((0, url_1.pathToFileURL)(path.join(__dirname, "renderer", p)).toString());
}
const protoSessions = new Set();
function bindProto(ses) {
    if (!ses || protoSessions.has(ses))
        return;
    protoSessions.add(ses);
    try {
        ses.protocol.handle(PROTO, appProtoHandler);
    }
    catch (e) { }
}
const errLogPath = () => path.join(electron_1.app.getPath("userData"), "errors.log");
function logErr(tag, e) {
    try {
        const line = "[" + new Date().toISOString() + "] " + tag + " " + String((e && e.stack) || e) + "\n";
        fs.appendFileSync(errLogPath(), line);
    }
    catch (err) { }
    console.error(tag, e);
}
process.on("uncaughtException", (e) => { logErr("uncaughtException", e); });
process.on("unhandledRejection", (e) => { logErr("unhandledRejection", e); });
electron_1.protocol.registerSchemesAsPrivileged([
    { scheme: PROTO, privileges: { standard: true, secure: true, supportFetchAPI: true, bypassCSP: false } },
]);
electron_1.app.whenReady().then(() => {
    loadTrackers();
    loadAllExtensions();
    loadProxy();
    loadTrCfg();
    applyProxy();
    setupPageDownloads();
    electron_1.protocol.handle(PROTO, appProtoHandler);
    electron_1.Menu.setApplicationMenu(null);
    createWindow();
    initIpc();
    electron_1.app.on("activate", () => { if (electron_1.BrowserWindow.getAllWindows().length === 0)
        createWindow(); });
});
electron_1.app.on("window-all-closed", () => { if (process.platform !== "darwin")
    electron_1.app.quit(); });
