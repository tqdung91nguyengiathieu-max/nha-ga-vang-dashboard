const BOT_GROUP_CHAT_ID = Number(process.env.BOT_GROUP_CHAT_ID || "-1006041646114");
const ADMIN_USER_ID = Number(process.env.ADMIN_USER_ID || "6857449620");
const ADMIN_GROUP_ID = Number(process.env.ADMIN_GROUP_ID || "-5414174725");
const BOT_INVITE_LINK = process.env.BOT_INVITE_LINK || "https://t.me/+ESVZOKkHQo1jOTU1";
const BOT_MINIAPP_URL = process.env.BOT_MINIAPP_URL || "https://nha-ga-vang-dashboard.vercel.app/bot-verify.html";

// Only auto-delete messages older than 7 days in Topic 04 (Cent = 7) and Topic 05 (USD Pro = 8)
const AUTO_DELETE_TOPIC_IDS = new Set([7, 8]);
const AUTO_DELETE_DAYS = 7;
const LEDGER_HEADER = "🧹 SỔ TỰ XÓA 7 NGÀY (TOPIC 04 & 05)";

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

async function releaseMtCodeFromRegistry(token, mtCodeRaw) {
  const mtCode = String(mtCodeRaw || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (!mtCode) return;
  const chatRes = await tgApi(token, "getChat", { chat_id: ADMIN_GROUP_ID });
  const pinned = chatRes && chatRes.ok && chatRes.result ? chatRes.result.pinned_message : null;
  if (!pinned || typeof pinned.text !== "string" || !pinned.text.includes("SỔ MÃ MT LIVE1")) return;

  const lines = pinned.text.split(/\r?\n/);
  const codes = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("📒") || trimmed.startsWith("(")) continue;
    for (const part of trimmed.split(/[,\s]+/)) {
      const c = part.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
      if (c.length >= 3 && c !== mtCode && !codes.includes(c)) codes.push(c);
    }
  }
  const list = codes.length ? codes.map((c) => `<code>${escapeHtml(c)}</code>`).join(", ") : "<i>(Chưa có mã nào)</i>";
  await tgApi(token, "editMessageText", {
    chat_id: ADMIN_GROUP_ID,
    message_id: pinned.message_id,
    parse_mode: "HTML",
    text:
      "📒 <b>SỔ MÃ MT LIVE1 ĐÃ ĐĂNG KÝ (TỰ ĐỘNG CHỐNG TRÙNG)</b>\n" +
      "<i>(Hệ thống Bot tự cập nhật — vui lòng không bỏ ghim tin nhắn này)</i>\n\n" +
      list,
  });
}

function parseLedgerEntries(text = "") {
  const entries = [];
  const matches = String(text).matchAll(/(\d+):(\d+)/g);
  for (const m of matches) {
    entries.push({ id: Number(m[1]), exp: Number(m[2]) });
  }
  return entries;
}

function formatLedgerText(entries) {
  // Keep text comfortably under Telegram's 4096-char limit
  const trimmed = entries.slice(-340);
  const body = trimmed.length
    ? trimmed.map((e) => `${e.id}:${e.exp}`).join(" ")
    : "(Trống — đang theo dõi Topic 04 & 05)";
  return (
    `<b>${LEDGER_HEADER}</b>\n` +
    "<i>(Bot tự quản lý để xóa tin sau 7 ngày riêng Topic 04 &amp; 05 — giữ nguyên Topic 01, 02, 03)</i>\n\n" +
    `<code>${body}</code>`
  );
}

async function getAutoDeleteLedger(token) {
  const chatRes = await tgApi(token, "getChat", { chat_id: ADMIN_USER_ID });
  const pinned = chatRes && chatRes.ok && chatRes.result ? chatRes.result.pinned_message : null;
  if (pinned && typeof pinned.text === "string" && pinned.text.includes(LEDGER_HEADER)) {
    return { messageId: pinned.message_id, entries: parseLedgerEntries(pinned.text) };
  }
  return { messageId: null, entries: [] };
}

async function saveAutoDeleteLedger(token, messageId, entries) {
  const text = formatLedgerText(entries);
  if (messageId) {
    await tgApi(token, "editMessageText", {
      chat_id: ADMIN_USER_ID,
      message_id: messageId,
      parse_mode: "HTML",
      text,
    });
    return messageId;
  }
  const created = await tgApi(token, "sendMessage", {
    chat_id: ADMIN_USER_ID,
    parse_mode: "HTML",
    disable_notification: true,
    text,
  });
  if (created && created.ok && created.result) {
    await tgApi(token, "pinChatMessage", {
      chat_id: ADMIN_USER_ID,
      message_id: created.result.message_id,
      disable_notification: true,
    });
    return created.result.message_id;
  }
  return null;
}

async function runAutoDeleteSweep(token, addEntry = null, protectMsgId = null) {
  const nowHour = Math.floor(Date.now() / 3600000);
  const ledger = await getAutoDeleteLedger(token);
  let entries = ledger.entries;

  if (protectMsgId) {
    entries = entries.filter((e) => e.id !== protectMsgId);
  }
  if (addEntry && !entries.some((e) => e.id === addEntry.id)) {
    entries.push(addEntry);
  }

  const expiredIds = entries.filter((e) => e.exp <= nowHour).map((e) => e.id);
  const remaining = entries.filter((e) => e.exp > nowHour);

  if (expiredIds.length > 0) {
    // Batch delete up to 100 messages per Telegram API call
    for (let i = 0; i < expiredIds.length; i += 100) {
      const chunk = expiredIds.slice(i, i + 100);
      const batchRes = await tgApi(token, "deleteMessages", {
        chat_id: BOT_GROUP_CHAT_ID,
        message_ids: chunk,
      });
      if (!batchRes || !batchRes.ok) {
        for (const mid of chunk) {
          await tgApi(token, "deleteMessage", { chat_id: BOT_GROUP_CHAT_ID, message_id: mid });
        }
      }
    }
  }

  if (addEntry || protectMsgId || expiredIds.length > 0 || !ledger.messageId) {
    await saveAutoDeleteLedger(token, ledger.messageId, remaining);
  }
  return { deleted: expiredIds.length, tracked: remaining.length };
}

function sendFormPrompt(token, chatId, src) {
  const url = `${BOT_MINIAPP_URL}?src=${encodeURIComponent(src)}`;
  return tgApi(token, "sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    text:
      "🤖 <b>CHÀO MỪNG ANH/CHỊ ĐẾN VỚI NHÀ GA VÀNG | BOT TRADING</b>\n\n" +
      "Để bảo vệ cộng đồng chỉ dành cho thành viên đang chạy BOT nghiêm túc, anh/chị bấm nút bên dưới để điền <b>Phiếu xác minh nhanh</b> (chỉ mất <b>20 giây</b>):\n\n" +
      "• Họ tên &amp; Gmail đăng ký sàn\n" +
      "• Mã số MT Live1 đang copy theo\n" +
      "• Miễn trừ trách nhiệm &amp; Cam kết nội quy",
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: "📋 Điền phiếu xác minh BOT (20 giây)",
            web_app: { url },
          },
        ],
      ],
    },
  });
}

module.exports = async (req, res) => {
  if (req.method === "GET") {
    return res.status(200).json({ ok: true, service: "Nha Ga Vang BOT Trading Webhook" });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const token = (process.env.BOT_COPY_TOKEN || "").trim();
  if (!token) {
    return res.status(500).json({ ok: false, error: "BOT_COPY_TOKEN not configured" });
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

    // 1. Join Request on BOT Trading group
    if (update.chat_join_request) {
      const jr = update.chat_join_request;
      if (Number(jr.chat && jr.chat.id) === BOT_GROUP_CHAT_ID) {
        const userChatId = jr.user_chat_id || (jr.from && jr.from.id);
        if (userChatId) {
          await sendFormPrompt(token, userChatId, "jr");
        }
      }
      return res.status(200).json({ ok: true });
    }

    // 1.5 Track messages in Topic 04 (Cent = 7) & Topic 05 (USD Pro = 8) for 7-day auto-delete
    if (update.message && update.message.chat && Number(update.message.chat.id) === BOT_GROUP_CHAT_ID) {
      const gmsg = update.message;
      const threadId = Number(gmsg.message_thread_id || 0);
      if (AUTO_DELETE_TOPIC_IDS.has(threadId)) {
        // If someone pinned a message in Topic 04 or 05, protect it from auto-deletion
        if (gmsg.pinned_message && gmsg.pinned_message.message_id) {
          await runAutoDeleteSweep(token, null, Number(gmsg.pinned_message.message_id));
        } else if (!gmsg.forum_topic_created && !gmsg.forum_topic_edited && !gmsg.forum_topic_closed && !gmsg.forum_topic_reopened) {
          const msgDateSec = Number(gmsg.date || Math.floor(Date.now() / 1000));
          const expHour = Math.floor((msgDateSec + AUTO_DELETE_DAYS * 86400) / 3600);
          await runAutoDeleteSweep(token, { id: Number(gmsg.message_id), exp: expHour }, null);
        }
      }
      return res.status(200).json({ ok: true });
    }

    // 2. Direct private message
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
            "🤖 <b>Bot Duyệt NHÀ GA VÀNG | BOT TRADING (Vercel 24/7) đã sẵn sàng!</b>\n\n" +
            "⚡ Chế độ: <b>Mini App Form + Webhook tức thì (&lt;0.3s)</b>\n" +
            "👑 Phiếu duyệt đổ về: <b>BQL - Duyệt Vip Nhà Ga Vàng</b>\n" +
            `🔗 <b>Link mời nhóm BOT (đã bật duyệt):</b>\n${BOT_INVITE_LINK}`,
        });
      } else {
        await sendFormPrompt(token, chatId, "dm");
      }
      return res.status(200).json({ ok: true });
    }

    // 3. BQL / Admin Approve / Decline callback
    if (update.callback_query) {
      const cb = update.callback_query;
      const fromUser = cb.from || {};
      const fromId = fromUser.id;
      const actorName =
        [fromUser.first_name, fromUser.last_name].filter(Boolean).join(" ").trim() ||
        (fromUser.username ? `@${fromUser.username}` : "Admin");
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

      const isAuthorized =
        Number(fromId) === ADMIN_USER_ID ||
        Number(msgChatId) === ADMIN_GROUP_ID ||
        (msgChatId !== BOT_GROUP_CHAT_ID && (msgChat.type === "group" || msgChat.type === "supergroup"));

      if (!isAuthorized) {
        await tgApi(token, "answerCallbackQuery", {
          callback_query_id: cb.id,
          text: "Chỉ Ban Quản Lý mới có quyền duyệt.",
          show_alert: true,
        });
        return res.status(200).json({ ok: true });
      }

      const [action, uidStr, src, mtCode] = data.split(":");
      const targetUid = Number(uidStr);
      const origText = msg.text || "";

      if (action === "approve" && targetUid) {
        let approvedDirect = false;
        if (src === "jr") {
          const ap = await tgApi(token, "approveChatJoinRequest", {
            chat_id: BOT_GROUP_CHAT_ID,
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
              "🎉 <b>CHÚC MỪNG ANH/CHỊ ĐÃ ĐƯỢC DUYỆT VÀO NHÀ GA VÀNG | BOT TRADING!</b>\n\n" +
              "Anh/chị hãy bắt đầu ngay từ mục <b>📣 01. Thông báo &amp; Tin tức BOT</b> " +
              "và đọc chuỗi bài học tại <b>💡 02. Mindset Chạy BOT Mỗi Ngày</b> nhé!\n\n" +
              '👉 <a href="https://t.me/c/6041646114/2">Mở ngay nhóm Nhà Ga Vàng BOT</a>',
          });
          await tgApi(token, "answerCallbackQuery", {
            callback_query_id: cb.id,
            text: "✅ Đã duyệt vào nhóm BOT thành công!",
          });
          await tgApi(token, "editMessageText", {
            chat_id: msgChatId,
            message_id: msgId,
            parse_mode: "HTML",
            text: `${escapeHtml(origText)}\n\n✅ <b>ĐÃ DUYỆT BỞI ${escapeHtml(actorName)} (${nowTimeVN})</b>`,
          });
        } else {
          const linkRes = await tgApi(token, "createChatInviteLink", {
            chat_id: BOT_GROUP_CHAT_ID,
            name: `BOT 1-lan ${targetUid}`.slice(0, 32),
            member_limit: 1,
          });
          const oneTime = (linkRes && linkRes.result && linkRes.result.invite_link) || BOT_INVITE_LINK;
          await tgApi(token, "sendMessage", {
            chat_id: targetUid,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            text:
              "🎉 <b>CHÚC MỪNG ANH/CHỊ ĐÃ ĐƯỢC DUYỆT VÀO NHÀ GA VÀNG | BOT TRADING!</b>\n\n" +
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
        if (mtCode) {
          await releaseMtCodeFromRegistry(token, mtCode);
        }
        if (src === "jr") {
          await tgApi(token, "declineChatJoinRequest", {
            chat_id: BOT_GROUP_CHAT_ID,
            user_id: targetUid,
          });
        }
        await tgApi(token, "sendMessage", {
          chat_id: targetUid,
          parse_mode: "HTML",
          text:
            "🙏 Cảm ơn anh/chị đã đăng ký. Hiện mã số MT Live1 / thông tin chưa khớp với hệ thống Nhà Ga Vàng BOT " +
            "nên yêu cầu chưa được duyệt. Nếu có nhầm lẫn, anh/chị vui lòng liên hệ người hỗ trợ nhé.",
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
    console.error("BOT webhook error:", err);
    return res.status(200).json({ ok: true });
  }
};
