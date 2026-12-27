const mysql = require("mysql2/promise");
const config = require("./config");

// 表名白名单 + 各表允许写入/读取的列（防 SQL 注入，列名只允许来自此清单）
const COLUMNS = {
  store_users: ["id", "username", "pass", "role", "email", "avatar_url", "bio", "verify_code", "verify_expire", "created_at"],
  extensions: [
    "id", "name", "name_en", "category", "description", "version",
    "icon_url", "crx_url", "author_id", "download_count", "avg_rating",
    "status", "reject_reason", "dev_feedback", "created_at"
  ],
  reviews: ["id", "extension_id", "user_id", "rating", "content", "created_at"],
  downloads: ["id", "extension_id", "user_id", "created_at"]
};

const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  charset: config.db.charset,
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: true
});

const DDL = [
  `CREATE TABLE IF NOT EXISTS store_users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    pass VARCHAR(128) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'user',
    email VARCHAR(128) NULL,
    avatar_url TEXT NULL,
    bio TEXT NULL,
    verify_code VARCHAR(8) NULL,
    verify_expire DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS extensions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    name_en VARCHAR(128) NULL,
    category VARCHAR(32) NULL,
    description TEXT NULL,
    version VARCHAR(32) NULL,
    icon_url TEXT NULL,
    crx_url TEXT NULL,
    author_id INT NULL,
    download_count INT NOT NULL DEFAULT 0,
    avg_rating DECIMAL(2,1) NOT NULL DEFAULT 0,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    reject_reason TEXT NULL,
    dev_feedback TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_author (author_id),
    INDEX idx_status (status),
    INDEX idx_category (category)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id INT AUTO_INCREMENT PRIMARY KEY,
    extension_id INT NOT NULL,
    user_id INT NOT NULL,
    rating INT NOT NULL DEFAULT 5,
    content TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ext (extension_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS downloads (
    id INT AUTO_INCREMENT PRIMARY KEY,
    extension_id INT NOT NULL,
    user_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ext (extension_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
];

async function initDb() {
  for (const ddl of DDL) {
    await pool.query(ddl);
  }
  // 老库补齐新增列；列已存在（ER_DUP_FIELDNAME）则忽略，其余报错抛出
  const alters = [
    "ALTER TABLE extensions ADD COLUMN reject_reason TEXT NULL AFTER status",
    "ALTER TABLE extensions ADD COLUMN dev_feedback TEXT NULL AFTER reject_reason",
    "ALTER TABLE store_users ADD COLUMN email VARCHAR(128) NULL AFTER role",
    "ALTER TABLE store_users ADD COLUMN verify_code VARCHAR(8) NULL AFTER bio",
    "ALTER TABLE store_users ADD COLUMN verify_expire DATETIME NULL AFTER verify_code"
  ];
  for (const a of alters) {
    try { await pool.query(a); }
    catch (e) { if (e.code !== "ER_DUP_FIELDNAME") throw e; }
  }
  console.log("[db] 数据表已就绪");
}

module.exports = { pool, initDb, COLUMNS, TABLES: Object.keys(COLUMNS) };

// 直接 `node db.js --init` 时初始化建表
if (process.argv.includes("--init")) {
  initDb()
    .then(() => process.exit(0))
    .catch((e) => { console.error("[db] 初始化失败：", e.message); process.exit(1); });
}
