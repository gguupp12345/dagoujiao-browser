const nodemailer = require("nodemailer");
const config = require("./config");

let transporter = null;
let initFailed = false;

function getTransporter() {
  if (!config.mail.user || !config.mail.pass) return null;
  if (transporter) return transporter;
  if (initFailed) return null;
  try {
    transporter = nodemailer.createTransport({
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.secure,
      auth: { user: config.mail.user, pass: config.mail.pass }
    });
    initFailed = false;
    return transporter;
  } catch (e) {
    initFailed = true;
    console.error("[mail] 邮件客户端初始化失败：", e.message);
    return null;
  }
}

// 发送邮件；未配置或发送失败时记录日志并返回 false，不抛异常阻断主流程
async function sendMail(to, subject, text) {
  const t = getTransporter();
  if (!t) {
    console.log("[mail] 未配置发件邮箱，跳过：", subject);
    return false;
  }
  try {
    await t.sendMail({ from: config.mail.from, to, subject, text });
    return true;
  } catch (e) {
    console.error("[mail] 发送失败（不影响业务流程）：", to, subject, e.message);
    return false;
  }
}

module.exports = { sendMail };
