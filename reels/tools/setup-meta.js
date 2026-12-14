#!/usr/bin/env node
'use strict';
// Usage:  META_APP_ID=... META_APP_SECRET=... META_SHORT_TOKEN=... node tools/setup-meta.js
const { discover } = require('../src/metasetup');
const { META_APP_ID: appId, META_APP_SECRET: appSecret, META_SHORT_TOKEN: shortToken } = process.env;
if (!appId || !appSecret || !shortToken) {
  console.error('Set META_APP_ID, META_APP_SECRET and META_SHORT_TOKEN (a user token from Graph API Explorer with pages_show_list, pages_manage_posts, pages_read_engagement, instagram_basic, instagram_content_publish).');
  process.exit(1);
}
discover({ appId, appSecret, shortToken }).then(pages => {
  if (!pages.length) return console.log('No Pages found for this token. Make sure you selected your Page when granting permissions.');
  pages.forEach(p => console.log(`\nPage: ${p.name}\n  META_PAGE_ID=${p.pageId}\n  META_ACCESS_TOKEN=${p.pageToken}\n  META_IG_USER_ID=${p.igUserId || '(no Instagram account linked to this Page)'}${p.igUsername ? '   @' + p.igUsername : ''}`));
  console.log('\nAdd these as GitHub Secrets. Never share or commit them.');
}).catch(e => { console.error('\n' + e.message); process.exit(1); });
