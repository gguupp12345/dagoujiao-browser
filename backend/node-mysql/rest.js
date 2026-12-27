const express = require("express");
const { pool, COLUMNS } = require("./db");
const { sendMail } = require("./mail");
const { verifyToken, signToken } = require("./auth-token");
const router = express.Router();

// 从请求头解析登录身份；未登录返回 null
function authenticate(req) {
  return verifyToken(req.headers["x-user-token"]);
}

// 异步路由包装：把异常交给 express 错误中间件
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function safeCol(table, col) {
  return COLUMNS[table].includes(col) ? col : null;
}

// 各表允许客户端写入的列；系统生成列（归属、统计、状态、时间戳）不在此列，由服务端强制或禁止
const WRITABLE = {
  store_users: ["username", "pass", "email"],
  extensions: ["name", "name_en", "category", "description", "version", "icon_url", "crx_url"],
  reviews: ["extension_id", "rating", "content"],
  downloads: ["extension_id"]
};
// 审核员 PATCH 扩展时仅可修改这些列，禁止改动归属、统计、名称等
const PATCHABLE_EXT = ["status", "reject_reason", "dev_feedback"];

// 回算某扩展的下载数与平均评分，写回扩展表
async function recountDownloads(extId) {
  const [r] = await pool.query("SELECT COUNT(*) AS n FROM downloads WHERE extension_id=?", [extId]);
  await pool.query("UPDATE extensions SET download_count=? WHERE id=?", [r[0].n, extId]);
}
async function recountRating(extId) {
  const [r] = await pool.query("SELECT AVG(rating) AS avg FROM reviews WHERE extension_id=?", [extId]);
  const avg = r[0].avg != null ? Number(Number(r[0].avg).toFixed(1)) : 0;
  await pool.query("UPDATE extensions SET avg_rating=? WHERE id=?", [avg, extId]);
}

// 解析过滤条件：col=eq.value，以及 or=(col.eq.a,col.eq.b)
function buildWhere(table, query) {
  const where = [];
  const params = [];
  const skip = ["select", "order", "apikey", "or"];

  for (const [k, v] of Object.entries(query)) {
    if (skip.includes(k)) continue;
    const col = safeCol(table, k);
    if (!col) continue;
    const val = typeof v === "string" && v.startsWith("eq.") ? v.slice(3) : v;
    where.push(`${col} = ?`);
    params.push(val);
  }

  if (query.or) {
    const inner = String(query.or).replace(/^\(|\)$/g, "");
    const ors = [];
    for (const part of inner.split(",")) {
      const m = part.match(/^(\w+)\.eq\.(.+)$/);
      if (!m) continue;
      const col = safeCol(table, m[1]);
      if (col) { ors.push(`${col} = ?`); params.push(m[2]); }
    }
    if (ors.length) where.push("(" + ors.join(" OR ") + ")");
  }

  return { where: where.length ? "WHERE " + where.join(" AND ") : "", params };
}

// 解析 select：列清单 + 是否联表取 store_users(username)
function parseSelect(table, select) {
  let cols = COLUMNS[table].slice();
  let joinUser = false;
  if (select && select !== "*") {
    const picked = [];
    for (const p of String(select).split(",")) {
      const t = p.match(/^store_users\((\w+)\)$/);
      if (t) { if (table === "reviews") joinUser = true; continue; }
      const c = safeCol(table, p.trim());
      if (c) picked.push(c);
    }
    if (picked.length) cols = picked;
  }
  return { cols, joinUser };
}

// 查询列表
router.get("/:table", wrap(async (req, res) => {
  const table = req.params.table;
  if (!COLUMNS[table]) return res.status(404).json({ message: "not found" });

  const { cols, joinUser } = parseSelect(table, req.query.select);
  const { where, params } = buildWhere(table, req.query);

  let sql = `SELECT ${cols.map((c) => `${table}.${c}`).join(",")}`;
  if (joinUser) sql += `, store_users.username AS su_username`;
  sql += ` FROM ${table}`;
  if (joinUser) sql += ` LEFT JOIN store_users ON ${table}.user_id = store_users.id`;
  sql += ` ${where}`;

  if (req.query.order) {
    const [col, dir] = String(req.query.order).split(".");
    if (safeCol(table, col)) sql += ` ORDER BY ${col} ${dir === "asc" ? "ASC" : "DESC"}`;
  }

  const [rows] = await pool.query(sql, params);
  if (table === "extensions" && rows.length) {
    const ids = rows.map((r) => r.id);
    const [cnt] = await pool.query(
      `SELECT extension_id, COUNT(*) AS n FROM reviews WHERE extension_id IN (${ids.map(() => "?").join(",")}) GROUP BY extension_id`,
      ids
    );
    const map = Object.fromEntries(cnt.map((c) => [c.extension_id, c.n]));
    rows.forEach((r) => { r.review_count = map[r.id] || 0; });
  }
  const out = rows.map((r) => {
    if (joinUser) { r.store_users = { username: r.su_username }; delete r.su_username; }
    if (table === "store_users") { delete r.pass; delete r.verify_code; delete r.verify_expire; }
    return r;
  });
  res.json(out);
}));

// 插入（返回插入行，对齐 Prefer: return=representation）
router.post("/:table", wrap(async (req, res) => {
  const table = req.params.table;
  if (!COLUMNS[table]) return res.status(404).json({ message: "not found" });

  const body = req.body || {};

  // 鉴权：注册账号（store_users）公开；其余写操作必须登录，身份以 token 为准
  let user = null;
  if (table !== "store_users") {
    user = authenticate(req);
    if (!user) return res.status(401).json({ message: "未登录或登录已过期" });
  }
  // 注册强制为普通用户，拒绝前端自报 reviewer/developer 提权
  if (table === "store_users") body.role = "user";
  // 强制归属当前登录用户，忽略前端自报的 id，防止冒充
  if (table === "extensions") body.author_id = user.id;
  if (table === "reviews" || table === "downloads") body.user_id = user.id;

  // 仅取白名单可写列；系统生成列（状态、统计、时间戳、归属等）一律不接受前端写入
  const fields = Object.keys(body).filter((k) => WRITABLE[table].includes(k));

  if (table === "reviews") {
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: "评分需为 1-5 的整数" });
    }
    body.rating = rating;
  }

  // 下载记录：同一用户对同一扩展只记一次，避免计数虚增
  if (table === "downloads") {
    const [exist] = await pool.query(
      "SELECT id FROM downloads WHERE user_id=? AND extension_id=?",
      [user.id, body.extension_id]
    );
    if (exist.length) {
      await recountDownloads(body.extension_id);
      return res.json(exist[0]);
    }
  }

  // 评论：同一用户对同一扩展只保留一条，重复提交改为更新原评论
  if (table === "reviews") {
    const [exist] = await pool.query(
      "SELECT id FROM reviews WHERE user_id=? AND extension_id=?",
      [user.id, body.extension_id]
    );
    if (exist.length) {
      await pool.query("UPDATE reviews SET rating=?, content=? WHERE id=?", [
        body.rating, body.content, exist[0].id
      ]);
      await recountRating(body.extension_id);
      const [rows] = await pool.query("SELECT * FROM reviews WHERE id=?", [exist[0].id]);
      return res.status(200).json(rows[0] || exist[0]);
    }
  }

  if (!fields.length) return res.status(400).json({ message: "no valid fields" });

  const place = fields.map(() => "?").join(",");
  const values = fields.map((f) => body[f]);
  const [r] = await pool.query(
    `INSERT INTO ${table} (${fields.join(",")}) VALUES (${place})`, values
  );

  if (table === "downloads") await recountDownloads(body.extension_id);
  if (table === "reviews") await recountRating(body.extension_id);

  const [rows] = await pool.query(`SELECT * FROM ${table} WHERE id = ?`, [r.insertId]);
  const row = rows[0] || { id: r.insertId };

  // 注册成功即签发 token，客户端无需再调登录接口
  if (table === "store_users") {
    row.token = signToken({ id: row.id, username: row.username, role: row.role });
    delete row.pass;
    delete row.verify_code;
    delete row.verify_expire;
  }
  res.status(201).json(row);
}));

// 更新：?id=eq.<id>。仅扩展审核状态可由审核员修改，其余表禁止通用 PATCH
router.patch("/:table", wrap(async (req, res) => {
  const table = req.params.table;
  if (!COLUMNS[table]) return res.status(404).json({ message: "not found" });
  if (table !== "extensions") return res.status(403).json({ message: "不允许修改该数据" });

  const user = authenticate(req);
  if (!user) return res.status(401).json({ message: "未登录或登录已过期" });
  if (user.role !== "reviewer") return res.status(403).json({ message: "只有审核员可以审核扩展" });

  const body = req.body || {};
  const fields = Object.keys(body).filter((k) => PATCHABLE_EXT.includes(k));
  if (!fields.length) return res.status(400).json({ message: "no valid fields" });
  const patch = {};
  fields.forEach((f) => { patch[f] = body[f]; });

  let id = null;
  if (req.query.id && String(req.query.id).startsWith("eq.")) id = String(req.query.id).slice(3);
  if (id === null) return res.status(400).json({ message: "missing id" });

  const set = fields.map((f) => `${f} = ?`).join(",");

  // 取旧记录，判断是否首次转为已上架（用于给开发者发通知）
  const [oldRows] = await pool.query(`SELECT id, name, author_id, status FROM ${table} WHERE id = ?`, [id]);
  const old = oldRows[0];

  await pool.query(`UPDATE ${table} SET ${set} WHERE id = ?`, [
    ...fields.map((f) => body[f]), id
  ]);

  // 扩展首次审核通过、正式上架：邮件通知开发者
  if (table === "extensions" && patch.status === "approved" && old && old.status !== "approved") {
    const [devs] = await pool.query("SELECT email, username FROM store_users WHERE id = ?", [old.author_id]);
    const dev = devs[0];
    if (dev && dev.email) {
      await sendMail(dev.email, "【大狗叫商店】您的扩展已发布",
        `恭喜！您提交的扩展「${old.name}」已通过审核并正式上架。`);
    }
  }

  // 扩展首次被驳回：邮件通知开发者（含驳回原因）
  if (table === "extensions" && patch.status === "rejected" && old && old.status !== "rejected") {
    const [devs] = await pool.query("SELECT email, username FROM store_users WHERE id = ?", [old.author_id]);
    const dev = devs[0];
    if (dev && dev.email) {
      const reason = patch.reject_reason
        ? `\n驳回原因：${body.reject_reason}`
        : "\n（未填写具体原因，可在开发者中心查看并提交申诉）";
      await sendMail(dev.email, "【大狗叫商店】您的扩展未通过审核",
        `您提交的扩展「${old.name}」未通过审核。${reason}\n您可以修改后重新提交，或在开发者中心提交申诉申请重审。`);
    }
  }

  const [rows] = await pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  res.json(rows[0] || {});
}));

module.exports = router;
