#!/usr/bin/env node
// Updates events.json from the official schedule, regenerates calendar.ics,
// collects unverified "leads" from news/YouTube/notices, and checks account handles.
// Zero dependencies (Node 18+). Flags: --notify (macOS notification), --calendar-only
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  events: path.join(ROOT, 'events.json'),
  sources: path.join(ROOT, 'sources.json'),
  state: path.join(ROOT, 'state.json'),
  leads: path.join(ROOT, 'leads.json'),
  ics: path.join(ROOT, 'calendar.ics'),
  report: path.join(ROOT, '.update-report.md'),
};
const args = new Set(process.argv.slice(2));
const UA = 'Mozilla/5.0 (compatible; jay-park-schedule-tracker/1.0; personal use)';
const TODAY = new Date().toISOString().slice(0, 10);
const DAY = 86400000;

const readJson = async (f, fallback) => {
  try { return JSON.parse(await readFile(f, 'utf8')); } catch { return fallback; }
};
const writeJson = (f, v) => writeFile(f, JSON.stringify(v, null, 2) + '\n');
const sha = (s) => createHash('sha1').update(s).digest('hex');

async function get(url) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en,ko' }, signal: AbortSignal.timeout(25000) });
    return { ok: res.ok, status: res.status, text: await res.text() };
  } catch (err) {
    return { ok: false, status: 0, text: '', error: err.message };
  }
}

const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const stripHtml = (s) => decode(decode(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]).trim() : '';
};
const nextData = (html) => {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
};

function parseTime(t) {
  if (!t) return '';
  const m = String(t).trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (m) {
    let h = +m[1] % 12;
    if (m[3].toUpperCase() === 'PM') h += 12;
    return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
  }
  return /^\d{1,2}:\d{2}$/.test(String(t).trim()) ? String(t).trim().padStart(5, '0') : '';
}

function inferCategory(title) {
  if (/world tour|\btour\b|투어/i.test(title)) return 'Tour';
  if (/concert|콘서트|live in|공연/i.test(title)) return 'Concert';
  if (/release|album|single|ep\b|발매|앨범|mv\b/i.test(title)) return 'Release';
  return 'Appearance';
}

// ---------- official schedule -> events ----------
async function fetchOfficialEvents(src) {
  const res = await get(src.officialSchedule);
  const data = res.ok ? nextData(res.text) : null;
  const edges = data?.props?.pageProps?.schedules?.edges;
  if (!Array.isArray(edges)) return { ok: false, reason: res.error || `HTTP ${res.status} / schedule data not found`, events: [] };
  const events = edges.map(({ node }) => {
    const f = node.scheduleField || {};
    const date = String(f.scheduleDate || '').slice(0, 10);
    let title = stripHtml(node.title || '');
    let location = [f.scheduleLocation, f.scheduleCountry].filter(Boolean).join(', ');
    const split = title.match(/^(.+?) in (.+)$/);
    if (!location && split) { title = split[1]; location = split[2]; }
    return {
      id: `official-${date}-${sha(node.title || '').slice(0, 8)}`,
      title, date, time: parseTime(f.scheduleTime), location,
      category: inferCategory(node.title || ''),
      url: f.scheduleLink?.link || src.officialSchedule,
      notes: `From the official schedule (${src.officialSchedule})${f.scheduleTime && !parseTime(f.scheduleTime) ? `; time ${f.scheduleTime}` : ''}. Verify before attending.`,
      source: 'official', auto: true,
    };
  }).filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date));
  return { ok: true, events };
}

const sameEvent = (a, b) => JSON.stringify({ ...a, firstSeen: 0 }) === JSON.stringify({ ...b, firstSeen: 0 });
const byDate = (a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));

// ---------- ICS ----------
const icsEscape = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const compact = (d) => d.replace(/-/g, '');
function icsTimes(e) {
  const [y, m, d] = e.date.split('-').map(Number);
  if (!e.time) {
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    return { start: `DTSTART;VALUE=DATE:${compact(e.date)}`, end: `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, '')}`, alarm: '-PT15H' };
  }
  const [h, mi] = e.time.split(':').map(Number);
  const s = new Date(Date.UTC(y, m - 1, d, h, mi));
  const f = (dt) => dt.toISOString().replace(/[-:]/g, '').slice(0, 15);
  const e2 = new Date(s.getTime() + 2 * 3600000);
  const tz = e.timezone ? `;TZID=${e.timezone}` : '';
  return { start: `DTSTART${tz}:${f(s)}`, end: `DTEND${tz}:${f(e2)}`, alarm: '-P1D' };
}
function buildIcs(events, stamp) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//jay-park-schedule-tracker//EN', 'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Jay Park Schedule', 'X-WR-CALDESC:Unofficial schedule tracker - verify with official sources',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const raw of [...events].sort(byDate)) {
    const e = { ...raw, url: raw.ticketUrl || raw.url };
    const t = icsTimes(e);
    const desc = [e.category && `Category: ${e.category}`, e.notes, e.url && `Tickets / info: ${e.url}`, 'Unofficial tracker - verify before attending.'].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${e.id || sha(e.title + e.date).slice(0, 16)}@jay-park-schedule-tracker`, `DTSTAMP:${stamp}`,
      t.start, t.end, `SUMMARY:${icsEscape(`Jay Park: ${e.title}`)}`,
      ...(e.location ? [`LOCATION:${icsEscape(e.location)}`] : []), `DESCRIPTION:${icsEscape(desc)}`,
      ...(e.url ? [`URL:${e.url}`] : []), `CATEGORIES:${icsEscape(e.category || 'Event')}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(`${e.title} is coming up`)}`, `TRIGGER:${t.alarm}`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
async function writeIcs(events) {
  const body = buildIcs(events, '@@STAMP@@');
  const old = await readFile(FILES.ics, 'utf8').catch(() => '');
  const oldNorm = old.replace(/^DTSTAMP:.*$/gm, 'DTSTAMP:@@STAMP@@');
  if (oldNorm === body) return false;
  await writeFile(FILES.ics, body.replace(/@@STAMP@@/g, new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'));
  return true;
}

// ---------- leads (unverified mentions) ----------
const parseAtom = (xml) => [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, b]) => ({
  title: tag(b, 'title'), link: (b.match(/<link[^>]*href="([^"]+)"/) || [])[1] || '',
  published: tag(b, 'published').slice(0, 10), text: tag(b, 'media:description'),
}));
const parseRss = (xml) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, b]) => ({
  title: tag(b, 'title'), link: tag(b, 'link'), text: '',
  published: (() => { const d = new Date(tag(b, 'pubDate')); return isNaN(d) ? '' : d.toISOString().slice(0, 10); })(),
}));

async function collectLeads(src) {
  const kw = src.leadKeywords.map((k) => k.toLowerCase());
  const exclude = src.leadExcludePatterns.map((p) => new RegExp(p, 'i'));
  const hit = (s) => { const l = s.toLowerCase(); return kw.some((k) => l.includes(k)); };
  const leads = [];
  const feedTexts = {};
  const status = [];
  const add = (source, e, maxAgeDays) => {
    if (!e.link || (e.published && Date.parse(e.published) < Date.now() - maxAgeDays * DAY)) return;
    leads.push({ id: sha(e.link).slice(0, 12), source, title: e.title, link: e.link, published: e.published });
  };

  await Promise.all(src.youtubeFeeds.map(async (f) => {
    const r = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${f.channelId}`);
    status.push(`${f.name}: ${r.ok ? 'ok' : `FAILED (${r.status || r.error})`}`);
    if (!r.ok) return;
    const entries = parseAtom(r.text);
    feedTexts[f.channelId] = entries.map((e) => `${e.title}\n${e.text}`).join('\n');
    for (const e of entries) if (hit(`${e.title} ${e.text.slice(0, 400)}`) && !exclude.some((x) => x.test(e.title))) add(`YouTube: ${f.name}`, e, 60);
  }));

  const notice = await get(src.officialNotice);
  const posts = nextData(notice.text)?.props?.pageProps?.allPosts?.posts?.edges;
  status.push(`Official notices: ${Array.isArray(posts) ? 'ok' : 'FAILED'}`);
  for (const { node } of posts || []) {
    const e = { title: stripHtml(node.title), link: `https://www.jaypark.com/notice/${node.slug}`, published: String(node.date).slice(0, 10) };
    if (hit(`${e.title} ${stripHtml(node.excerpt || '')}`)) add('Official notice', e, 90);
  }

  for (const q of src.news) {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
    let r = await get(url);
    for (let i = 0; r.status === 429 && i < 2; i++) {
      await new Promise((ok) => setTimeout(ok, 5000 * (i + 1)));
      r = await get(url);
    }
    status.push(`News "${q.slice(0, 30)}…": ${r.ok ? 'ok' : `FAILED (${r.status || r.error})`}`);
    if (r.ok) {
      for (const e of parseRss(r.text)) {
        if (/Jay Park|박재범/i.test(e.title) && hit(e.title) && !exclude.some((x) => x.test(e.title))) add('News', e, 45);
      }
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }

  const uniq = [...new Map(leads.map((l) => [l.id, l])).values()].sort((a, b) => b.published.localeCompare(a.published));
  return { leads: uniq.slice(0, 100), feedTexts, status };
}

// ---------- accounts ----------
const IGNORE = new Set(['p', 'reel', 'reels', 'explore', 'intent', 'share', 'i', 'hashtag', 'home', 'watch', 'tr', 'accounts', 'about']);
function handlesIn(text) {
  const out = { instagram: new Set(), x: new Set() };
  for (const m of text.matchAll(/instagram\.com\/([A-Za-z0-9._]+)/gi)) if (!IGNORE.has(m[1].toLowerCase())) out.instagram.add(m[1].toLowerCase());
  for (const m of text.matchAll(/(?:twitter|x)\.com\/([A-Za-z0-9_]+)/gi)) if (!IGNORE.has(m[1].toLowerCase())) out.x.add(m[1].toLowerCase());
  return out;
}
async function checkAccounts(src, feedTexts) {
  const authoritative = src.youtubeFeeds.filter((f) => f.authoritativeForHandles && feedTexts[f.channelId]);
  const seen = authoritative.map((f) => handlesIn(feedTexts[f.channelId]));
  const rows = [];
  for (const a of src.accounts) {
    const http = await get(a.url);
    const listed = seen.some((h) => h[a.platform]?.has(a.handle.toLowerCase()));
    const all = [...new Set(seen.flatMap((h) => [...(h[a.platform] || [])]))];
    let verdict;
    if (http.status === 404) verdict = 'MISSING (404): handle probably changed';
    else if (!authoritative.length) verdict = 'UNVERIFIED (no YouTube feed available)';
    else if (a.owner === 'H1GHR MUSIC') verdict = http.ok ? 'reachable (not cross-checked)' : `UNVERIFIED (HTTP ${http.status})`;
    else if (listed) verdict = 'OK (listed in recent official YouTube descriptions)';
    else verdict = `NOT LISTED in recent official YouTube descriptions: may have changed. ${a.platform} handles seen: ${all.join(', ') || 'none'}`;
    rows.push({ ...a, http: http.status, verdict, needsAttention: /^(MISSING|NOT LISTED)/.test(verdict) });
  }
  return rows;
}

// ---------- main ----------
const src = await readJson(FILES.sources, null);
if (!src) throw new Error('sources.json missing');
const existing = await readJson(FILES.events, []);
const manual = existing.filter((e) => !e.auto);
const oldAuto = existing.filter((e) => e.auto);
const report = { added: [], changed: [], removed: [], newLeads: [], accounts: [], status: [], notes: [] };

if (args.has('--calendar-only')) {
  console.log((await writeIcs(existing)) ? 'calendar.ics updated' : 'calendar.ics unchanged');
  process.exit(0);
}

const official = await fetchOfficialEvents(src);
let auto = oldAuto;
if (official.ok) {
  const prev = new Map(oldAuto.map((e) => [e.id, e]));
  const fetched = official.events.map((e) => {
    const o = src.overrides?.[e.id] || {};
    return { ...e, ...o, ...(o.title ? { titleOriginal: e.title } : {}), firstSeen: prev.get(e.id)?.firstSeen || TODAY };
  });
  const ids = new Set(fetched.map((e) => e.id));
  report.added = fetched.filter((e) => !prev.has(e.id));
  report.changed = fetched.filter((e) => prev.has(e.id) && !sameEvent(prev.get(e.id), e));
  report.removed = oldAuto.filter((e) => !ids.has(e.id) && e.date >= TODAY);
  auto = [...fetched, ...oldAuto.filter((e) => !ids.has(e.id) && e.date < TODAY)];
  report.status.push(`Official schedule: ok (${fetched.length} events)`);
} else {
  report.status.push(`Official schedule: FAILED (${official.reason}); kept existing data`);
}
const events = [...manual, ...auto].sort(byDate);
await writeJson(FILES.events, events);
const icsChanged = await writeIcs(events);

const state = await readJson(FILES.state, null);
const { leads, feedTexts, status } = await collectLeads(src);
report.status.push(...status);
const seen = new Set(Object.keys(state?.seenLeads || {}));
report.newLeads = state ? leads.filter((l) => !seen.has(l.id)) : [];
if (!state) report.notes.push(`First run: recorded ${leads.length} existing leads as a baseline (no notification).`);
await writeJson(FILES.leads, leads.map((l) => ({ ...l, firstSeen: state?.seenLeads?.[l.id] || TODAY })));
await writeJson(FILES.state, { seenLeads: Object.fromEntries(leads.map((l) => [l.id, state?.seenLeads?.[l.id] || TODAY])) });

report.accounts = await checkAccounts(src, feedTexts);
const flagged = report.accounts.filter((a) => a.needsAttention);

const fmt = (e) => `- ${e.date}${e.time ? ' ' + e.time : ''} - ${e.title}${e.location ? ` (${e.location})` : ''}  [id: ${e.id}]`;
const md = [
  '# Jay Park schedule update', '',
  `Run date: ${TODAY}`, '',
  '## Sources', ...report.status.map((s) => `- ${s}`), ...report.notes.map((s) => `- ${s}`), '',
  `## New events (${report.added.length})`, ...report.added.map(fmt), '',
  `## Changed events (${report.changed.length})`, ...report.changed.map(fmt), '',
  `## Removed from official schedule (${report.removed.length})`, ...report.removed.map(fmt), '',
  `## New leads, unverified mentions (${report.newLeads.length})`,
  ...report.newLeads.map((l) => `- [${l.source}] ${l.published} - ${l.title}\n  ${l.link}`), '',
  '## Accounts', ...report.accounts.map((a) => `- ${a.needsAttention ? '⚠️ ' : ''}${a.owner} ${a.platform} @${a.handle}: ${a.verdict}`), '',
  `calendar.ics ${icsChanged ? 'updated' : 'unchanged'}`, '',
].join('\n');
await writeFile(FILES.report, md);
console.log(md);

const important = report.added.length + report.changed.length + report.removed.length + report.newLeads.length + flagged.length;
if (args.has('--notify') && important && process.platform === 'darwin') {
  const parts = [];
  if (report.added.length) parts.push(`${report.added.length} new event(s)`);
  if (report.changed.length) parts.push(`${report.changed.length} changed`);
  if (report.removed.length) parts.push(`${report.removed.length} removed`);
  if (report.newLeads.length) parts.push(`${report.newLeads.length} new lead(s)`);
  if (flagged.length) parts.push(`${flagged.length} account(s) need checking`);
  const text = `${parts.join(', ')} - see .update-report.md`.replace(/["\\]/g, '');
  execFile('osascript', ['-e', `display notification "${text}" with title "Jay Park schedule tracker"`]);
}
