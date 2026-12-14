# Orbit Reels — free Shorts/Reels automation

Question bank (`../questions.js`) → AI answer (Gemini free) → **2nd AI verifier** → Assamese/English voice → animated 1080x1920 video (ffmpeg + Skia canvas) → Telegram / YouTube Shorts / Instagram Reels / Facebook Reels. Saath mein roz **Telegram quiz polls**, aur ek **learning loop** jo views dekhkar sahi subjects ko zyada post karta hai.
GitHub Actions chalata hai (din mein 5 baar: 6:30am, 12:30pm, 4:30pm, 7:30pm, 9:30pm IST). Koi server ya paisa nahi chahiye.

## Install
Yeh alag repo hai (`autoreelsads`). Sawaal `orbit-firebase` se sirf padhe jaate hain. Dashboard `docs/` folder se GitHub Pages par chalta hai.
Local chalane ke liye `BANK_DIR` mein orbit-firebase folder ka path do.

## Telegram optional hai
Telegram ke bina bhi videos banti hain. Unhe GitHub Actions run ke **Artifacts** se download karo. Public posting ke liye `PLATFORMS=youtube,instagram,facebook` (jo lagaye ho) set karo. Telegram na ho to preview message, quiz poll aur alert nahi aayenge. Neeche ka Telegram step chhod sakte ho.

## Setup (is order mein)
1. **Telegram bot:** @BotFather → `/newbot` → token. Bot ko apne private chat mein `/start` bolo, apna chat id lo (@userinfobot). Ek public channel banao, bot ko admin banao.
2. **Gemini key:** aistudio.google.com → free API key. (Bina key ke sirf "question + app kholo" wale teaser videos bante hain.)
3. **GitHub → Settings → Secrets and variables → Actions**
   - Secrets: `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID`, `TELEGRAM_CHANNEL_ID`
   - Variables: `CLASSES=10`, `AUTO_PUBLISH=false`, `PLATFORMS=telegram`
4. Actions tab → **Reels automation → Run workflow** → pehle **doctor** tick karke chalao, sab ✔ ho to doobara bina doctor ke (count 1). Aapke private Telegram chat mein PREVIEW video aayegi.
5. **Pehle 3-7 din sirf preview dekho.** AI ke answers textbook ke hisaab se sahi hain ya nahi, voice/Assamese theek hai ya nahi, ye aap check karo.
6. Sab theek ho to `AUTO_PUBLISH=true` karo. Ab channel par apne aap post hoga.
7. Baad mein `PLATFORMS=telegram,youtube,instagram,facebook` aur unke secrets jodo (niche).

## Reach badhane wale settings (Variables mein daalo)
- `EXAM_DATE=YYYY-MM-DD`: pehle paper ki date. Har video par orange "59 DAYS LEFT" badge aata hai. Exam ke paas ye sabse zyada kaam karta hai.
- `CHANNEL_URL`: Telegram/WhatsApp channel link. End card aur caption dono mein dikhta hai. Reels mein link clickable nahi hota, isliye channel hi asli funnel hai.
- Har platform ka link alag (`utm_source=youtube/telegram/...`). App ke Google Analytics mein dikhega ki students kahan se aaye. Instagram caption mein "link in bio" aata hai, to bio mein app ka link zaroor rakho.
- `COURSES=c10-science-as,c10-maths,c10-social` se sirf Assamese-medium Class 10 par focus kar sakte ho.

## Advanced features (sab open-source, free)
- **Verifier:** pehle AI answer likhta hai, phir ek alag "strict teacher" pass use check karta hai. Galat/adhoora laga to video banta hi nahi (`VERIFY=false` se band). Sab skip ho jaaye to run FAIL dikhata hai taaki aapko pata chale.
- **Telegram quiz polls:** `QUIZ_PER_RUN=1` (default) har run mein channel par ek MCQ quiz poll daalta hai. Options shuffle hote hain, aur ek independent solve-check match kare tabhi post hota hai. `AUTO_PUBLISH=false` mein poll sirf aapko aata hai.
- **Learning loop:** `YT_API_KEY` (YouTube Data API key, sirf read) daalo. System 48 ghante baad har video ke views padhta hai, aur ~10 videos ke baad Thompson sampling se zyada chalne wale courses ko zyada post karta hai (20% exploration, koi course bhookha nahi rehta). `npm run metrics` course-wise average views dikhata hai. `BANDIT=false` se band.
- **Animation:** har scene mein text slide-in (`ANIMATE=false` se band).
- **Open-source voice:** `TTS_PROVIDER=command,edge` + `TTS_COMMAND` se koi bhi local TTS lagao (Piper, Indic Parler-TTS...). `tools/indic_parler_tts.py` ek **experimental** example hai (AI4Bharat Indic Parler-TTS). Ye yahan test nahi hua, model bada hai, CPU par slow. Model card par license zaroor padho. Fail ho to edge-tts, phir captions-only par fallback.

## Assamese voice
`pipx install edge-tts` ke baad `edge-tts --list-voices | grep as-IN` chalao. Voice mile to `VOICE_AS` variable mein daalo. Voice na mile ya fail ho to video **captions-only** ban jaati hai (crash nahi hota).

## YouTube Shorts
1. Google Cloud Console → naya project → **YouTube Data API v3** enable.
2. OAuth consent screen → **Publish app ("In production")**. Agar "Testing" mein chhoda to refresh token **7 din mein expire** ho jaata hai.
3. Credentials → OAuth client ID → type **Desktop app** → `YT_CLIENT_ID`, `YT_CLIENT_SECRET`.
4. Apne computer par (`reels/` ke andar): `YT_CLIENT_ID=... YT_CLIENT_SECRET=... npm run setup:youtube` → link kholo, allow karo → terminal `YT_REFRESH_TOKEN` dikha dega. Teeno GitHub Secrets mein daalo.
5. Optional (learning loop): ek alag API key (YouTube Data API, read-only) → `YT_API_KEY`.
Dhyan do: Google ki policy mein unaudited API project se upload hui videos private lock ho sakti hain. Current rule YouTube API Services audit page par check karo. Free quota ~6 uploads/din.

## Instagram + Facebook
1. Instagram account **Professional** (Creator/Business) ho aur Facebook Page se linked ho.
2. developers.facebook.com → app banao. Graph API Explorer se ek **user token** lo (permissions: `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish`).
3. `META_APP_ID=... META_APP_SECRET=... META_SHORT_TOKEN=... npm run setup:meta` → ye long-lived token lekar aapke Pages, `META_PAGE_ID`, `META_ACCESS_TOKEN` (Page token, expire nahi hota) aur `META_IG_USER_ID` print karega. GitHub Secrets mein daalo.
Apne hi account ke liye app Development mode mein usually kaam karta hai.

## Health check aur alerts
- `npm run doctor` (ya GitHub Actions → Run workflow → **doctor** tick karo): ffmpeg, fonts, question bank, Gemini key, Telegram bot/channel, YouTube login, Meta token/Page/Instagram sab check karke ✔/⚠/✘ dikhata hai. Pehle ye chalao.
- Koi platform fail ho, token expire ho, ya AI saare questions skip kar de to aapko **private Telegram chat mein ⚠️ alert** aata hai, aur workflow bhi FAIL dikhta hai.
- Gemini 429/503 par ek baar wait karke dobara try karta hai.

## Local commands (`reels/` ke andar)
```
npm install
npm run stats        # kitne questions eligible / baaki
npm run dry          # 1 video banao, kahin bhejo nahi (out/ mein dekho)
npm run doctor       # sab kuch check karo (pehle ye)
npm run quiz         # 1 quiz banao, kahin bhejo nahi
npm run metrics      # YouTube views update + course-wise report
npm test             # ~25 tests, ~4 min (mock servers + real renders)
```

## Kaise kaam karta hai
- Sirf figure/table-free, 12–260 character ke questions; Arabic/Hindi/Assamese-language subjects abhi excluded (`EXCLUDE_SUBJECTS`).
- Courses ke beech rotation, har course mein book order. Ek question dobara nahi aata.
- AI "confident: false" bole to question skip hota hai.
- Publish fail ho to question dobara try hota hai; history `reels-state` branch par `history.json` mein rehti hai.

## Abhi tak live test nahi hua
Render, picker, AI parsing, state aur har publisher ka request-flow mock servers par test hua hai. Asli YouTube/Meta/Telegram/Gemini/edge-tts calls aapki keys ke saath pehli baar chalenge. Pehle `AUTO_PUBLISH=false` par rakho.
