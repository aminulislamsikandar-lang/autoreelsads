#!/usr/bin/env node
'use strict';
// Usage:  YT_CLIENT_ID=... YT_CLIENT_SECRET=... node tools/setup-youtube.js
const { getRefreshToken } = require('../src/oauth');
const { YT_CLIENT_ID: clientId, YT_CLIENT_SECRET: clientSecret } = process.env;
if (!clientId || !clientSecret) {
  console.error('Set YT_CLIENT_ID and YT_CLIENT_SECRET first (Google Cloud Console → APIs & Services → Credentials → OAuth client ID, type "Desktop app").');
  process.exit(1);
}
getRefreshToken({ clientId, clientSecret, onUrl: u => console.log('\n1. Open this link in your browser and allow access:\n\n' + u + '\n\n2. Waiting for you to finish (5 minutes)...') })
  .then(t => console.log(`\nDone. Add this as a GitHub Secret:\n\nYT_REFRESH_TOKEN=${t}\n\nKeep the Google OAuth consent screen "In production" (not "Testing"), otherwise this token stops working after 7 days.`))
  .catch(e => { console.error('\n' + e.message); process.exit(1); });
