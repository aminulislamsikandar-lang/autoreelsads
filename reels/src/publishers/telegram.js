'use strict';
const fs = require('fs');
const { ok } = require('./http');

// chatId: channel (@name / -100...) or the owner's private chat (preview).
async function sendVideo(cfg, chatId, videoPath, caption) {
  const t = cfg.telegram;
  if (!t.token || !chatId) throw new Error('Telegram not configured (TELEGRAM_BOT_TOKEN / chat id).');
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption.slice(0, 1024));
  form.append('supports_streaming', 'true');
  form.append('width', '1080'); form.append('height', '1920');
  form.append('video', new Blob([fs.readFileSync(videoPath)], { type: 'video/mp4' }), 'reel.mp4');
  const res = await ok(await fetch(`${t.base}/bot${t.token}/sendVideo`, { method: 'POST', body: form }), 'Telegram sendVideo');
  const j = await res.json();
  return { messageId: j.result?.message_id };
}
// Native Telegram quiz poll: needs no server, polls get far more engagement than plain posts.
async function sendQuiz(cfg, chatId, quiz) {
  const t = cfg.telegram;
  if (!t.token || !chatId) throw new Error('Telegram not configured (TELEGRAM_BOT_TOKEN / chat id).');
  const res = await ok(await fetch(`${t.base}/bot${t.token}/sendPoll`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId, question: quiz.question.slice(0, 300), options: quiz.options.map(o => o.slice(0, 100)),
      type: 'quiz', correct_option_id: quiz.correct, is_anonymous: true,
      explanation: `${quiz.explanation}`.slice(0, 200)
    })
  }), 'Telegram sendPoll');
  return { messageId: (await res.json()).result?.message_id };
}

async function notify(cfg, text) {
  const t = cfg.telegram;
  if (!t.token || !t.ownerChatId) return false;
  try {
    await ok(await fetch(`${t.base}/bot${t.token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: t.ownerChatId, text: text.slice(0, 1500) })
    }), 'Telegram sendMessage');
    return true;
  } catch { return false; }
}

module.exports = {
  sendQuiz, notify,
  quizPublish: (cfg, quiz) => sendQuiz(cfg, cfg.telegram.channelId, quiz),
  quizPreview: (cfg, quiz) => sendQuiz(cfg, cfg.telegram.ownerChatId, quiz),
  name: 'telegram',
  configured: cfg => !!(cfg.telegram.token && cfg.telegram.channelId),
  publish: (cfg, post) => sendVideo(cfg, cfg.telegram.channelId, post.videoPath, post.caption),
  preview: (cfg, post) => sendVideo(cfg, cfg.telegram.ownerChatId, post.videoPath, `PREVIEW (${post.id})\n\n${post.caption}`),
  previewConfigured: cfg => !!(cfg.telegram.token && cfg.telegram.ownerChatId)
};
