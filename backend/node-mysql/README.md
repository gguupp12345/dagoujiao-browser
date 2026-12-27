# 大狗叫扩展商店 · Node.js + MySQL 后端

替代 Supabase 的自建服务端，接口与浏览器前端现有调用**完全对齐**：
前端只需把 `extstore.html` 顶部的 `SB_URL` 指向本服务地址，`SB_KEY` 与 `.env` 的 `API_KEY` 保持一致，其余代码不用改。

## 环境要求

- Node.js 18 或更高
- MySQL 5.7 / 8.0（已建库或由程序自动建表）

## 部署步骤

1. 上传本目录到服务器，安装依赖：

   ```bash
   npm install
   ```

2. 复制配置文件并填写 MySQL 连接信息：

   ```bash
   cp .env.example .env
   ```

   编辑 `.env`：

   ```ini
   PORT=8787
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=你的MySQL密码
   DB_NAME=dgj_store
   API_KEY=sb_publishable_lW2P7fGA8Hmo5HMAHJnepg_jW-tc5go
   AUTH_SECRET=一串随机长字符串（登录 token 签名密钥）
   PUBLIC_BASE_URL=http://服务器IP:8787

   # 邮件通知（QQ 邮箱 SMTP）；MAIL_USER 填完整 QQ 邮箱，MAIL_PASS 填 SMTP 授权码（不是登录密码）
   MAIL_HOST=smtp.qq.com
   MAIL_PORT=465
   MAIL_SECURE=true
   MAIL_USER=你的QQ邮箱@qq.com
   MAIL_PASS=SMTP授权码
   MAIL_FROM=你的QQ邮箱@qq.com
   ```

   > 未配置 `MAIL_USER` / `MAIL_PASS` 时，验证码与申诉通知邮件会跳过发送，不影响注册、登录、申诉等主流程；配置后才真正发信。邮件发送失败只记录日志，不会中断审核或发布流程。

3. 启动（首次启动自动建表）：

   ```bash
   npm start
   # 或单独初始化建表：node db.js --init
   ```

   健康检查：`GET http://服务器IP:8787/health` 返回 `{"ok":true}` 即正常。

## 对接浏览器前端

文件：浏览器源码 `app/renderer/extstore.html` 顶部两行：

```js
const SB_URL="http://服务器IP:8787";
const SB_KEY="sb_publishable_lW2P7fGA8Hmo5HMAHJnepg_jW-tc5go";
```

- `SB_URL` 填本服务对外地址（不带 `/rest/v1`，代码会自动拼）。
- `SB_KEY` 必须和 `.env` 的 `API_KEY` 一致。

## 数据迁移说明

- 账号密码存的是哈希：`SHA-256("dgb::"+原始密码)`，**不存明文**。从旧库搬数据时直接迁移 `pass` 字段原值即可，不要重新加密。
- 四张表：`store_users`、`extensions`、`reviews`、`downloads`；建表脚本见 `schema.sql`。
- 审核状态取值：`pending / reviewing / review2 / review3 / approved / rejected`。
- 文件分两个桶：`icons`（图标）、`extensions`（crx/zip 包），存放在 `uploads/` 目录。

## 接口一览（对齐 PostgREST 风格）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/rest/v1/<表>` | 公开；支持 `select`、`字段=eq.值`、`or=(...)`、`order=字段.desc` |
| POST | `/rest/v1/store_users` | 公开；注册新账号（role 固定 user） |
| POST | `/rest/v1/extensions` | 需登录；发布扩展，`author_id` 强制取当前登录用户 |
| POST | `/rest/v1/reviews` | 需登录；发表评论，`user_id` 强制取当前登录用户 |
| POST | `/rest/v1/downloads` | 需登录；记录下载，`user_id` 强制取当前登录用户 |
| PATCH | `/rest/v1/extensions?id=eq.<id>` | 仅 `reviewer`；审核流转 / 驳回，其余表禁止通用 PATCH |
| POST | `/storage/v1/object/<桶>/<文件名>` | 需登录；上传文件，表单字段 `file` |
| GET | `/storage/v1/object/public/<桶>/<文件名>` | 公开读取文件 |
| POST | `/auth/login` | 登录：body `{username, pass}`（pass 为前端 SHA-256 哈希），返回 `{id, username, role, email, token}` |
| POST | `/auth/forgot` | 忘记密码：body `{account}`，按用户名/邮箱发 6 位验证码（15 分钟有效） |
| POST | `/auth/reset` | 凭验证码重置：body `{account, code, newPass}`，`newPass` 为前端算好的 SHA-256 哈希 |
| POST | `/appeal/<扩展id>` | 需登录；body `{content}`，本人且状态为 rejected 才受理，回到 pending 并邮件通知审核员 |
| POST | `/auth/admin/reviewer` | 仅管理员；请求头 `X-Admin-Secret: <ADMIN_SECRET>`，body `{username, pass, email?}`，创建新审核员或把已有账号提升为 reviewer |

## 鉴权机制

- 前端登录成功后拿到后端签发的 `token`（HMAC-SHA256 签名，7 天有效），后续写请求通过请求头 `X-User-Token` 携带。
- 服务端验签并解析出 `id / username / role`；写接口据此判定身份，不采信前端自报的 `author_id` / `user_id`。
- 密钥优先取环境变量 `AUTH_SECRET`，未配置时回退 `API_KEY`；生产环境请设置独立的 `AUTH_SECRET`。

`reviews` 查询支持联表返回 `store_users.username`。

## 目录结构

```
store-server/
├── server.js        # 入口：CORS、密钥校验、路由挂载、启动建表
├── config.js        # 读取 .env 配置
├── db.js            # MySQL 连接池 + 表结构 + 列名白名单
├── rest.js          # /rest/v1 通用查询/插入/更新
├── storage.js       # /storage/v1 文件上传与公开读取
├── auth.js          # 登录签发 token、忘记密码发码/重置、驳回申诉与通知
├── auth-token.js    # HMAC token 签发 / 验签 / 鉴权中间件
├── mail.js          # nodemailer 邮件封装（未配置邮箱或发送失败时跳过，不阻断主流程）
├── schema.sql       # 命令行建表脚本（参考）
├── .env.example     # 配置模板
└── uploads/         # 上传文件目录（icons / extensions）
```

## 注意

- 列名、表名均走白名单校验，查询值用预编译占位符，防 SQL 注入。
- 写接口已做服务端鉴权：发布 / 评论 / 下载 / 上传需登录，审核状态变更仅 `reviewer`；身份以签名 token 为准，前端无法伪造归属。
- 审核员（`reviewer`）不开放自助注册，审核后台也只有登录入口。创建方式二选一：
  1. 管理员接口：在 `.env` 配置 `ADMIN_SECRET` 后，`POST /auth/admin/reviewer`（头 `X-Admin-Secret`），body `{username, pass, email?}`，`pass` 为前端算好的 SHA-256 哈希；同名账号已存在则直接提升为 reviewer。
  2. 直接写库：`UPDATE store_users SET role='reviewer' WHERE username='<用户名>';`（密码哈希与注册口径一致）。
- 生产环境建议：用反向代理（Nginx）挂 HTTPS、把 `uploads` 设为静态缓存、限制上传大小；`AUTH_SECRET` 使用独立随机密钥。
