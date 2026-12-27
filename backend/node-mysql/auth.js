const express = require("express");
const { pool } = require("./db");
const { sendMail } = require("./mail");
const config = require("./config");
const { signToken, authMiddleware } = require("./auth-token");

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const randCode = () => String(Math.floor(100000 + Math.random() * 900000));

// 登录：比对前端算好的 SHA-256 哈希，签发带身份的 token
router.post("/auth/login", wrap(async (req, res) => {
  const { username, pass } = req.body;
  if (!username || !pass) return res.status(400).json({ message: "用户名和密码不能为空" });

  const [rows] = await pool.query(
    "SELECT id, username, pass, role, email FROM store_users WHERE username=?",
    [username]
  );
  const u = rows[0];
  if (!u || u.pass !== pass) return res.status(401).json({ message: "用户名或密码不正确" });

  const token = signToken({ id: u.id, username: u.username, role: u.role });
  res.json({ id: u.id, username: u.username, role: u.role, email: u.email, token });
}));

// 忘记密码：按用户名或邮箱发 6 位验证码（15 分钟有效）
router.post("/auth/forgot", wrap(async (req, res) => {
  const account = String(req.body.account || "").trim();
  if (!account) return res.status(400).json({ message: "请输入用户名或邮箱" });

  const [rows] = await pool.query(
    "SELECT id, username, email FROM store_users WHERE username=? OR email=?",
    [account, account]
  );
  if (!rows.length) return res.status(404).json({ message: "账号不存在" });
  const u = rows[0];
  if (!u.email) return res.status(400).json({ message: "该账号未绑定邮箱，无法找回" });

  const code = randCode();
  const expire = new Date(Date.now() + 15 * 60 * 1000);
  await pool.query("UPDATE store_users SET verify_code=?, verify_expire=? WHERE id=?", [code, expire, u.id]);
  await sendMail(u.email, "【大狗叫商店】重置密码验证码",
    `你的验证码是 ${code}，15 分钟内有效。如非本人操作请忽略。`);
  res.json({ ok: true });
}));

// 凭验证码重置密码（newPass 为前端算好的 SHA-256 哈希）
router.post("/auth/reset", wrap(async (req, res) => {
  const { account, code, newPass } = req.body;
  if (!account || !code || !newPass) return res.status(400).json({ message: "信息不完整" });

  const [rows] = await pool.query(
    "SELECT id, verify_code, verify_expire FROM store_users WHERE username=? OR email=?",
    [account, account]
  );
  if (!rows.length) return res.status(404).json({ message: "账号不存在" });
  const u = rows[0];
  if (u.verify_code !== code || !u.verify_expire || new Date(u.verify_expire) < new Date()) {
    return res.status(400).json({ message: "验证码错误或已过期" });
  }
  await pool.query(
    "UPDATE store_users SET pass=?, verify_code=NULL, verify_expire=NULL WHERE id=?",
    [newPass, u.id]
  );
  res.json({ ok: true });
}));

// 申诉：被驳回扩展提交反馈，状态回到 pending，重新进入审核队列并通知审核员
// 必须登录，申诉人身份以 token 为准，不再采信前端自报的 userId
router.post("/appeal/:id", authMiddleware(), wrap(async (req, res) => {
  const extId = req.params.id;
  const { content } = req.body;
  const userId = req.user.id;
  if (!content) return res.status(400).json({ message: "反馈内容缺失" });

  const [rows] = await pool.query("SELECT id, name, author_id, status FROM extensions WHERE id=?", [extId]);
  if (!rows.length) return res.status(404).json({ message: "扩展不存在" });
  const e = rows[0];
  if (e.author_id !== Number(userId)) return res.status(403).json({ message: "只能申诉自己的扩展" });
  if (e.status !== "rejected") return res.status(400).json({ message: "仅被驳回的扩展可以申诉" });

  await pool.query("UPDATE extensions SET dev_feedback=?, status='pending' WHERE id=?", [content, extId]);

  const [reviewers] = await pool.query(
    "SELECT email, username FROM store_users WHERE role='reviewer' AND email IS NOT NULL"
  );
  for (const r of reviewers) {
    await sendMail(r.email, "【大狗叫商店】扩展申诉待重审",
      `开发者对扩展「${e.name}」提交了申诉，请重新审核。\n反馈内容：${content}`);
  }
  res.json({ ok: true });
}));

// 管理员创建或提升审核员：审核员不开放自助注册，只能由管理员凭 ADMIN_SECRET 预置
// 请求头 X-Admin-Secret（或 Authorization: Bearer <ADMIN_SECRET>）；pass 为前端算好的 SHA-256 哈希
router.post("/auth/admin/reviewer", wrap(async (req, res) => {
  if (!config.adminSecret) return res.status(503).json({ message: "后端未配置 ADMIN_SECRET，禁止创建审核员" });
  const got = req.headers["x-admin-secret"] || (req.headers.authorization || "").replace(/^Bearer\s+/, "");
  if (got !== config.adminSecret) return res.status(403).json({ message: "管理员密钥不正确" });

  const username = String(req.body.username || "").trim();
  const pass = String(req.body.pass || "");
  const email = String(req.body.email || "").trim() || null;
  if (!username || !pass) return res.status(400).json({ message: "用户名和密码不能为空" });
  if (!/^[A-Za-z0-9_\-]{3,32}$/.test(username)) {
    return res.status(400).json({ message: "用户名只能含字母、数字、下划线、短横线（3-32 位）" });
  }

  const [exist] = await pool.query("SELECT id FROM store_users WHERE username=?", [username]);
  if (exist.length) {
    await pool.query("UPDATE store_users SET role='reviewer', email=COALESCE(?, email) WHERE id=?", [email, exist[0].id]);
    return res.json({ id: exist[0].id, username, role: "reviewer", promoted: true });
  }
  const [r] = await pool.query(
    "INSERT INTO store_users (username, pass, role, email) VALUES (?, ?, 'reviewer', ?)",
    [username, pass, email]
  );
  res.status(201).json({ id: r.insertId, username, role: "reviewer", promoted: false });
}));

module.exports = router;
