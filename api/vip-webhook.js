const GROUP_CHAT_ID = Number(process.env.GROUP_CHAT_ID || "-1006093985834");
const ADMIN_USER_ID = Number(process.env.ADMIN_USER_ID || "6857449620");
const ADMIN_GROUP_ID = Number(process.env.ADMIN_GROUP_ID || "-5414174725");
const INVITE_LINK = process.env.INVITE_LINK || "https://t.me/+szgKO0AK_ZZlZmI1";
const MINIAPP_BASE_URL = process.env.MINIAPP_BASE_URL || "https://nha-ga-vang-dashboard.vercel.app/vip-verify.html";

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function tgApi(token, method, payload) {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return resp.json().catch(() => ({ ok: false }));
}

function sendFormPrompt(token, chatId, src) {
  const url = `${MINIAPP_BASE_URL}?src=${encodeURIComponent(src)}`;
  return tgApi(token, "sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    text:
      "🚂 <b>CHÀO MỪNG ANH/CHỊ ĐẾN VỚI NHÀ GA VÀNG | VIP TRADING</b>\n\n" +
      "Để bảo vệ cộng đồng chỉ dành cho học viên VIP nghiêm túc, anh/chị bấm nút bên dưới để điền <b>Phiếu xác minh nhanh</b> (chỉ mất <b>15 giây</b>):\n\n" +
      "• Họ tên\n" +
      "• Gmail đăng ký sàn\n" +
      "• Cam kết không quảng cáo, không lôi kéo",
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: "📋 Điền phiếu xác minh VIP (15 giây)",
            web_app: { url },
          },
        ],
      ],
    },
  });
}

module.exports = async (req, res) => {
  if (req.method === "GET") {
    return res.status(200).json({ ok: true, service: "Nha Ga Vang VIP Webhook" });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const token = (process.env.BOT_TOKEN || "").trim();
  if (!token) {
    return res.status(500).json({ ok: false, error: "BOT_TOKEN not configured" });
  }

  const expectedSecret = (process.env.WEBHOOK_SECRET || "").trim();
  if (expectedSecret) {
    const incomingSecret = req.headers["x-telegram-bot-api-secret-token"];
    if (incomingSecret !== expectedSecret) {
      return res.status(403).json({ ok: false, error: "Invalid secret" });
    }
  }

  try {
    const update = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};

    // 1. Someone clicked the VIP invite link (Join Request)
    if (update.chat_join_request) {
      const jr = update.chat_join_request;
      if (Number(jr.chat && jr.chat.id) === GROUP_CHAT_ID) {
        const userChatId = jr.user_chat_id || (jr.from && jr.from.id);
        if (userChatId) {
          await sendFormPrompt(token, userChatId, "jr");
        }
      }
      return res.status(200).json({ ok: true });
    }

    // 2. Direct private message (/start or any message)
    if (update.message && update.message.chat && update.message.chat.type === "private") {
      const msg = update.message;
      const chatId = msg.chat.id;
      const userId = msg.from && msg.from.id;
      const text = (msg.text || "").trim();

      if (Number(userId) === ADMIN_USER_ID && text.startsWith("/start")) {
        await tgApi(token, "sendMessage", {
          chat_id: chatId,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          text:
            "👑 <b>Bot Tiếp Tân Nhà Ga Vàng VIP (Vercel 24/7) đã sẵn sàng!</b>\n\n" +
            "⚡ Chế độ: <b>Mini App Form + Webhook tức thì (&lt;0.3s)</b>\n" +
            `🔗 <b>Link mời VIP (đã bật duyệt):</b>\n${INVITE_LINK}`,
        });
      } else {
        await sendFormPrompt(token, chatId, "dm");
      }
      return res.status(200).json({ ok: true });
    }

    // 3. Admin / BQL Group Approve / Decline button callback
    if (update.callback_query) {
      const cb = update.callback_query;
      const fromUser = cb.from || {};
      const fromId = fromUser.id;
      const actorName = [fromUser.first_name, fromUser.last_name].filter(Boolean).join(" ").trim() || (fromUser.username ? `@${fromUser.username}` : "Admin");
      const nowTimeVN = new Date().toLocaleTimeString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      const data = cb.data || "";
      const msg = cb.message || {};
      const msgChat = msg.chat || {};
      const msgChatId = msgChat.id;
      const msgId = msg.message_id;

      // Allow owner DM OR anyone inside the private BQL approval group (not the public VIP group)
      const isAuthorized =
        Number(fromId) === ADMIN_USER_ID ||
        Number(msgChatId) === ADMIN_GROUP_ID ||
        (msgChatId !== GROUP_CHAT_ID && (msgChat.type === "group" || msgChat.type === "supergroup"));

      if (!isAuthorized) {
        await tgApi(token, "answerCallbackQuery", {
          callback_query_id: cb.id,
          text: "Chỉ Ban Quản Lý mới có quyền duyệt.",
          show_alert: true,
        });
        return res.status(200).json({ ok: true });
      }

      const [action, uidStr, src] = data.split(":");
      const targetUid = Number(uidStr);
      const origText = msg.text || "";

      if (action === "approve" && targetUid) {
        let approvedDirect = false;
        if (src === "jr") {
          const ap = await tgApi(token, "approveChatJoinRequest", {
            chat_id: GROUP_CHAT_ID,
            user_id: targetUid,
          });
          approvedDirect = Boolean(ap && ap.ok);
        }

        if (approvedDirect) {
          await tgApi(token, "sendMessage", {
            chat_id: targetUid,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            text:
              "🎉 <b>CHÚC MỪNG ANH/CHỊ ĐÃ ĐƯỢC DUYỆT VÀO NHÀ GA VÀNG | VIP TRADING!</b>\n\n" +
              "Anh/chị có thể vào nhóm ngay bây giờ và xem mục <b>📣 01. Thông báo &amp; lịch học</b> " +
              "hoặc <b>📚 02. ACADEMY | Khóa học &amp; Tài liệu</b> ở ngay trên đầu nhé!\n\n" +
              '👉 <a href="https://t.me/c/6093985834/28">Mở ngay nhóm Nhà Ga Vàng VIP</a>',
          });
          await tgApi(token, "answerCallbackQuery", {
            callback_query_id: cb.id,
            text: "✅ Đã duyệt vào nhóm thành công!",
          });
          await tgApi(token, "editMessageText", {
            chat_id: msgChatId,
            message_id: msgId,
            parse_mode: "HTML",
            text: `${escapeHtml(origText)}\n\n✅ <b>ĐÃ DUYỆT BỞI ${escapeHtml(actorName)} (${nowTimeVN})</b>`,
          });
        } else {
          // Fallback: create a personal 1-time invite link
          const linkRes = await tgApi(token, "createChatInviteLink", {
            chat_id: GROUP_CHAT_ID,
            name: `VIP 1-lan ${targetUid}`.slice(0, 32),
            member_limit: 1,
          });
          const oneTime = (linkRes && linkRes.result && linkRes.result.invite_link) || INVITE_LINK;
          await tgApi(token, "sendMessage", {
            chat_id: targetUid,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            text:
              "🎉 <b>CHÚC MỪNG ANH/CHỊ ĐÃ ĐƯỢC DUYỆT VÀO NHÀ GA VÀNG | VIP TRADING!</b>\n\n" +
              `👉 Bấm đường link riêng bên dưới (chỉ dùng được <b>1 lần duy nhất</b>) để vào nhóm:\n${oneTime}`,
          });
          await tgApi(token, "answerCallbackQuery", {
            callback_query_id: cb.id,
            text: "✅ Đã duyệt & gửi link 1 lần!",
          });
          await tgApi(token, "editMessageText", {
            chat_id: msgChatId,
            message_id: msgId,
            parse_mode: "HTML",
            text: `${escapeHtml(origText)}\n\n✅ <b>ĐÃ DUYỆT (LINK 1 LẦN) BỞI ${escapeHtml(actorName)} (${nowTimeVN})</b>`,
          });
        }
      } else if (action === "decline" && targetUid) {
        if (src === "jr") {
          await tgApi(token, "declineChatJoinRequest", {
            chat_id: GROUP_CHAT_ID,
            user_id: targetUid,
          });
        }
        await tgApi(token, "sendMessage", {
          chat_id: targetUid,
          parse_mode: "HTML",
          text:
            "🙏 Cảm ơn anh/chị đã đăng ký. Hiện thông tin chưa khớp với danh sách học viên VIP Nhà Ga Vàng " +
            "nên yêu cầu chưa được duyệt. Nếu có nhầm lẫn, anh/chị vui lòng liên hệ trực tiếp người hỗ trợ nhé.",
        });
        await tgApi(token, "answerCallbackQuery", {
          callback_query_id: cb.id,
          text: "❌ Đã từ chối yêu cầu.",
        });
        await tgApi(token, "editMessageText", {
          chat_id: msgChatId,
          message_id: msgId,
          parse_mode: "HTML",
          text: `${escapeHtml(origText)}\n\n❌ <b>ĐÃ TỪ CHỐI BỞI ${escapeHtml(actorName)} (${nowTimeVN})</b>`,
        });
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Webhook error:", err);
    return res.status(200).json({ ok: true });
  }
};
