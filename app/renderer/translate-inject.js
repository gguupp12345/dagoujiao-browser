(function () {
  if (window.__dgjTr && window.__dgjTr.v === 5) return "ok";

  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CODE: 1, PRE: 1, SVG: 1, CANVAS: 1, IFRAME: 1, INPUT: 1, SELECT: 1, OPTION: 1, TITLE: 1, KBD: 1, SAMP: 1 };
  var BLOCK = { P: 1, LI: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, TD: 1, TH: 1, DD: 1, DT: 1, BLOCKQUOTE: 1, FIGCAPTION: 1, SUMMARY: 1, DIV: 1, SECTION: 1, ARTICLE: 1, MAIN: 1, HEADER: 1, FOOTER: 1, NAV: 1, ASIDE: 1, ADDRESS: 1, LABEL: 1 };
  var MAX_CHARS = 2000;
  var MAX_ITEMS = 16;
  var LANES = 3;

  var pairs = [];
  var done = new WeakSet();
  var obs = null;
  var timer = 0;
  var running = false;
  var token = 0;
  var target = "";

  function hasLetters(s) {
    return /[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0370-\u03FF\u3040-\u30FF\uAC00-\uD7AF\u0600-\u06FF\u0E00-\u0E7F]/.test(s);
  }

  function cjkRatio(s) {
    var m = s.match(/[\u4e00-\u9fa5]/g);
    var n = s.replace(/\s/g, "").length;
    return n ? (m ? m.length : 0) / n : 0;
  }

  function isSkipped(node) {
    var p = node.parentElement;
    while (p) {
      if (SKIP[p.tagName]) return true;
      if (p.isContentEditable) return true;
      if (p.hasAttribute && p.hasAttribute("contenteditable") && p.getAttribute("contenteditable") !== "false") return true;
      p = p.parentElement;
    }
    return false;
  }

  function blockOf(node) {
    var p = node.parentElement;
    while (p && p !== document.body) {
      if (BLOCK[p.tagName]) return p;
      p = p.parentElement;
    }
    return node.parentElement || document.body;
  }

  function wanted(node) {
    var v = node.nodeValue;
    if (!v || !v.trim() || v.trim().length < 2) return false;
    if (done.has(node)) return false;
    if (!hasLetters(v) && cjkRatio(v) === 0) return false;
    if (target && target.indexOf("zh") === 0 && cjkRatio(v) > 0.5) return false;
    if (isSkipped(node)) return false;
    return true;
  }

  function collectItems() {
    if (!document.body) return [];
    var nodes = [];
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    var n;
    while ((n = w.nextNode())) { if (wanted(n)) nodes.push(n); }
    if (!nodes.length) return [];
    var map = [];
    var index = new Map();
    for (var i = 0; i < nodes.length; i++) {
      var b = blockOf(nodes[i]);
      var g = index.get(b);
      if (!g) { g = { block: b, nodes: [] }; index.set(b, g); map.push(g); }
      g.nodes.push(nodes[i]);
    }
    var out = [];
    for (var k = 0; k < map.length; k++) {
      var it = map[k];
      if (it.nodes.length > 4) {
        for (var q = 0; q < it.nodes.length; q++) {
          var one = it.nodes[q];
          var t1 = one.nodeValue.trim();
          if (t1) out.push({ nodes: [one], text: t1, top: it.block.getBoundingClientRect ? it.block.getBoundingClientRect().top : 0 });
        }
        continue;
      }
      var text = it.nodes.length === 1 ? it.nodes[0].nodeValue.trim() : it.nodes.map(function (x) { return x.nodeValue.trim(); }).join("\n");
      if (!text) continue;
      out.push({ nodes: it.nodes, text: text, top: it.block.getBoundingClientRect ? it.block.getBoundingClientRect().top : 0 });
    }
    out.sort(function (a, b) { return a.top - b.top; });
    return out;
  }

  function replaceText(node, text) {
    var orig = node.__dgjOrig;
    if (typeof orig !== "string") { orig = node.nodeValue; node.__dgjOrig = orig; pairs.push({ n: node, o: orig }); }
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(orig);
    node.nodeValue = (m ? m[1] : "") + text + (m ? m[3] : "");
    done.add(node);
  }

  function fill(item, translated) {
    var nodes = item.nodes;
    var text = String(translated == null ? "" : translated);
    if (!nodes.length) return;
    if (nodes.length === 1) { replaceText(nodes[0], text.replace(/\n+/g, " ")); return; }
    var lines = text.split("\n");
    if (lines.length === nodes.length) {
      for (var i = 0; i < nodes.length; i++) replaceText(nodes[i], lines[i]);
      return;
    }
    var flat = text.replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
    var origs = nodes.map(function (n) { return String(n.__dgjOrig != null ? n.__dgjOrig : n.nodeValue).trim(); });
    var total = 0;
    for (var q = 0; q < origs.length; q++) total += origs[q].length;
    if (!total) total = flat.length;
    var pos = 0;
    for (var k = 0; k < nodes.length; k++) {
      if (k === nodes.length - 1) { replaceText(nodes[k], flat.slice(pos)); break; }
      var want = Math.max(1, Math.round(flat.length * origs[k].length / total));
      var cut = pos + want;
      if (cut > flat.length) cut = flat.length;
      var sp = flat.indexOf(" ", cut);
      if (sp > pos && sp - cut <= 14) cut = sp + 1;
      if (cut <= pos) cut = Math.min(pos + 1, flat.length);
      replaceText(nodes[k], flat.slice(pos, cut).trim());
      pos = cut;
    }
  }

  function batches(items) {
    var out = [], cur = [], len = 0;
    for (var i = 0; i < items.length; i++) {
      var t = items[i].text;
      if (cur.length && (len + t.length > MAX_CHARS || cur.length >= MAX_ITEMS)) { out.push(cur); cur = []; len = 0; }
      cur.push(items[i]);
      len += t.length + 1;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  function send(batch, to, tk) {
    var texts = batch.map(function (x) { return x.text; });
    return window.dgb.invoke("tr:batch", { texts: texts, to: to }).then(function (res) {
      if (tk !== token) return 0;
      if (!res || !res.texts || res.texts.length !== batch.length) throw new Error((res && res.error) || "翻译返回异常");
      var n = 0;
      for (var i = 0; i < batch.length; i++) {
        if (batch[i].nodes[0] && batch[i].nodes[0].isConnected) { fill(batch[i], res.texts[i]); n++; }
      }
      return n;
    });
  }

  function prog(p) {
    try { if (window.dgb && window.dgb.send) window.dgb.send("tr:progress", p); } catch (e) { }
  }

  function runAll(items, to, tk) {
    var list = batches(items);
    var stats = { total: items.length, done: 0, failed: 0 };
    var cursor = 0;
    var firstError = "";
    function lane() {
      if (cursor >= list.length) return Promise.resolve();
      var b = list[cursor++];
      return send(b, to, tk).then(function (n) {
        stats.done += n;
        prog({ state: "run", done: stats.done, total: stats.total });
      }).catch(function (e) {
        stats.failed += b.length;
        if (!firstError) firstError = String((e && e.message) || e);
      }).then(lane);
    }
    var lanes = [];
    for (var i = 0; i < Math.min(LANES, list.length); i++) lanes.push(lane());
    return Promise.all(lanes).then(function () {
      if (stats.done === 0 && stats.failed > 0) { prog({ state: "hide" }); throw new Error(firstError || "翻译失败"); }
      prog({ state: "done", text: "已翻译 " + stats.done + " 段" + (stats.failed ? "，" + stats.failed + " 段失败" : "") });
      return stats;
    });
  }

  function watch() {
    if (obs || !document.body) return;
    obs = new MutationObserver(function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = 0;
        if (running || !target) return;
        var fresh = collectItems();
        if (!fresh.length) return;
        running = true;
        var tk = token;
        runAll(fresh, target, tk).catch(function () { }).then(function () { running = false; });
      }, 500);
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  window.__dgjTr = {
    v: 5,
    run: function (to) {
      target = String(to || "zh-CN");
      if (!window.dgb || !window.dgb.invoke) return Promise.resolve({ ok: false, error: "翻译通道不可用" });
      if (running) return Promise.resolve({ ok: true, total: 0, done: 0, failed: 0, busy: true });
      var items = collectItems();
      if (!items.length) { watch(); prog({ state: "hide" }); return Promise.resolve({ ok: true, total: 0, done: 0, failed: 0 }); }
      token++;
      var tk = token;
      running = true;
      prog({ state: "run", done: 0, total: items.length });
      return runAll(items, target, tk).then(function (r) {
        running = false;
        if (tk !== token) return { ok: true, total: r.total, done: r.done, failed: r.failed, cancelled: true };
        watch();
        return { ok: true, total: r.total, done: r.done, failed: r.failed };
      }, function (e) {
        running = false;
        throw e;
      });
    },
    restore: function () {
      token++;
      running = false;
      if (obs) { obs.disconnect(); obs = null; }
      if (timer) { clearTimeout(timer); timer = 0; }
      var n = 0;
      for (var i = 0; i < pairs.length; i++) {
        var p = pairs[i];
        if (p.n && p.n.isConnected) { p.n.__dgjOrig = null; p.n.nodeValue = p.o; n++; }
      }
      pairs = [];
      done = new WeakSet();
      target = "";
      return { ok: true, restored: n };
    },
    state: function () { return { pairs: pairs.length, target: target }; }
  };
  return "ok";
})();
