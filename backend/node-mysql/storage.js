const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const config = require("./config");
const { authMiddleware } = require("./auth-token");

const router = express.Router();
const BUCKETS = ["icons", "extensions"];
const root = path.resolve(config.uploadDir);

function safeName(n) {
  const dec = decodeURIComponent(n);
  if (dec.includes("..") || path.isAbsolute(dec)) return null;
  return dec;
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const b = req.params.bucket;
    if (!BUCKETS.includes(b)) return cb(new Error("bad bucket"));
    const dir = path.join(root, b);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    cb(null, safeName(req.params.name) || Date.now() + "_" + file.originalname);
  }
});

const upload = multer({ storage, limits: { fileSize: 200 * 1024 * 1024 } });

// 上传：POST /storage/v1/object/<桶>/<文件名>，表单字段 file；必须登录
router.post("/object/:bucket/:name", authMiddleware(), upload.single("file"), (req, res) => {
  if (!BUCKETS.includes(req.params.bucket)) return res.status(400).json({ message: "bad bucket" });
  res.json({ ok: true, path: `/storage/v1/object/public/${req.params.bucket}/${req.params.name}` });
});

// 公开读取：GET /storage/v1/object/public/<桶>/<文件名>
router.get("/object/public/:bucket/:name", (req, res) => {
  if (!BUCKETS.includes(req.params.bucket)) return res.status(400).json({ message: "bad bucket" });
  const nm = safeName(req.params.name);
  if (!nm) return res.status(400).end();
  const fp = path.join(root, req.params.bucket, nm);
  if (!fs.existsSync(fp)) return res.status(404).end();
  res.sendFile(fp);
});

module.exports = router;
