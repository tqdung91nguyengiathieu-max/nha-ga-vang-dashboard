const BOT_GROUP_CHAT_ID = Number(process.env.BOT_GROUP_CHAT_ID || "-1006041646114");
const ADMIN_USER_ID = Number(process.env.ADMIN_USER_ID || "6857449620");
const LEDGER_HEADER = "🧹 SỔ TỰ XÓA 7 NGÀY (TOPIC 04 & 05)";

async function tgApi(token, method, payload) {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return resp.json().catch(() => ({ ok: false }));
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

module.exports = async (req, res) => {
  const token = (process.env.BOT_COPY_TOKEN || "").trim();
  if (!token) {
    return res.status(500).json({ ok: false, error: "BOT_COPY_TOKEN not configured" });
  }

  const nowHour = Math.floor(Date.now() / 3600000);
  const chatRes = await tgApi(token, "getChat", { chat_id: ADMIN_USER_ID });
  const pinned = chatRes && chatRes.ok && chatRes.result ? chatRes.result.pinned_message : null;
  if (!pinned || typeof pinned.text !== "string" || !pinned.text.includes(LEDGER_HEADER)) {
    return res.status(200).json({ ok: true, deleted: 0, tracked: 0, note: "Ledger not initialized yet" });
  }

  const entries = parseLedgerEntries(pinned.text);
  const expiredIds = entries.filter((e) => e.exp <= nowHour).map((e) => e.id);
  const remaining = entries.filter((e) => e.exp > nowHour);

  if (expiredIds.length > 0) {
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
    await tgApi(token, "editMessageText", {
      chat_id: ADMIN_USER_ID,
      message_id: pinned.message_id,
      parse_mode: "HTML",
      text: formatLedgerText(remaining),
    });
  }

  return res.status(200).json({ ok: true, deleted: expiredIds.length, tracked: remaining.length });
};
