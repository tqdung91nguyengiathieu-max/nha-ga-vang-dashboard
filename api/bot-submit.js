const crypto = require("crypto");

const ADMIN_USER_ID = Number(process.env.ADMIN_USER_ID || "6857449620");
const ADMIN_GROUP_ID = Number(process.env.ADMIN_GROUP_ID || "-5414174725");

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function verifyTelegramInitData(initData, botToken) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;

  params.delete("hash");
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  const computedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (computedHash !== hash) return null;

  const userRaw = params.get("user");
  if (!userRaw) return null;
  try {
    return JSON.parse(userRaw);
  } catch (_) {
    return null;
  }
}

async function tgApi(token, method, payload) {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return resp.json().catch(() => ({ ok: false }));
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const token = (process.env.BOT_COPY_TOKEN || "").trim();
  if (!token) {
    return res.status(500).json({ ok: false, error: "Hệ thống chưa cấu hình BOT_COPY_TOKEN trên Vercel." });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  const initData = String(body.initData || "");
  const fullName = String(body.fullName || "").trim();
  const gmail = String(body.gmail || "").trim().toLowerCase();
  const mtLive1 = String(body.mtLive1 || "").trim();
  const acceptedDisclaimer = Boolean(body.acceptedDisclaimer);
  const src = body.src === "dm" ? "dm" : "jr";

  if (fullName.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(gmail) || mtLive1.length < 3 || !acceptedDisclaimer) {
    return res.status(400).json({ ok: false, error: "Thông tin chưa đầy đủ hoặc chưa tích chọn Miễn trừ trách nhiệm." });
  }

  const user = verifyTelegramInitData(initData, token);
  if (!user || !user.id) {
    return res.status(401).json({ ok: false, error: "Xác thực Telegram không hợp lệ. Vui lòng mở lại form từ Bot." });
  }

  const uid = user.id;
  const username = user.username ? `@${user.username}` : "(chưa đặt username)";
  const tgName = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  const nowVN = new Date().toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour12: false,
  });

  const ticket =
    "🤖 <b>HỒ SƠ BOT TRADING MỚI (MINI APP)</b>\n" +
    "━━━━━━━━━━━━━━━━\n" +
    `👤 <b>Họ tên:</b> ${escapeHtml(fullName)}\n` +
    `📧 <b>Gmail đăng ký sàn:</b> <code>${escapeHtml(gmail)}</code>\n` +
    `🔢 <b>Mã MT Live1 copy:</b> <code>${escapeHtml(mtLive1)}</code>\n` +
    "🛡 <b>Miễn trừ &amp; Cam kết:</b> ✅ Đã đồng ý miễn trừ trách nhiệm, không quảng cáo &amp; không lôi kéo\n" +
    "━━━━━━━━━━━━━━━━\n" +
    `🪪 <b>Telegram:</b> ${escapeHtml(tgName)} (${escapeHtml(username)})\n` +
    `🆔 <b>User ID:</b> <code>${uid}</code>\n` +
    `🕒 <b>Thời gian:</b> ${nowVN}`;

  const ticketPayload = {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    text: ticket,
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Duyệt vào nhóm BOT", callback_data: `approve:${uid}:${src}` },
          { text: "❌ Từ chối", callback_data: `decline:${uid}:${src}` },
        ],
      ],
    },
  };

  let adminRes = await tgApi(token, "sendMessage", {
    chat_id: ADMIN_GROUP_ID,
    ...ticketPayload,
  });

  if ((!adminRes || !adminRes.ok) && adminRes && adminRes.parameters && adminRes.parameters.migrate_to_chat_id) {
    adminRes = await tgApi(token, "sendMessage", {
      chat_id: adminRes.parameters.migrate_to_chat_id,
      ...ticketPayload,
    });
  }

  if (!adminRes || !adminRes.ok) {
    adminRes = await tgApi(token, "sendMessage", {
      chat_id: ADMIN_USER_ID,
      ...ticketPayload,
    });
  }

  if (!adminRes || !adminRes.ok) {
    return res.status(502).json({ ok: false, error: "Không gửi được phiếu về Ban Quản Lý. Vui lòng thử lại." });
  }

  await tgApi(token, "sendMessage", {
    chat_id: uid,
    parse_mode: "HTML",
    text:
      "✅ <b>Đã tiếp nhận hồ sơ đăng ký BOT TRADING!</b>\n\n" +
      `👤 Họ tên: <b>${escapeHtml(fullName)}</b>\n` +
      `📧 Gmail sàn: <code>${escapeHtml(gmail)}</code>\n` +
      `🔢 Mã MT Live1: <code>${escapeHtml(mtLive1)}</code>\n` +
      "🛡 Miễn trừ trách nhiệm &amp; Cam kết: <b>Đã xác nhận</b>\n\n" +
      "Hồ sơ của anh/chị đã chuyển tới Ban Quản Lý kiểm duyệt. Ngay khi được duyệt, nhóm " +
      "<b>🤖 NHÀ GA VÀNG | BOT TRADING</b> sẽ tự động mở khóa nhé!",
  });

  return res.status(200).json({ ok: true });
};
