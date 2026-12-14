'use strict';
const path = require('path');
const list = (v, d = '') => String(v == null || v === '' ? d : v).split(',').map(s => s.trim()).filter(Boolean);

function loadConfig(env = process.env) {
  const root = path.resolve(__dirname, '..');
  return {
    root,
    bankDir: path.resolve(env.BANK_DIR || path.join(root, '..')),
    outDir: path.resolve(env.OUT_DIR || path.join(root, 'out')),
    stateDir: path.resolve(env.STATE_DIR || path.join(root, 'state')),
    classes: list(env.CLASSES, '10'),
    courses: list(env.COURSES),                       // e.g. c10-science-as,c10-maths  (empty = all eligible)
    excludeSubjects: list(env.EXCLUDE_SUBJECTS, 'Arabic,Hindi,Assamese').map(s => s.toLowerCase()),
    appUrl: env.APP_URL || 'https://orbittutorial.web.app',
    autoPublish: env.AUTO_PUBLISH === 'true',          // false = only send preview to owner's Telegram
    platforms: list(env.PLATFORMS, 'telegram'),        // telegram,youtube,instagram,facebook
    maxSeconds: Number(env.MAX_SECONDS || 45),
    channelUrl: env.CHANNEL_URL || '',                 // Telegram / WhatsApp channel link shown on the end card + caption
    examDate: env.EXAM_DATE || '',                     // YYYY-MM-DD of the first paper -> "HSLC • 58 DAYS LEFT" badge
    examName: env.EXAM_NAME || 'HSLC',
    extraTags: list(env.EXTRA_TAGS),
    pollMs: Number(env.POLL_MS || 5000),
    ttsProviders: list(env.TTS_PROVIDER, 'edge'),      // tried in order: command,edge  (none = captions only)
    ttsCommand: env.TTS_COMMAND || '',                 // e.g. python tools/indic_parler_tts.py --text-file {text_file} --out {out}
    ttsTimeoutMs: Number(env.TTS_TIMEOUT_MS || 180000),
    animate: env.ANIMATE !== 'false',
    verify: env.VERIFY !== 'false',                    // second AI pass checks the answer before posting
    bandit: env.BANDIT !== 'false',                    // learn which courses get more views
    metricsAgeHours: Number(env.METRICS_AGE_HOURS || 48),
    voices: { as: env.VOICE_AS || 'as-IN-YashicaNeural', en: env.VOICE_EN || 'en-IN-NeerjaNeural' },
    gemini: {
      keys: list(env.GEMINI_API_KEYS || env.GEMINI_API_KEY),
      models: list(env.GEMINI_MODELS || env.GEMINI_MODEL, 'gemini-3.5-flash,gemini-3.5-flash-lite'),
      verifyModels: list(env.GEMINI_VERIFY_MODELS, env.GEMINI_MODELS || env.GEMINI_MODEL || 'gemini-3.5-flash,gemini-3.5-flash-lite'),
      base: env.GEMINI_BASE || 'https://generativelanguage.googleapis.com',
      retryMs: env.GEMINI_RETRY_MS === undefined || env.GEMINI_RETRY_MS === '' ? 3000 : Number(env.GEMINI_RETRY_MS)
    },
    telegram: {
      base: env.TELEGRAM_BASE || 'https://api.telegram.org',
      token: env.TELEGRAM_BOT_TOKEN, ownerChatId: env.TELEGRAM_OWNER_CHAT_ID, channelId: env.TELEGRAM_CHANNEL_ID
    },
    youtube: {
      uploadBase: env.YT_UPLOAD_BASE || 'https://www.googleapis.com',
      tokenUrl: env.YT_TOKEN_URL || 'https://oauth2.googleapis.com/token',
      clientId: env.YT_CLIENT_ID, clientSecret: env.YT_CLIENT_SECRET, refreshToken: env.YT_REFRESH_TOKEN,
      privacy: env.YT_PRIVACY || 'public',
      apiKey: env.YT_API_KEY, dataBase: env.YT_DATA_BASE || 'https://www.googleapis.com'
    },
    meta: {
      base: env.GRAPH_BASE || `https://graph.facebook.com/${env.META_GRAPH_VERSION || 'v23.0'}`,
      token: env.META_ACCESS_TOKEN, pageId: env.META_PAGE_ID, igUserId: env.META_IG_USER_ID
    }
  };
}
module.exports = { loadConfig };
