const crypto = require("crypto");
const config = require("./config");

// 签名密钥：优先环境变量 AUTH_SECRET，回退接口密钥，再回退内置开发密钥
const SECRET = process.env.AUTH_SECRET || config.apiKey || "dgj-dev-secret-change-me";
const TOKEN_TTL = 7 * 24 * 3600 * 1000; // 7 天

function b64url(buf) {
  return Buffer.from(buf).toString("base64url");
}

// 签发 token：payload 含 id / username / role，附加过期时间
function signToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + TOKEN_TTL }));
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest();
  return b64url(body) + "." + b64url(sig);
}

// 验签并解析；失败返回 null
function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [bodyB64, sigB64] = parts;
  let body, given;
  try {
    body = Buffer.from(bodyB64, "base64url");
    given = Buffer.from(sigB64, "base64url");
  } catch { return null; }
  const expected = crypto.createHmac("sha256", SECRET).update(body).digest();
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let payload;
  try { payload = JSON.parse(body.toString("utf8")); } catch { return null; }
  if (!payload.exp || payload.exp < Date.now()) return null;
  return payload;
}

// Express 中间件：校验登录；可选要求指定角色（如 reviewer）
// 身份从 X-User-Token 头读取（不与 Bearer 接口密钥头混用）
function authMiddleware(role) {
  return (req, res, next) => {
    const payload = verifyToken(req.headers["x-user-token"]);
    if (!payload) return res.status(401).json({ message: "未登录或登录已过期" });
    if (role && payload.role !== role) return res.status(403).json({ message: "没有权限执行此操作" });
    req.user = { id: payload.id, username: payload.username, role: payload.role };
    next();
  };
}

module.exports = { signToken, verifyToken, authMiddleware };
