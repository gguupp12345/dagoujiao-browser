-- 大狗叫扩展商店 MySQL 建表脚本
-- 字符集 utf8mb4；与浏览器前端字段一一对应

CREATE DATABASE IF NOT EXISTS dgj_store CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE dgj_store;

-- 账号表：role = user / developer / reviewer
CREATE TABLE IF NOT EXISTS store_users (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  username    VARCHAR(64) NOT NULL UNIQUE,
  pass        VARCHAR(128) NOT NULL,
  role        VARCHAR(16) NOT NULL DEFAULT 'user',
  email       VARCHAR(128) NULL,
  avatar_url  TEXT NULL,
  bio         TEXT NULL,
  verify_code VARCHAR(8) NULL,
  verify_expire DATETIME NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 扩展表：status = pending / reviewing / review2 / review3 / approved / rejected
CREATE TABLE IF NOT EXISTS extensions (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(128) NOT NULL,
  name_en        VARCHAR(128) NULL,
  category       VARCHAR(32) NULL,
  description    TEXT NULL,
  version        VARCHAR(32) NULL,
  icon_url       TEXT NULL,
  crx_url        TEXT NULL,
  author_id      INT NULL,
  download_count INT NOT NULL DEFAULT 0,
  avg_rating     DECIMAL(2,1) NOT NULL DEFAULT 0,
  status         VARCHAR(16) NOT NULL DEFAULT 'pending',
  reject_reason  TEXT NULL,
  dev_feedback   TEXT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_author (author_id),
  INDEX idx_status (status),
  INDEX idx_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 评论 / 评分表
CREATE TABLE IF NOT EXISTS reviews (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  extension_id  INT NOT NULL,
  user_id       INT NOT NULL,
  rating        INT NOT NULL DEFAULT 5,
  content       TEXT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ext (extension_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 下载记录表
CREATE TABLE IF NOT EXISTS downloads (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  extension_id  INT NOT NULL,
  user_id       INT NOT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ext (extension_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
