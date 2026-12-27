const express = require("express");
const cors = require("cors");
const config = require("./config");
const { initDb } = require("./db");
const rest = require("./rest");
const storage = require("./storage");
const auth = require("./auth");

const app = express();
app.use(cors());
app.use(express.json({ limit: "50mb" }));

// 接口密钥校验：前端请求头带 apikey 或 Authorization: Bearer <KEY>
// 未配置 API_KEY 时放行（本地开发用）
app.use((req, res, next) => {
  if (!config.apiKey) return next();
  const key = req.headers.apikey || (req.headers.authorization || "").replace(/^Bearer\s+/, "");
  if (key !== config.apiKey) return res.status(401).json({ message: "invalid key" });
  next();
});

app.get("/health", (req, res) => res.json({ ok: true }));
app.use("/rest/v1", rest);
app.use("/storage/v1", storage);
app.use("/", auth);

// 全局错误处理：唯一键冲突返回 409，其余 500
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.code === "ER_DUP_ENTRY") {
    return res.status(409).json({ message: "这个用户名已经被注册了" });
  }
  console.error("[server] 错误：", err.message);
  res.status(500).json({ message: err.message || "server error" });
});

initDb()
  .then(() => {
    app.listen(config.port, () => console.log(`[server] 监听 http://0.0.0.0:${config.port}`));
  })
  .catch((e) => { console.error("[server] 启动失败：", e.message); process.exit(1); });
