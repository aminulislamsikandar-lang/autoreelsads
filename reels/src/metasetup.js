'use strict';
// Turns a short-lived Facebook token into a long-lived one and lists your Pages with their Instagram ids + Page tokens.
// A Page token obtained from a long-lived user token does not expire.
async function discover({ appId, appSecret, shortToken, base = 'https://graph.facebook.com/v23.0' }, fetchImpl = fetch) {
  const get = async (url, what) => {
    const r = await fetchImpl(url);
    const j = await r.json();
    if (!r.ok) throw new Error(`${what} failed: ${j.error?.message || r.status}`);
    return j;
  };
  const ex = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: shortToken });
  const long = (await get(`${base}/oauth/access_token?${ex}`, 'Token exchange')).access_token;
  const q = new URLSearchParams({ fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100', access_token: long });
  const pages = (await get(`${base}/me/accounts?${q}`, 'Listing Pages')).data || [];
  return pages.map(p => ({ pageId: p.id, name: p.name, pageToken: p.access_token, igUserId: p.instagram_business_account?.id || null, igUsername: p.instagram_business_account?.username || null }));
}
module.exports = { discover };
