/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars -- test replies, and helpers kept for the parked tests */
// The scraper: links, sources, backups and what protects the numbers and keys. No test touches a real service.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { MockNet } from './helpers/mock-net';

process.env.APIFY_TOKEN = 'SECRET-APIFY';
process.env.SCRAPECREATORS_KEY = 'SECRET-SC';
process.env.CACHE_MS = '0';
process.env.BATCH_WINDOW_MS = '1';

const { parseLink } = await import('../src/lib/instagram-stats/links');
const { parseCount } = await import('../src/lib/instagram-stats/sources');
const { scrape } = await import('../src/lib/instagram-stats/scrape');
const { RefusedLink } = await import('../src/lib/instagram-stats/types');

const CODE = 'DZN3mhZBQ_Q';
const REEL = `https://www.instagram.com/reel/${CODE}/`;
let net: MockNet;
beforeEach(() => {
  net = new MockNet();
});
afterEach(() => net.close());

const actors = () => net.get('https://api.apify.com');
const sc = () => net.get('https://api.scrapecreators.com');
const LIVE = { shortCode: CODE, ownerUsername: 'owner1', likesCount: 127, commentsCount: 16, videoPlayCount: 7497 };
const SHARES = { code: CODE, user: { username: 'owner1' }, metrics: { like_count: 100, comment_count: 10, share_count: 44, repost_count: 5, save_count: 5, play_count: 7000 } };
const ACCOUNT = { data: { user: { username: 'owner1', edge_followed_by: { count: 1437 }, edge_follow: { count: 198 }, edge_owner_to_timeline_media: { count: 352 } } } };
const live = (body: unknown = [LIVE], status = 200) => actors().intercept({ path: /instagram-scraper/, method: 'POST' }).reply(status, body as object);
const shares = (body: unknown = [SHARES], status = 200) => actors().intercept({ path: /data-slayer/, method: 'POST' }).reply(status, body as object);
const account = (body: unknown = ACCOUNT, status = 200) => sc().intercept({ path: /\/profile\?/, method: 'GET' }).reply(status, body as object);
const noAccount = { noAccount: true };

// ---- Links ----
for (const form of [
  REEL, `https://www.instagram.com/reel/${CODE}`, `https://instagram.com/reel/${CODE}/`, `www.instagram.com/reel/${CODE}/`, `instagram.com/reel/${CODE}`,
  `https://WWW.INSTAGRAM.COM/reel/${CODE}/`, `https://www.instagram.com/reels/${CODE}/`, `https://m.instagram.com/reel/${CODE}/`,
  `${REEL}?igsh=MzRlODBiNWFlZA==`, `${REEL}?utm_source=ig_web_copy_link#c`, `https://www.instagram.com/natgeo/reel/${CODE}/`, `${REEL}c/1789/`, `${REEL}liked_by/`,
  `https://www.instagram.com/accounts/login/?next=/reel/${CODE}/`, `https://l.instagram.com/?u=${encodeURIComponent(REEL)}&e=a`,
  `  ${REEL}  `, `​${REEL}​`, `<${REEL}>`, `"${REEL}"`, `Check this ${REEL}?igsh=abc so good!`, `see (${REEL}).`, `reel/${CODE}`,
]) {
  test(`same reel: ${JSON.stringify(form)}`, () => {
    const link = parseLink(form);
    assert.deepEqual([link.shortcode, link.url, link.kind], [CODE, REEL, 'reel']);
  });
}

test('posts, profiles and share links', () => {
  for (const f of ['https://www.instagr.am/p/DZxvMgyH8yR/', 'https://www.instagram.com/p/DZxvMgyH8yR/?img_index=2']) assert.equal(parseLink(f).url, 'https://www.instagram.com/p/DZxvMgyH8yR/');
  for (const f of ['natgeo', '@natgeo', 'https://www.instagram.com/NatGeo/?hl=en', 'https://www.instagram.com/natgeo/reels/', 'https://www.instagram.com/_u/natgeo/']) assert.equal(parseLink(f).username, 'natgeo', f);
  for (const f of ['instagram', 'natgeo_instagram', 'https://www.instagram.com/constructor/']) assert.equal(parseLink(f).kind, 'profile', f);
  assert.equal(parseLink('https://www.instagram.com/share/reel/BAC6cDeb_-/?igsh=x').url, 'https://www.instagram.com/share/reel/BAC6cDeb_-/');
});

for (const [form, why] of [
  ['https://www.instagram.com/stories/natgeo/123/', /Story link/], ['https://www.instagram.com/stories/highlights/1/', /Highlight/], ['https://www.instagram.com/natgeo/live/', /Live video/],
  ['https://www.instagram.com/reels/audio/1/', /audio page/], ['https://www.instagram.com/explore/tags/x/', /Explore/], ['https://www.instagram.com/', /home page/], ['https://www.linkedin.com/posts/a', /Only Instagram/],
] as const) test(`refused with the reason: ${form}`, () => assert.throws(() => parseLink(form), why));

test('lookalikes, tricks and huge input are refused quickly', () => {
  const start = Date.now();
  for (const bad of [
    'https://notinstagram.com/p/abcdefghijk/', 'https://instagram.com.evil.io/p/abcdefghijk/', 'https://evil.io/?x=instagram.com/p/abcdefghijk', 'https://evil.example#instagram.com/p/AAAAAAAAAAA/',
    'https://evil.example/,instagram.com/p/ABCDE/', 'https://evil.example/(instagram.com/p/ABCDE/', 'https://www.instagram.com/p/AAAAA/%2e%2e/%2e%2e/p/BBBBB/', 'https://www.instagram.com/.../', '..', 'hello world',
    'https://www.instagram.com/p/<script>/', 'https://www.instagram.com/challenge/', 'https://www.instagram.com/login/', `https://www.instagram.com/p/${'a'.repeat(5000)}/`, `https://instagram.com/${'.'.repeat(400000)}x`,
    `https://www.instagram.com/accounts?next=${'/accounts?next='.repeat(10)}/natgeo`,
  ]) assert.throws(() => parseLink(bad), RefusedLink, bad.slice(0, 60));
  assert.ok(Date.now() - start < 300);
});

// ---- Counts ----
test('only a real count passes, and 0 is a real count', () => {
  for (const [v, want] of [[0, 0], ['0', 0], [5, 5], ['12', 12]] as const) assert.equal(parseCount(v), want);
  for (const v of [-1, '', 'abc', '12abc', 1.5, NaN, Infinity, '9'.repeat(400), null, undefined, {}, [], false]) assert.equal(parseCount(v), undefined, String(v));
  assert.ok(Object.is(parseCount(-0), 0));
});

test('a real 0 stays 0, empty stays empty, and a hidden count is not shown even as 0', async () => {
  live([{ ...LIVE, likesCount: 0, commentsCount: 0 }]);
  shares([{ ...SHARES, metrics: { share_count: '0', repost_count: 0 } }]);
  let r = await scrape(REEL, noAccount);
  for (const m of ['likes', 'comments', 'shares', 'reposts']) assert.equal(r.metrics[m].value, 0, m);

  live();
  shares([{ ...SHARES, metrics: { share_count: null, repost_count: 'many' } }]);
  r = await scrape(REEL, noAccount);
  assert.equal(r.metrics.shares.value, null);
  assert.match(r.metrics.shares.note!, /may still show on Instagram/);
  assert.equal(r.metrics.reposts.value, null);

  live();
  shares([{ ...SHARES, share_count_disabled: true, metrics: { share_count: 0, repost_count: 3 } }]);
  r = await scrape(REEL, noAccount);
  assert.equal(r.metrics.shares.value, null);
  assert.match(r.metrics.shares.note!, /hidden/);
  assert.equal(r.metrics.reposts.value, 3);
});

// ---- The route ----
// PARKED: scrapecreators, PARKED: followers
// test('live likes from Apify, shares from the actor, followers from ScrapeCreators', async () => {
//   live();
//   shares();
//   account();
//   const r = await scrape(REEL);
//   assert.deepEqual([r.metrics.likes.value, r.metrics.likes.source, r.metrics.likes.mayLag], [127, 'apify', undefined]);
//   assert.deepEqual([r.metrics.shares.value, r.metrics.shares.source, r.metrics.shares.mayLag], [44, 'postdetails', true]);
//   assert.deepEqual([r.metrics.followers.value, r.metrics.followers.source], [1437, 'scrapecreators']);
//   assert.equal(r.owner, 'owner1');
//   assert.equal(r.metrics.shares.source, 'postdetails');
// });

test('live likes from Apify, shares from the actor', async () => {
  live();
  shares();
  const r = await scrape(REEL);
  assert.deepEqual([r.metrics.likes.value, r.metrics.likes.source, r.metrics.likes.mayLag], [127, 'apify', undefined]);
  assert.deepEqual([r.metrics.shares.value, r.metrics.shares.source, r.metrics.shares.mayLag], [44, 'postdetails', true]);
  assert.equal(r.metrics.followers, undefined);
  assert.equal(r.owner, 'owner1');
  assert.equal(r.metrics.shares.source, 'postdetails');
});

// PARKED: scrapecreators, PARKED: followers
// test('backups: each job falls through in order, and a total failure says so', async () => {
//   live({ error: { message: 'down' } }, 500);
//   sc().intercept({ path: /\/post/, method: 'GET' }).reply(200, { data: { xdt_shortcode_media: { shortcode: CODE, owner: { username: 'owner1' }, edge_media_preview_like: { count: 127 }, comment_count: 16 } } });
//   shares({ error: { message: 'actor down' } }, 500);
//   actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(200, [SHARES]);
//   let r = await scrape(REEL, noAccount);
//   assert.deepEqual([r.metrics.likes.source, r.metrics.shares.source], ['scrapecreators', 'postmetrics']);
//   assert.ok(r.sources.some((s) => s.error === 'actor down'));
// 
//   live([], 200);
//   sc().intercept({ path: /\/post/, method: 'GET' }).reply(500, { message: 'down' });
//   shares();
//   r = await scrape(REEL, noAccount);
//   assert.deepEqual([r.metrics.likes.value, r.metrics.likes.mayLag], [100, true]);
//   assert.match(r.metrics.likes.note!, /behind/);
// 
//   actors().intercept({ path: /run-sync/, method: 'POST' }).reply(500, { error: { message: 'down' } }).persist();
//   sc().intercept({ path: /\/post/, method: 'GET' }).reply(500, { message: 'down' });
//   r = await scrape(REEL);
//   assert.equal(r.metrics.shares.value, null);
//   assert.match(r.metrics.shares.note!, /could not be checked/);
//   assert.ok(r.warnings.some((w) => /owner could not/.test(w)));
// });

test('backups: the shares job falls through in order, likes fall back to an actor marked, and a total failure says so', async () => {
  live({ error: { message: 'down' } }, 400);
  shares({ error: { message: 'actor down' } }, 400);
  actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(200, [SHARES]);
  let r = await scrape(REEL, noAccount);
  assert.deepEqual([r.metrics.likes.source, r.metrics.likes.mayLag, r.metrics.shares.source], ['postmetrics', true, 'postmetrics']);
  assert.ok(r.sources.some((s) => s.error === 'actor down'));

  live([], 200);
  shares();
  r = await scrape(REEL, noAccount);
  assert.deepEqual([r.metrics.likes.value, r.metrics.likes.mayLag], [100, true]);
  assert.match(r.metrics.likes.note!, /behind/);

  actors().intercept({ path: /run-sync/, method: 'POST' }).reply(400, { error: { message: 'down' } }).persist();
  r = await scrape(REEL);
  assert.equal(r.metrics.shares.value, null);
  assert.match(r.metrics.shares.note!, /could not be checked/);
});

// PARKED: scrapecreators, PARKED: followers
// test('a reply for a different post or account is rejected, even with one link', async () => {
//   live([{ ...LIVE, shortCode: 'OTHERPOST99', likesCount: 999999 }]);
//   shares([{ ...SHARES, code: 'OTHERPOST99' }]);
//   actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(200, []);
//   sc().intercept({ path: /\/post/, method: 'GET' }).reply(200, { data: { xdt_shortcode_media: { shortcode: 'OTHERPOST99', edge_media_preview_like: { count: 1 } } } });
//   assert.equal((await scrape(REEL, noAccount)).metrics.likes.value, null);
// 
//   account({ data: { user: { username: 'someoneelse', edge_followed_by: { count: 42 } } } });
//   actors().intercept({ path: /instagram-scraper/, method: 'POST' }).reply(200, [{ username: 'someoneelse', followersCount: 42 }]);
//   assert.equal((await scrape('natgeo')).metrics.followers.value, null);
// });

test('a reply for a different post is rejected, even with one link', async () => {
  live([{ ...LIVE, shortCode: 'OTHERPOST99', likesCount: 999999 }]);
  shares([{ ...SHARES, code: 'OTHERPOST99' }]);
  actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(200, []);
  assert.equal((await scrape(REEL, noAccount)).metrics.likes.value, null);
});

test('a profile link is refused with the reason, and no paid call runs', async () => {
  await assert.rejects(scrape('natgeo'), RefusedLink);
  await assert.rejects(scrape('https://www.instagram.com/natgeo/'), /Followers and following are switched off/);
});

test('links arriving together share one run, and each keeps its own numbers', async () => {
  let runs = 0;
  actors().intercept({ path: /data-slayer/, method: 'POST' }).reply(() => (runs++, { statusCode: 200, data: JSON.stringify([{ code: 'BBBBBBBBBBB', metrics: { share_count: 20 } }, null, { code: 'AAAAAAAAAAA', metrics: { share_count: 10 } }]) }));
  actors().intercept({ path: /instagram-scraper/, method: 'POST' }).reply(200, []);
  sc().intercept({ path: /\/post/, method: 'GET' }).reply(200, {}).persist();
  const [a, b] = await Promise.all([scrape('https://www.instagram.com/p/AAAAAAAAAAA/', noAccount), scrape('https://www.instagram.com/reel/BBBBBBBBBBB/', noAccount)]);
  assert.equal(runs, 1);
  assert.deepEqual([a.metrics.shares.value, b.metrics.shares.value], [10, 20]);
});

// PARKED: scrapecreators, PARKED: followers
// test('a typed username never decides whose followers are shown, and owner conflicts hide them', async () => {
//   live([{ ...LIVE, ownerUsername: 'realowner' }]);
//   shares([{ ...SHARES, user: { username: 'realowner' } }]);
//   let asked = '';
//   sc().intercept({ path: (p) => ((asked = p), p.includes('/profile')), method: 'GET' }).reply(200, { data: { user: { username: 'realowner', edge_followed_by: { count: 7 } } } });
//   const r = await scrape(`https://www.instagram.com/victim/reel/${CODE}/`);
//   assert.equal(r.owner, 'realowner');
//   assert.ok(asked.includes('realowner'));
// 
//   live([{ ...LIVE, ownerUsername: 'bob' }]);
//   shares([{ ...SHARES, user: { username: 'alice' } }]);
//   account({ data: { user: { username: 'alice', edge_followed_by: { count: 111 } } } });
//   const c = await scrape(REEL);
//   assert.equal(c.owner, undefined);
//   assert.equal(c.metrics.followers.value, null);
//   assert.ok(c.warnings.some((w) => /disagree/.test(w)));
// });

test('a typed username never decides the owner, and owners that disagree are not shown', async () => {
  live([{ ...LIVE, ownerUsername: 'realowner' }]);
  shares([{ ...SHARES, user: { username: 'realowner' } }]);
  assert.equal((await scrape(`https://www.instagram.com/victim/reel/${CODE}/`)).owner, 'realowner');

  live([{ ...LIVE, ownerUsername: 'bob' }]);
  shares([{ ...SHARES, user: { username: 'alice' } }]);
  const c = await scrape(REEL);
  assert.equal(c.owner, undefined);
  assert.ok(c.warnings.some((w) => /disagree/.test(w)));
});

test('a share link follows same-site redirects, and system pages are never read as accounts', async () => {
  const ig = net.get('https://www.instagram.com');
  ig.intercept({ path: '/share/abcde/', method: 'GET' }).reply(302, '', { headers: { location: `/reel/${CODE}/` } });
  ig.intercept({ path: `/reel/${CODE}/`, method: 'GET' }).reply(200, 'ok');
  live();
  shares();
  assert.equal((await scrape('https://www.instagram.com/share/abcde', noAccount)).link.shortcode, CODE);

  ig.intercept({ path: '/share/abcde/', method: 'GET' }).reply(302, '', { headers: { location: '/somebody/' } });
  ig.intercept({ path: '/somebody/', method: 'GET' }).reply(200, '<html></html>');
  await assert.rejects(scrape('https://www.instagram.com/share/abcde'), /did not reveal/);

  ig.intercept({ path: '/share/abcde/', method: 'GET' }).reply(302, '', { headers: { location: 'https://evil.example/x' } });
  await assert.rejects(scrape('https://www.instagram.com/share/abcde'), /did not reveal/);
});

test('keys, escape codes and huge errors from a service never reach the output', async () => {
  live({ error: { message: `bad token SECRET-APIFY \u001b[2J\nWARNING: forged ${'x'.repeat(5000)}` } }, 400);
  sc().intercept({ path: /\/post/, method: 'GET' }).reply(400, { message: 'bad secret-sc' });
  shares([{ ...SHARES, product_type: 'clips\n\nfake row\u001b[2J' }]);
  const r = await scrape(REEL, noAccount);
  const text = JSON.stringify(r);
  assert.ok(!/SECRET/i.test(text), text.slice(0, 200));
  assert.ok(!text.includes('\\u001b') && !/\\nfake row/.test(text) && !/\\nWARNING: forged/.test(text));
  assert.ok(r.sources.every((s) => (s.error ?? '').length <= 300));
});

test('a very large reply is cut off', async () => {
  live('x'.repeat(11 * 1024 * 1024));
  shares();
  const r = await scrape(REEL, noAccount);
  assert.match(r.sources.find((s) => s.name === 'apify')!.error!, /too large/);
});

test('numbers arrive as sources answer, and an actor likes number never flashes up', async () => {
  actors().intercept({ path: /data-slayer/, method: 'POST' }).reply(200, [SHARES]);
  actors().intercept({ path: /instagram-scraper/, method: 'POST' }).reply(200, [LIVE]).delay(40);
  // PARKED: followers
  // account();
  const updates: any[] = [];
  const final = await scrape(REEL, { onUpdate: (r) => updates.push(r) });
  assert.ok(updates.length >= 2);
  assert.equal(updates[0].metrics.shares.value, 44);
  assert.equal(updates[0].metrics.likes, undefined, 'the actor said 100, and that must not show');
  assert.ok(updates.every((u) => u.metrics.likes === undefined || u.metrics.likes.value === 127));
  // PARKED: followers
  // assert.ok(updates.some((u) => u.metrics.followers?.value === 1437 && u.metrics.likes === undefined), 'followers must not wait for the slowest source');
  assert.equal(final.metrics.likes.value, 127);
});

test('if the live sources fail, the actor likes number appears only at the end, marked', async () => {
  live([], 200);
  sc().intercept({ path: /\/post/, method: 'GET' }).reply(400, { message: 'down' });
  shares();
  const updates: any[] = [];
  const final = await scrape(REEL, { noAccount: true, onUpdate: (r) => updates.push(r) });
  assert.ok(updates.every((u) => u.metrics.likes === undefined));
  assert.deepEqual([final.metrics.likes.value, final.metrics.likes.mayLag], [100, true]);
});

// ---- The first source (postmetrics): one run for all five numbers, with backups only on failure or a gap ----
// The checker is now the last backup (after postdetails), but its fixtures stay for the backup tests.
const CHECKED = { url: REEL, shortCode: CODE, inputUrl: REEL, type: 'reel', productType: 'clips', ownerUsername: 'owner1', takenAt: '2026-01-01T00:00:00Z', views: 7498, likes: 127, comments: 16, shares: 44, reposts: 5, saves: 5, likesHidden: false };
const checked = (body: unknown = [CHECKED], status = 200) => actors().intercept({ path: /reel-views-checker/, method: 'POST' }).reply(status, body as object);
const PM = { code: CODE, user: { username: 'owner1' }, product_type: 'clips', taken_at: 1767225600, metrics: { like_count: 127, comment_count: 16, share_count: 44, repost_count: 5, save_count: 5, play_count: 7498 } };
const pm = (body: unknown = [PM], status = 200) => actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(status, body as object);
const pmMetrics = (metrics: object, extra: object = {}) => [{ ...PM, ...extra, metrics }];
const values = (r: any) => ['views', 'likes', 'comments', 'shares', 'reposts'].map((m) => r.metrics[m]?.value);
const PHOTO = `https://www.instagram.com/p/${CODE}/`;

test('postmetrics gives all five numbers, on pinned build 1.0.6 with a spending cap, and no backup runs', async () => {
  let path = '';
  actors().intercept({ path: (p) => /patient_discovery/.test(p) && ((path = p), true), method: 'POST' }).reply(200, [PM]);
  const r = await scrape(REEL, noAccount);
  assert.deepEqual(values(r), [7498, 127, 16, 44, 5]);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']); // Any backup call would show here, and would fail: none is mocked.
  assert.equal(r.complete, true);
  assert.match(path, /build=1\.0\.6(&|$)/);
  assert.match(path, /maxTotalChargeUsd=0\.015/);
  assert.equal(net.count(/instagram-scraper|data-slayer|reel-views-checker/), 0);
});

test('a real 0 from postmetrics stays 0, and a photo with no views or shares is a dash with no backup paid for', async () => {
  pm(pmMetrics({ like_count: 0, comment_count: 16, repost_count: 0 }, { product_type: 'feed' }));
  const r = await scrape(PHOTO, noAccount);
  assert.deepEqual(values(r), [null, 0, 16, null, 0]);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
  assert.equal(r.complete, true);
});

// Each way the first source can fail. The checker is not mocked: postdetails answers, so it must never run (an unexpected call would fail it, and assertAllUsed catches a mock the run never reached).
for (const [why, reply] of [
  ['a run that fails', () => pm({ error: { message: 'capped' } }, 400)],
  ['a row with some other error and no numbers', () => pm([{ code: CODE, error: 'blocked' }])],
  ['a reply for a different post', () => pm([{ ...PM, code: 'XXXXXXXXXXX' }])],
  ['a reel with no views', () => pm(pmMetrics({ like_count: 127, comment_count: 16, share_count: 44, repost_count: 5 }))],
  ['a row with no likes or comments', () => pm(pmMetrics({ share_count: 44, repost_count: 5, play_count: 7498 }))],
  ['a reel with likes and views but nothing else', () => pm(pmMetrics({ like_count: 127, play_count: 7498 }))],
  ['a reel missing only shares', () => pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5, play_count: 7498 }))],
  ['a row with numbers but no post ID', () => pm([{ ...PM, code: undefined, metrics: { ...PM.metrics, like_count: 999999 } }])],
  ['an empty reply, as from a used-up daily cap', () => pm([])],
] as const) {
  test(`the backups take over after ${why}, and the answer counts as complete`, async () => {
    reply();
    live();
    shares();
    const r = await scrape(REEL, noAccount);
    net.assertAllUsed();
    assert.equal(r.sources[0].name, 'postmetrics');
    assert.ok(r.sources[0].error, 'the first source must have failed');
    assert.deepEqual(values(r).slice(1), [127, 16, 44, 5]);
    assert.ok([7497, 7498].includes(r.metrics.views.value!));
    assert.deepEqual(r.sources.filter((s) => !s.error).map((s) => s.name).sort(), ['apify', 'postdetails']);
    assert.equal(net.count(/reel-views-checker/), 0);
    assert.equal(r.complete, true);
  });
}

test('if the first source and part of the backups fail, the answer is not complete', async () => {
  checked({ error: { message: 'down' } }, 400);
  live();
  shares({ error: { message: 'down' } }, 400);
  actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(400, { error: { message: 'down' } });
  const r = await scrape(REEL, noAccount);
  assert.deepEqual(values(r), [7497, 127, 16, null, null]);
  assert.equal(r.complete, false);
});

test('when everything fails no number is invented, and the keys stay out of the message', async () => {
  checked({ error: { message: 'token SECRET-APIFY refused' } }, 400);
  live({ error: { message: 'down' } }, 400);
  shares({ error: { message: 'down' } }, 400);
  actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(400, { error: { message: 'down' } });
  const r = await scrape(REEL, noAccount);
  assert.deepEqual(values(r), [null, null, null, null, null]);
  assert.equal(r.complete, false);
  assert.ok(!JSON.stringify(r).includes('SECRET-APIFY'));
});

test('hidden likes from postmetrics show as hidden, never 0, and no backup runs', async () => {
  pm(pmMetrics({ like_count: 0, comment_count: 16, share_count: 44, repost_count: 5 }, { like_and_view_counts_disabled: true }));
  const r = await scrape(REEL, noAccount);
  assert.deepEqual([r.metrics.likes.value, r.metrics.views.value], [null, null]);
  assert.match(r.metrics.likes.note!, /hidden/);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
  assert.equal(r.complete, true);
});

test('30 links at once go out as two checker runs of at most 25, and each row reaches its own link', async () => {
  const codes = Array.from({ length: 30 }, (_, i) => `DZN3mhZBQ${String(i).padStart(2, '0')}`);
  const sizes: number[] = [];
  actors().intercept({ path: /reel-views-checker/, method: 'POST' }).reply(200, (opts: any) => {
    const { urls } = JSON.parse(opts.body);
    sizes.push(urls.length);
    return urls.map((u: string) => ({ ...CHECKED, url: u, shortCode: u.split('/').filter(Boolean).pop(), likes: Number(u.slice(-3, -1)) }));
  }).persist();
  const reports = await Promise.all(codes.map((c) => scrape(`https://www.instagram.com/reel/${c}/`, noAccount)));
  assert.deepEqual(sizes.sort((a, b) => b - a), [25, 5]);
  reports.forEach((r, i) => assert.equal(r.metrics.likes.value, i));
});

// postmetrics can't tell "gone" from "no row", so a missing row is a plain failure: every backup is paid for, and only the checker (last) can say not found.
test('a post postmetrics returns nothing for runs every backup, the checker reports it not found, and it is never shown as 0', async () => {
  pm([]);
  live([]);
  shares([]);
  checked([{ input: `${REEL}?igsh=1`, error: 'not_found', scrapedAt: 'x' }]);
  const r = await scrape(REEL, noAccount);
  assert.deepEqual(r.sources.map((s) => s.name).sort(), ['apify', 'checker', 'postdetails', 'postmetrics']);
  assert.ok(r.sources.every((s) => s.error));
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /No result for this link/);
  assert.match(r.sources.find((s) => s.name === 'checker')!.error!, /could not be found/);
  assert.deepEqual(values(r), [null, null, null, null, null]);
  assert.deepEqual([r.notFound, r.complete], [true, false]);
});


test('a hidden count beats a number from any other source, for likes and views', async () => {
  pm({ error: { message: 'down' } }, 400);
  shares([{ ...SHARES, like_and_view_counts_disabled: true, metrics: { comment_count: 10, share_count: 44, repost_count: 5 } }]);
  live([{ ...LIVE, likesCount: 0, videoPlayCount: 0 }]);
  const r = await scrape(REEL, noAccount);
  net.assertAllUsed();
  assert.deepEqual([r.metrics.likes.value, r.metrics.views.value], [null, null]);
  assert.match(r.metrics.likes.note!, /hidden/);
  assert.equal(r.complete, true);
});

test('backups giving one number each are not complete', async () => {
  pm({ error: { message: 'down' } }, 400);
  live([{ shortCode: CODE, ownerUsername: 'owner1', likesCount: 127 }]);
  shares([{ code: CODE, user: { username: 'owner1' }, metrics: { share_count: 44 } }]);
  const r = await scrape(REEL, noAccount);
  net.assertAllUsed();
  assert.equal(net.count(/reel-views-checker/), 0);
  assert.equal(r.complete, false);
});

test('the daily limit stops a link before anything is paid, and stops backups too', async () => {
  const none = await scrape(REEL, { ...noAccount, budget: () => false });
  assert.deepEqual([none.sources, none.budgetStopped, none.complete], [[], true, false]);

  pm({ error: { message: 'down' } }, 400);
  const reserved: number[] = [];
  const some = await scrape(REEL, { ...noAccount, budget: (usd) => (reserved.push(usd), reserved.length === 1) });
  assert.deepEqual(some.sources.map((s) => s.name), ['postmetrics']);
  assert.equal(some.budgetStopped, true);
  assert.equal(reserved[0], 0.0045); // postmetrics' price is reserved before its run.
  assert.equal(net.count(/instagram-scraper|data-slayer|reel-views-checker/), 0);
});

for (const [what, status] of [['out of money', 402], ['a bad key', 401], ['too many runs', 429], ['the service down', 500]] as const) {
  test(`${what} stops the fetch: no backups run, no number is invented, and the report says so`, async () => {
    pm({ error: { message: 'no' } }, status);
    const r = await scrape(REEL, noAccount);
    assert.equal(r.serviceDown, true);
    assert.equal(r.complete, false);
    assert.equal(net.count(/instagram-scraper|data-slayer|reel-views-checker/), 0);
    assert.ok(Object.values(r.metrics).every((m) => m.value === null));
  });
}

test('a network failure reaching the service stops the fetch the same way', async () => {
  actors().intercept({ path: /patient_discovery/, method: 'POST' }).replyWithError(new TypeError('fetch failed'));
  const r = await scrape(REEL, noAccount);
  assert.equal(r.serviceDown, true);
  assert.equal(net.count(/instagram-scraper|data-slayer|reel-views-checker/), 0);
});

test('a key split by invisible characters or base64-encoded never gets out', async () => {
  const { removeKeys } = await import('../src/lib/instagram-stats/config');
  assert.equal(removeKeys('bad SECRET​-API\u0000FY here'), '[removed]');
  assert.ok(!removeKeys(`x ${Buffer.from('SECRET-APIFY').toString('base64')} y`).includes(Buffer.from('SECRET-APIFY').toString('base64')));
  assert.equal(removeKeys('nothing here'), 'nothing here');
});

test('numbers the checker did return are kept when the backups are down', async () => {
  checked([{ ...CHECKED, shares: null, reposts: null }]);
  live({ error: { message: 'down' } }, 400);
  shares({ error: { message: 'down' } }, 400);
  actors().intercept({ path: /patient_discovery/, method: 'POST' }).reply(400, { error: { message: 'down' } });
  const r = await scrape(REEL, noAccount);
  assert.deepEqual(values(r), [7498, 127, 16, null, null]);
  assert.equal(r.complete, false);
});

test('a hidden count from postmetrics still wins when its reply had a gap', async () => {
  pm(pmMetrics({ like_count: 0, share_count: 44, repost_count: 5 }, { like_and_view_counts_disabled: true })); // No comments: a gap, so backups run.
  live([{ ...LIVE, likesCount: 0, videoPlayCount: 0 }]);
  shares();
  const r = await scrape(REEL, noAccount);
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no comments/);
  assert.deepEqual([r.metrics.likes.value, r.metrics.views.value], [null, null]);
  assert.match(r.metrics.likes.note!, /hidden/);
});

// ---- The gap check on postmetrics, and the checker as the last resort ----
test('a reel postmetrics returns without shares runs the backups to fill it, and keeps the numbers postmetrics was paid for', async () => {
  pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 6, save_count: 9, play_count: 7498 }));
  live();
  shares([{ code: CODE, user: { username: 'owner1' }, metrics: { share_count: 44 } }]);
  const r = await scrape(REEL, noAccount);
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no shares for this link/);
  assert.deepEqual([r.metrics.shares.value, r.metrics.shares.source], [44, 'postdetails']);
  assert.deepEqual([r.metrics.reposts.value, r.metrics.reposts.source], [6, 'postmetrics']);
  assert.deepEqual([r.metrics.saves.value, r.metrics.saves.source], [9, 'postmetrics']);
  assert.equal(net.count(/reel-views-checker/), 0); // postdetails answered, so the checker isn't paid for.
  assert.equal(r.complete, true);
});

test('a reel whose shares the owner hid is complete from postmetrics alone, with no backup', async () => {
  pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5, play_count: 7498 }, { share_count_disabled: true }));
  const r = await scrape(REEL, noAccount);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
  assert.equal(r.metrics.shares.value, null);
  assert.match(r.metrics.shares.note!, /hidden/);
  assert.equal(r.complete, true);
});

test('postmetrics with no post type is not trusted, so the backups run', async () => {
  pm(pmMetrics({ like_count: 127, comment_count: 16 }, { product_type: undefined })); // On a /p/ link this would pass as a photo with no gaps.
  live();
  shares();
  const r = await scrape(PHOTO, noAccount);
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /post type/);
  assert.deepEqual(r.sources.filter((s) => !s.error).map((s) => s.name).sort(), ['apify', 'postdetails']);
});

test('a carousel with likes, comments and reposts but no views or shares is complete, with no backup', async () => {
  pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5 }, { product_type: 'carousel_container' }));
  const r = await scrape(PHOTO, noAccount);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
  assert.deepEqual(values(r), [null, 127, 16, null, 5]);
  assert.equal(r.complete, true);
});

test('the checker runs only when postdetails fails, on its latest build', async () => {
  pm({ error: { message: 'down' } }, 400);
  live();
  shares({ error: { message: 'down' } }, 400);
  let path = '';
  actors().intercept({ path: (p) => /reel-views-checker/.test(p) && ((path = p), true), method: 'POST' }).reply(200, [CHECKED]);
  const r = await scrape(REEL, noAccount);
  assert.equal(net.count(/reel-views-checker/), 1);
  assert.match(path, /build=latest(&|$)/);
  assert.deepEqual(r.sources.filter((s) => !s.error).map((s) => s.name).sort(), ['apify', 'checker']);
  assert.deepEqual(values(r), [7498, 127, 16, 44, 5]);
  assert.equal(r.metrics.likes.source, 'checker'); // TRUST is unchanged: the checker's number still wins over apify's.
});

test('a postdetails reply with a gap still counts as its answer, so the checker does not run', async () => {
  pm({ error: { message: 'down' } }, 400);
  live();
  shares([{ code: CODE, user: { username: 'owner1' }, metrics: { share_count: 44 } }]); // No reposts: postdetails doesn't check gaps.
  checked();
  const r = await scrape(REEL, noAccount);
  assert.equal(net.count(/reel-views-checker/), 0);
  assert.deepEqual(r.sources.filter((s) => !s.error).map((s) => s.name).sort(), ['apify', 'postdetails']);
  assert.equal(r.metrics.reposts.value, null);
  assert.equal(r.complete, false);
});

test('a /p/ link with no post type is not trusted as a photo', async () => {
  // Photo-shaped: likes and comments only. Without a type it could pass as a complete photo, so the backups run, and they show it is a video.
  pm(pmMetrics({ like_count: 127, comment_count: 16 }, { product_type: undefined }));
  live([{ ...LIVE, productType: 'clips' }]);
  shares([{ ...SHARES, product_type: 'clips' }]);
  const r = await scrape(PHOTO, noAccount);
  net.assertAllUsed();
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /post type/);
  assert.deepEqual(r.sources.filter((s) => !s.error).map((s) => s.name).sort(), ['apify', 'postdetails']);
  assert.equal(r.type, 'clips');
  assert.deepEqual(values(r), [7497, 127, 16, 44, 5]);
  assert.equal(r.complete, true);
});

// ---- The checker's "not found" never overrides a number another source gave ----
test('the checker saying not found does not override numbers apify gave, in the final report or any update', async () => {
  pm({ error: { message: 'down' } }, 400);
  live();
  shares({ error: { message: 'down' } }, 400);
  checked([{ input: REEL, error: 'not_found' }]);
  const updates: any[] = [];
  let r = await scrape(REEL, { ...noAccount, onUpdate: (u) => updates.push(u) });
  net.assertAllUsed();
  assert.match(r.sources.find((s) => s.name === 'checker')!.error!, /could not be found/);
  assert.deepEqual([r.metrics.likes.value, r.metrics.likes.source], [127, 'apify']);
  assert.equal(r.notFound, false);
  assert.equal(r.complete, false); // Shares and reposts are still missing.
  assert.ok(updates.length >= 1 && updates.every((u) => u.notFound === false));

  // The same when the checker's "gone" lands first and apify answers after it.
  pm({ error: { message: 'down' } }, 400);
  live().delay(60);
  shares({ error: { message: 'down' } }, 400);
  checked([{ input: REEL, error: 'not_found' }]);
  updates.length = 0;
  r = await scrape(REEL, { ...noAccount, onUpdate: (u) => updates.push(u) });
  net.assertAllUsed();
  const order = r.sources.map((s) => s.name);
  assert.ok(order.indexOf('checker') < order.indexOf('apify'), order.join(','));
  assert.equal(r.metrics.likes.value, 127);
  assert.equal(r.notFound, false);
  assert.ok(updates.every((u) => u.notFound === false));
});

// ---- IGTV counts as video, by link (/tv/) or by type (igtv) ----
test('a /p/ link postmetrics calls igtv is checked as a video, so missing views and shares start the backups', async () => {
  pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5 }, { product_type: 'igtv' }));
  live();
  shares();
  const r = await scrape(PHOTO, noAccount);
  net.assertAllUsed();
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no shares, views for this link/);
  assert.deepEqual(values(r), [7497, 127, 16, 44, 5]);
  assert.equal(r.complete, true);
});

test('a /tv/ link is checked as a video by postmetrics even when the reply type says nothing about video', async () => {
  pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5 }, { product_type: 'feed' })); // Only the link kind can tell here.
  live();
  shares();
  const r = await scrape(`https://www.instagram.com/tv/${CODE}/`, noAccount);
  net.assertAllUsed();
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no shares, views for this link/);
  assert.deepEqual(values(r), [7497, 127, 16, 44, 5]);
});

test('likes and comments alone are not complete on a /tv/ link or on a post whose type is igtv', async () => {
  for (const [link, type] of [[`https://www.instagram.com/tv/${CODE}/`, undefined], [PHOTO, 'igtv']] as const) {
    pm({ error: { message: 'down' } }, 400);
    live([{ shortCode: CODE, ownerUsername: 'owner1', likesCount: 127, commentsCount: 16, ...(type && { productType: type }) }]);
    shares({ error: { message: 'down' } }, 400);
    checked({ error: { message: 'down' } }, 400);
    const r = await scrape(link, noAccount);
    net.assertAllUsed();
    assert.deepEqual(values(r), [null, 127, 16, null, null], link);
    assert.equal(r.complete, false, link);
  }
});

// ---- The checker's messages: it runs last now, and never names a provider ----
test('the checker\'s failure messages call it the last backup source', async () => {
  for (const [reply, said] of [
    [[{ input: REEL, error: 'blocked' }], /^The last backup source could not read this post$/],
    [[], /^The last backup source returned no result for this link$/],
    [[{ ...CHECKED, shares: null }], /^The last backup source returned no shares for this link$/],
  ] as const) {
    pm({ error: { message: 'down' } }, 400);
    live();
    shares({ error: { message: 'down' } }, 400);
    checked(reply);
    const r = await scrape(REEL, noAccount);
    net.assertAllUsed();
    assert.match(r.sources.find((s) => s.name === 'checker')!.error!, said);
  }
});

// ==== Both sides of each rule in the postmetrics-first change (gauntlet step 6, 2026-12-03) ====
const BACKUP_CALLS = /instagram-scraper|data-slayer|reel-views-checker/;
const TV = `https://www.instagram.com/tv/${CODE}/`;
const PM_KEY = { likes: 'like_count', comments: 'comment_count', shares: 'share_count', reposts: 'repost_count', views: 'play_count' } as const;
const pmWithout = (key: string) => Object.fromEntries(Object.entries(PM.metrics).filter(([k]) => k !== key));

// The gap check, one metric at a time: just outside (missing) and just inside (a real 0).
for (const [label, link, type, needed] of [
  ['reel', REEL, 'clips', ['likes', 'comments', 'shares', 'reposts', 'views']],
  ['photo', PHOTO, 'feed', ['likes', 'comments']],
] as const) {
  for (const metric of Object.keys(PM_KEY) as (keyof typeof PM_KEY)[]) {
    const isNeeded = (needed as readonly string[]).includes(metric);
    test(`gap check on a ${label}: no ${metric} ${isNeeded ? 'starts the backups' : 'is accepted with no backup'}, and a 0 ${metric} is a real count with no backup`, async () => {
      pm(pmMetrics(pmWithout(PM_KEY[metric]), { product_type: type }));
      if (isNeeded) {
        live();
        shares();
      }
      let r = await scrape(link, noAccount);
      if (isNeeded) {
        net.assertAllUsed();
        assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, new RegExp(`^The first source returned no ${metric} for this link$`));
        assert.ok(r.sources.some((s) => s.name === 'apify' && !s.error));
      } else {
        assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
        assert.equal(r.metrics[metric]?.value ?? null, null); // A dash, never a 0.
        assert.equal(r.complete, true);
      }
      const before = net.count(BACKUP_CALLS);
      pm(pmMetrics({ ...PM.metrics, [PM_KEY[metric]]: 0 }, { product_type: type }));
      r = await scrape(link, noAccount);
      assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
      assert.equal(net.count(BACKUP_CALLS), before);
      assert.equal(r.metrics[metric].value, 0);
      assert.equal(r.complete, true);
    });
  }
}

test('a count that is not a whole number of 0 or more is a gap on postmetrics, and is never shown', async () => {
  for (const bad of [-1, '12abc', 1.5, '']) {
    pm(pmMetrics({ ...PM.metrics, like_count: bad }));
    live([{ ...LIVE, likesCount: 127 }]);
    shares();
    const r = await scrape(REEL, noAccount);
    net.assertAllUsed();
    assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no likes for this link/, String(bad));
    assert.equal(r.metrics.likes.value, 127, String(bad));
  }
});

test('hidden flags: likes hidden excuses likes and views only, shares hidden excuses shares only, and only a literal true is the flag', async () => {
  // Inside: likes hidden, so no likes or views is fine.
  pm(pmMetrics({ comment_count: 16, share_count: 44, repost_count: 5 }, { like_and_view_counts_disabled: true }));
  let r = await scrape(REEL, noAccount);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
  assert.deepEqual([r.metrics.likes.hidden, r.metrics.views.hidden, r.complete], [true, true, true]);

  // Outside: likes hidden does not excuse shares. The hidden likes still beat apify's 127.
  pm(pmMetrics({ comment_count: 16, repost_count: 5 }, { like_and_view_counts_disabled: true }));
  live();
  shares();
  r = await scrape(REEL, noAccount);
  net.assertAllUsed();
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /^The first source returned no shares for this link$/);
  assert.deepEqual([r.metrics.likes.value, r.metrics.likes.hidden, r.metrics.views.value], [null, true, null]);

  // Outside: shares hidden does not excuse reposts. The hidden shares still beat postdetails' 44.
  pm(pmMetrics({ like_count: 127, comment_count: 16, play_count: 7498 }, { share_count_disabled: true }));
  live();
  shares();
  r = await scrape(REEL, noAccount);
  net.assertAllUsed();
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /^The first source returned no reposts for this link$/);
  assert.deepEqual([r.metrics.shares.value, r.metrics.shares.hidden, r.metrics.reposts.value], [null, true, 5]);

  // Not the flag: a string or a 1 hides nothing and excuses nothing.
  for (const flag of ['true', 1]) {
    pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5, play_count: 7498 }, { share_count_disabled: flag }));
    live();
    shares();
    r = await scrape(REEL, noAccount);
    net.assertAllUsed();
    assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no shares for this link/, String(flag));
    assert.deepEqual([r.metrics.shares.value, r.metrics.shares.hidden], [44, undefined], String(flag));
  }

  // A photo with hidden likes and a 0 next to the flag: hidden, never 0, and complete.
  pm(pmMetrics({ like_count: 0, comment_count: 3 }, { product_type: 'feed', like_and_view_counts_disabled: true }));
  r = await scrape(PHOTO, noAccount);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
  assert.deepEqual([r.metrics.likes.value, r.metrics.likes.hidden, r.complete], [null, true, true]);
});

// Video or photo, by the reply's type on a /p/ link. A video needs views and shares; a photo doesn't.
for (const [type, video] of [['clips', true], ['reel', true], ['video', true], ['Video', true], ['IGTV', true], ['feed', false], ['carousel_container', false], ['image', false]] as const) {
  test(`a /p/ link postmetrics calls "${type}" is ${video ? 'a video: no views or shares starts the backups' : 'a photo: no views or shares is accepted'}`, async () => {
    pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5 }, { product_type: type }));
    if (video) {
      live();
      shares();
    }
    const r = await scrape(PHOTO, noAccount);
    if (video) {
      net.assertAllUsed();
      assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no shares, views for this link/);
    } else {
      assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
      assert.equal(net.count(BACKUP_CALLS), 0);
    }
    assert.equal(r.complete, true);
  });
}

test('a /reel/ link is a video even when postmetrics calls it a photo', async () => {
  pm(pmMetrics({ like_count: 127, comment_count: 16, repost_count: 5 }, { product_type: 'feed' }));
  live();
  shares();
  const r = await scrape(REEL, noAccount);
  net.assertAllUsed();
  assert.match(r.sources.find((s) => s.name === 'postmetrics')!.error!, /no shares, views for this link/);
});

test('a /tv/ link with all five numbers from postmetrics is complete with no backup', async () => {
  pm(pmMetrics(PM.metrics, { product_type: 'feed' }));
  const r = await scrape(TV, noAccount);
  assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics']);
  assert.equal(r.complete, true);
});

test('not found: a real 0 from postmetrics is a number, so the checker\'s "gone" is overruled; with no number at all it stands', async () => {
  pm(pmMetrics({ comment_count: 0 })); // A reel with only comments: a gap, so every backup runs.
  live([]);
  shares([]);
  checked([{ input: REEL, error: 'not_found' }]);
  let r = await scrape(REEL, noAccount);
  net.assertAllUsed();
  assert.deepEqual([r.notFound, r.metrics.comments.value, r.metrics.comments.source, r.complete], [false, 0, 'postmetrics', false]);

  pm({ error: { message: 'down' } }, 400);
  live([]);
  shares([]);
  checked([{ input: REEL, error: 'not_found' }]);
  r = await scrape(REEL, noAccount);
  net.assertAllUsed();
  assert.equal(r.notFound, true);
  assert.ok(Object.values(r.metrics).every((m) => m.value === null));
});

/** Today's spend in millionths of a dollar, refusing anything that would pass the limit (the store's rule, without the database). */
const ledger = (limitMicro: number) => {
  let spent = 0;
  const asked: number[] = [];
  return { asked, budget: (usd: number) => { asked.push(usd); const u = Math.round(usd * 1e6); if (spent + u > limitMicro) return false; spent += u; return true; } };
};

test('the daily limit at its edge: exactly enough for postmetrics runs it, a millionth of a dollar less runs nothing', async () => {
  pm();
  let l = ledger(4500);
  let r = await scrape(REEL, { ...noAccount, budget: l.budget });
  assert.deepEqual([r.sources.map((s) => s.name), r.budgetStopped, r.complete, l.asked], [['postmetrics'], false, true, [0.0045]]);

  const before = net.count(/api\.apify\.com/);
  l = ledger(4499);
  r = await scrape(REEL, { ...noAccount, budget: l.budget });
  assert.deepEqual([r.sources, r.budgetStopped, r.complete, l.asked], [[], true, false, [0.0045]]);
  assert.equal(net.count(/api\.apify\.com/), before);
});

test('the daily limit at the last backup: the full fall-through reserves 0.01465, and a millionth less stops only the checker', async () => {
  const fallThrough = () => {
    pm({ error: { message: 'down' } }, 400);
    live();
    shares({ error: { message: 'down' } }, 400);
  };
  fallThrough();
  checked();
  let l = ledger(14650);
  let r = await scrape(REEL, { ...noAccount, budget: l.budget });
  assert.equal(l.asked[0], 0.0045); // postmetrics first, alone.
  assert.equal(l.asked.at(-1), 0.00295); // The checker last, only after postdetails failed.
  assert.deepEqual([...l.asked].sort(), [0.0027, 0.00295, 0.0045, 0.0045]);
  assert.deepEqual([r.budgetStopped, net.count(/reel-views-checker/)], [false, 1]);

  fallThrough();
  l = ledger(14649);
  r = await scrape(REEL, { ...noAccount, budget: l.budget });
  assert.equal(net.count(/reel-views-checker/), 1); // Not called again.
  assert.deepEqual([r.budgetStopped, r.complete, r.metrics.likes.value], [true, false, 127]);
  assert.ok(!r.sources.some((s) => s.name === 'checker'));
});

// ---- The scheduled run counts a link as a backup link by ROUTE.first ----
const { createStatsService } = await import('../src/lib/instagram-stats/service');
const { ROUTE } = await import('../src/lib/instagram-stats/sources');

/** Runs one scheduled wake over fake links, each with the sources its fake scrape reports. No database, no network. */
async function scheduledRun(perLink: { name: string; error?: string }[][]) {
  const alerts: string[] = [];
  const records = perLink.map((_, i) => {
    const url = `https://www.instagram.com/reel/${CODE.slice(0, 9)}${String(i).padStart(2, '0')}/`;
    return { key: url, url, aliases: [url], attachedAt: '2026-01-01T00:00:00Z', report: null, complete: false, lastFetchedAt: null, autoFetches: 0, startedAt: null, claimedUntil: null, claimToken: 't', lastFailedAt: null, lastError: null, failCount: 0, gaveUp: false, retryAfter: null, heldCount: 0, suspect: null, history: [] };
  });
  const ok = async () => true;
  const store = { startRun: async () => 1, claimDue: async () => records, finishRun: async () => {}, reserveSpend: ok, saveFetch: ok, saveFailure: ok, saveSuspect: ok, release: async () => {}, takeRefresh: async () => ({ allowed: true, at: null, retrySeconds: 0 }) } as any;
  const scrapeFn = (async (url: string) => {
    const i = records.findIndex((r) => r.url === url);
    return { link: parseLink(url), metrics: { likes: { value: 1 }, comments: { value: 1 } }, sources: perLink[i], warnings: [], complete: true };
  }) as any;
  const service = createStatsService({ store, scrapeFn, alert: async (kind) => void alerts.push(kind) });
  const run = await service.runDue({ limit: perLink.length, budgetMs: 5000 });
  return { run, alerts };
}

test('a scheduled run counts a backup link by ROUTE.first: the first source alone is not one, anything else is', async () => {
  assert.equal(ROUTE.first, 'postmetrics');
  const { run } = await scheduledRun([
    [{ name: 'postmetrics' }], // First source only: not a backup link.
    [], // Stopped by the limit before anything ran: not one.
    [{ name: 'postmetrics', error: 'gap' }, { name: 'apify' }, { name: 'postdetails' }], // Backups ran: one.
    [{ name: 'postmetrics', error: 'gap' }, { name: 'apify' }, { name: 'postdetails', error: 'x' }, { name: 'checker' }], // One.
  ]);
  assert.deepEqual([run.claimed, run.backupLinks], [4, 2]);
  assert.deepEqual(run.sources, { postmetrics: 1, apify: 2, postdetails: 1, checker: 1 });
});

test('the backups alert fires at 5 backup links out of 10, and not at 4 of 8 or 5 of 11', async () => {
  const backup = [{ name: 'postmetrics', error: 'gap' }, { name: 'apify' }];
  const first = [{ name: 'postmetrics' }];
  const mix = (b: number, n: number) => Array.from({ length: n }, (_, i) => (i < b ? backup : first));
  assert.deepEqual((await scheduledRun(mix(5, 10))).alerts, ['backups']);
  assert.deepEqual((await scheduledRun(mix(4, 8))).alerts, []);
  assert.deepEqual((await scheduledRun(mix(5, 11))).alerts, []);
});

// ---- Seeded random replies: the invariants hold whatever the four sources say ----
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED = 20261203;
const RUNS = 300;
test(`seeded random replies (seed ${SEED}, ${RUNS} runs): no invented number, no 0 for a hidden count, complete means nothing needed is missing, a full first answer runs no backup, and not found never sits next to a number`, async () => {
  const rnd = mulberry32(SEED);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
  const VIDEO_RE = /clips|reel|video|igtv/i;
  const num = (valid: number) => (rnd() < valid ? pick([0, 0, 1, 7, 127, 7498, '12']) : pick([undefined, null, -1, '3x', 1.5]));
  const actorRow = (valid: number) => ({
    code: CODE,
    user: { username: 'owner1' },
    product_type: pick(['clips', 'clips', 'feed', 'carousel_container', 'igtv', 'video', undefined]),
    ...(rnd() < 0.2 && { like_and_view_counts_disabled: true }),
    ...(rnd() < 0.2 && { share_count_disabled: true }),
    metrics: { like_count: num(valid), comment_count: num(valid), share_count: num(valid), repost_count: num(valid), play_count: num(valid), save_count: num(valid) },
  });
  const seen = { pmFull: 0, pmFailed: 0, checkerRan: 0, notFound: 0, complete: 0, hiddenShown: 0, zeroShown: 0 };

  for (let i = 0; i < RUNS; i++) {
    net.close();
    net = new MockNet();
    const link = pick([REEL, PHOTO, TV]);
    const kind = parseLink(link).kind;
    const pmKind = pick(['fail', 'empty', 'row', 'row', 'row', 'row']);
    const pmRow = actorRow(0.85);
    const apKind = pick(['fail', 'empty', 'row', 'row']);
    const apRow = { shortCode: CODE, ownerUsername: 'owner1', likesCount: rnd() < 0.15 ? -1 : num(0.8), commentsCount: num(0.8), videoPlayCount: num(0.7), productType: pick(['clips', 'feed', undefined]) };
    const pdKind = pick(['fail', 'empty', 'row', 'row']);
    const pdRow = actorRow(0.7);
    const ckKind = pick(['fail', 'empty', 'not_found', 'row']);
    const ckRow = { shortCode: CODE, ownerUsername: 'owner1', type: pick(['reel', 'photo', undefined]), productType: pick(['clips', 'feed', undefined]), likes: num(0.8), comments: num(0.8), views: num(0.7), shares: num(0.3), reposts: num(0.3), saves: num(0.5), likesHidden: rnd() < 0.15 };
    const reply = (kindOf: string, row: object, mock: (body?: unknown, status?: number) => unknown) =>
      kindOf === 'fail' ? mock({ error: { message: 'down' } }, 400) : kindOf === 'empty' ? mock([]) : kindOf === 'not_found' ? mock([{ input: REEL, error: 'not_found' }]) : mock([row]);
    reply(pmKind, pmRow, pm);
    reply(apKind, apRow, live);
    reply(pdKind, pdRow, shares);
    reply(ckKind, ckRow, checked);

    const updates: any[] = [];
    const r = await scrape(link, { ...noAccount, onUpdate: (u) => updates.push(u) });
    const ran = (name: string) => r.sources.some((s) => s.name === name);
    const why = `run ${i} (seed ${SEED}): ${JSON.stringify({ link, pmKind, pmRow, apKind, apRow, pdKind, pdRow, ckKind, ckRow, sources: r.sources })}`;

    // What each source that ran actually said, worked out here independently of the code under test.
    const said: { type?: unknown; values: Record<string, number>; hidden: Set<string> }[] = [];
    const fromActor = (row: typeof pmRow) => {
      const m = row.metrics as Record<string, unknown>;
      const likesOff = row.like_and_view_counts_disabled === true;
      const hidden = new Set<string>([...(likesOff ? ['likes', 'views'] : []), ...(row.share_count_disabled === true ? ['shares'] : [])]);
      const values: Record<string, number> = {};
      for (const [metric, key] of [['likes', 'like_count'], ['comments', 'comment_count'], ['shares', 'share_count'], ['reposts', 'repost_count'], ['views', 'play_count'], ['saves', 'save_count']]) {
        const v = parseCount(m[key]);
        if (v !== undefined && !hidden.has(metric)) values[metric] = v;
      }
      return { type: row.product_type, values, hidden };
    };
    if (pmKind === 'row') said.push(fromActor(pmRow));
    if (ran('postdetails') && pdKind === 'row') said.push(fromActor(pdRow));
    if (ran('apify') && apKind === 'row') {
      const hidden = new Set<string>(apRow.likesCount === -1 ? ['likes'] : []);
      const values: Record<string, number> = {};
      for (const [metric, v] of [['likes', apRow.likesCount], ['comments', apRow.commentsCount], ['views', apRow.videoPlayCount]] as const) if (parseCount(v) !== undefined && !hidden.has(metric)) values[metric] = parseCount(v)!;
      said.push({ type: apRow.productType, values, hidden });
    }
    if (ran('checker') && ckKind === 'row') {
      const hidden = new Set<string>(ckRow.likesHidden ? ['likes', 'views'] : []);
      const values: Record<string, number> = {};
      for (const metric of ['likes', 'comments', 'views', 'shares', 'reposts', 'saves'] as const) if (parseCount(ckRow[metric]) !== undefined && !hidden.has(metric)) values[metric] = parseCount(ckRow[metric])!;
      said.push({ type: ckRow.productType ?? ckRow.type, values, hidden });
    }

    // 1. No number is invented, and a count any source flagged hidden is never shown, not even as 0.
    for (const report of [...updates, r]) {
      for (const [metric, c] of Object.entries(report.metrics) as [string, any][]) {
        if (c.value != null) assert.ok(said.some((s) => s.values[metric] === c.value), `${metric}=${c.value} came from no source. ${why}`);
      }
    }
    for (const [metric, c] of Object.entries(r.metrics)) {
      if (said.some((s) => s.hidden.has(metric))) {
        assert.deepEqual([c.value, c.hidden], [null, true], `${metric} was hidden by a source. ${why}`);
        seen.hiddenShown++;
      }
      if (c.value === 0) seen.zeroShown++;
    }

    // 2. Complete means every number this kind of post needs is there or hidden.
    const video = kind === 'reel' || kind === 'tv' || said.some((s) => VIDEO_RE.test(String(s.type ?? '')));
    if (r.complete) {
      seen.complete++;
      for (const metric of video ? ['views', 'likes', 'comments', 'shares', 'reposts'] : ['likes', 'comments']) assert.ok(r.metrics[metric]?.value != null || r.metrics[metric]?.hidden, `complete without ${metric}. ${why}`);
      assert.deepEqual([r.notFound, r.budgetStopped, r.serviceDown], [false, false, false], why);
    }

    // 3. A full first answer runs no backup, and anything less runs them.
    const pmSaid = pmKind === 'row' ? fromActor(pmRow) : undefined;
    const pmVideo = kind === 'reel' || kind === 'tv' || VIDEO_RE.test(String(pmRow.product_type ?? ''));
    const has = (metric: string) => pmSaid!.values[metric] !== undefined || pmSaid!.hidden.has(metric);
    const pmFull = !!pmSaid && !!pmRow.product_type && has('comments') && has('likes') && (!pmVideo || (has('reposts') && has('shares') && has('views')));
    if (pmFull) {
      seen.pmFull++;
      assert.deepEqual(r.sources.map((s) => s.name), ['postmetrics'], why);
      assert.equal(net.count(BACKUP_CALLS), 0, why);
    } else {
      seen.pmFailed++;
      assert.ok(r.sources[0].name === 'postmetrics' && r.sources[0].error, why);
      assert.ok(ran('apify') && ran('postdetails'), why);
    }

    // 4. The checker runs only after postdetails failed or answered with no number, and "not found" never sits next to a number.
    if (ran('checker')) {
      seen.checkerRan++;
      const pdNoNumber = pdKind === 'row' && Object.keys(fromActor(pdRow).values).length === 0;
      assert.ok(r.sources.find((s) => s.name === 'postdetails')?.error || pdNoNumber, why);
    }
    const anyNumber = Object.values(r.metrics).some((m) => m.value != null);
    if (r.notFound) {
      seen.notFound++;
      assert.ok(!anyNumber && ckKind === 'not_found' && ran('checker'), why);
    }
    if (anyNumber) assert.equal(r.notFound, false, why);
    for (const u of updates) assert.equal(u.notFound, false, why);
  }

  // The run reached every path it claims to cover.
  for (const [path, n] of Object.entries(seen)) assert.ok(n > 0, `seed ${SEED} never reached: ${path}`);
});

// ---- Issue 4: a service error after a source was paid ----
/** One link through the real service and scrape, with a store kept in memory. Records what the service did with the link. */
async function fetchOnce() {
  const did: string[] = [];
  const alerts: string[] = [];
  const record = { key: CODE, url: REEL, aliases: [REEL], attachedAt: '2026-01-01T00:00:00Z', report: null, complete: false, lastFetchedAt: null, autoFetches: 0, startedAt: null, claimedUntil: null, claimToken: 't', lastFailedAt: null, lastError: null, failCount: 0, gaveUp: false, retryAfter: null, heldCount: 0, suspect: null, history: [] };
  const store = {
    startRun: async () => 1, finishRun: async () => {}, claimDue: async () => [record], reserveSpend: async () => true, saveSuspect: async () => true,
    takeRefresh: async () => ({ allowed: true, at: null, retrySeconds: 0 }),
    release: async () => void did.push('release'),
    saveFetch: async (_k: string, _t: string, r: any, _kind: string, complete: boolean) => (did.push(`save:${complete}:${r.metrics.likes?.value}`), true),
    saveFailure: async (_k: string, _t: string, message: string) => (did.push(`failure:${message}`), true),
  } as any;
  const service = createStatsService({ store, alert: async (_k, text) => void alerts.push(text) });
  const run = await service.runDue({ limit: 1, budgetMs: 5000 });
  return { run, did, alerts };
}

test('issue 4: a paid partial then a backup 503 is a normal failure, not let go: numbers kept, failure noted, honest alert', async () => {
  pm(pmMetrics(pmWithout('share_count'))); // Paid, with a gap.
  live([{ ...LIVE, likesCount: 128 }]); // Paid.
  shares({ error: { message: 'down' } }, 503); // The service fails.
  const { run, did, alerts } = await fetchOnce();
  assert.deepEqual([run.stopped, run.failed], [null, 1]);
  assert.ok(!did.includes('release'), 'a paid answer must not be let go: the next wake would pay for it again');
  assert.deepEqual(did, ['save:false:128', 'failure:Fetching unavailable right now. Please retry later']);
  assert.equal(alerts.length, 1);
  assert.doesNotMatch(alerts[0], /Nothing was charged/);
  net.assertAllUsed();
});

test('issue 4: a service error before anything answered is still let go for free, and says nothing was charged', async () => {
  pm({ error: { message: 'no money' } }, 402);
  const { run, did, alerts } = await fetchOnce();
  assert.deepEqual([run.stopped, run.failed], ['service', 0]);
  assert.deepEqual(did, ['release']);
  assert.match(alerts[0], /Nothing was charged/);
  assert.equal(net.count(/instagram-scraper|data-slayer|reel-views-checker/), 0);
});

test('issue 4: a partial with no number at all, then a 503, is let go (nothing usable was bought)', async () => {
  pm(pmMetrics({}));
  live({ error: { message: 'down' } }, 503);
  shares({ error: { message: 'down' } }, 503);
  const { did } = await fetchOnce();
  assert.deepEqual(did, ['release']);
});
