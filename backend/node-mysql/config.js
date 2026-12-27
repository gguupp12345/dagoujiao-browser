require("dotenv").config();

const config = {
  port: Number(process.env.PORT || 8787),
  db: {
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "dgj_store",
    charset: process.env.DB_CHARSET || "utf8mb4"
  },
  apiKey: process.env.API_KEY || "",
  adminSecret: process.env.ADMIN_SECRET || "",
  publicBase: (process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, ""),
  uploadDir: process.env.UPLOAD_DIR || "uploads",
  mail: {
    host: process.env.MAIL_HOST || "smtp.qq.com",
    port: Number(process.env.MAIL_PORT || 465),
    secure: process.env.MAIL_SECURE !== "false",
    user: process.env.MAIL_USER || "",
    pass: process.env.MAIL_PASS || "",
    from: process.env.MAIL_FROM || process.env.MAIL_USER || ""
  }
};

module.exports = config;
