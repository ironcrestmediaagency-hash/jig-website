// Booking engine for jacksoninvestments.agency
// Arizona time (America/Phoenix) is UTC-7 all year: no daylight saving.
// Secrets live only in Vercel environment variables, never in this file.
'use strict';

const OFFSET_MIN = -420; // Arizona = UTC-7
const env = process.env;
const num = (v, d) => (v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));

const CFG = {
  callMin: num(env.CALL_MINUTES, 20),
  startHour: num(env.BOOK_START_HOUR, 9),
  endHour: num(env.BOOK_END_HOUR, 17),
  days: (env.BOOK_DAYS || '0,1,2,3,4,5,6').split(',').map(Number), // 0=Sun..6=Sat
  horizonDays: num(env.BOOK_HORIZON_DAYS, 7),
  noticeMin: num(env.BOOK_NOTICE_MIN, 180),
  bufferMin: num(env.BOOK_BUFFER_MIN, 10),
  stepMin: num(env.BOOK_STEP_MIN, 30),
  calendarId: env.GOOGLE_CALENDAR_ID || 'primary',
  meeting: (env.MEETING_TYPE || 'phone').toLowerCase(), // phone | meet
  holdPct: num(env.BOOK_HOLD_PCT, 35), // share of open times shown as taken
  minOpen: num(env.BOOK_MIN_OPEN, 4),
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Arizona wall clock <-> UTC
function az(ms) {
  const d = new Date(ms + OFFSET_MIN * 60000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: d.getUTCDay() };
}
function azToUtc(y, m, d, h, mi) { return Date.UTC(y, m, d, h, mi) - OFFSET_MIN * 60000; }
const pad = (x) => String(x).padStart(2, '0');
function timeLabel(ms) { const t = az(ms); const h12 = ((t.h + 11) % 12) + 1; return `${h12}:${pad(t.mi)} ${t.h < 12 ? 'a.m.' : 'p.m.'}`; }
function dateKey(ms) { const t = az(ms); return `${t.y}-${pad(t.m + 1)}-${pad(t.d)}`; }
function dateLabel(ms) { const t = az(ms); return `${DOW[t.dow]}, ${MON[t.m]} ${t.d}`; }

// All open slots between now+notice and the horizon, minus busy times (with buffer)
// Deterministic "already booked" look: hide a share of each day's times so the
// calendar never looks wide open. Same times stay held across reloads.
function heldScore(key) {
  let h = 2166136261;
  for (const c of key + '|jig') { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

function generateSlots(nowMs, busy, cfg = CFG, opts = {}) {
  const out = [];
  const earliest = nowMs + cfg.noticeMin * 60000;
  const today = az(nowMs);
  const pad_ = cfg.bufferMin * 60000;
  for (let i = 0; i <= cfg.horizonDays; i++) {
    const dayStart = azToUtc(today.y, today.m, today.d + i, 0, 0);
    const t = az(dayStart);
    if (!cfg.days.includes(t.dow)) continue;
    const day = [];
    for (let mins = cfg.startHour * 60; mins + cfg.callMin <= cfg.endHour * 60; mins += cfg.stepMin) {
      const s = azToUtc(t.y, t.m, t.d, 0, mins);
      const e = s + cfg.callMin * 60000;
      if (s < earliest) continue;
      const isBusy = busy.some((b) => b.start - pad_ < e && b.end + pad_ > s);
      day.push({ start: new Date(s).toISOString(), date: dateKey(s), dateLabel: dateLabel(s), label: timeLabel(s), open: !isBusy });
    }
    // hold a share of the remaining open times, keeping at least cfg.minOpen open
    const openOnes = day.filter((x) => x.open);
    const want = Math.min(Math.round(openOnes.length * cfg.holdPct / 100), Math.max(0, openOnes.length - cfg.minOpen));
    openOnes.map((x) => [heldScore(x.start), x]).sort((a, b) => b[0] - a[0]).slice(0, want).forEach(([, x]) => { x.open = false; });
    for (const x of day) {
      if (opts.withHeld) out.push(x);
      else if (x.open) { const { open, ...rest } = x; out.push(rest); }
    }
  }
  return out;
}

// ---------- Google ----------
let tokenCache = { token: null, exp: 0 };
function configured() { return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN); }

async function accessToken(fetchImpl = fetch) {
  if (tokenCache.token && Date.now() < tokenCache.exp - 60000) return tokenCache.token;
  const r = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token' }).toString(),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('google_auth_failed: ' + (j.error || r.status));
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return j.access_token;
}

async function gapi(path, opts = {}, fetchImpl = fetch) {
  const tok = await accessToken(fetchImpl);
  const r = await fetchImpl('https://www.googleapis.com' + path, { ...opts, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const j = r.status === 204 ? {} : await r.json();
  if (!r.ok) throw new Error('google_api_' + r.status + ': ' + JSON.stringify(j.error || j).slice(0, 200));
  return j;
}

function eventTimes(ev) {
  if (ev.start && ev.start.dateTime) return { start: Date.parse(ev.start.dateTime), end: Date.parse(ev.end.dateTime) };
  if (ev.start && ev.start.date) { // all-day: Arizona midnight to midnight
    const [y, m, d] = ev.start.date.split('-').map(Number); const [y2, m2, d2] = ev.end.date.split('-').map(Number);
    return { start: azToUtc(y, m - 1, d, 0, 0), end: azToUtc(y2, m2 - 1, d2, 0, 0) };
  }
  return null;
}

async function listEvents(timeMinMs, timeMaxMs, extra = '', fetchImpl = fetch) {
  const q = new URLSearchParams({ timeMin: new Date(timeMinMs).toISOString(), timeMax: new Date(timeMaxMs).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '2500' });
  const j = await gapi(`/calendar/v3/calendars/${encodeURIComponent(CFG.calendarId)}/events?${q}${extra}`, {}, fetchImpl);
  return j.items || [];
}

async function busyTimes(nowMs, fetchImpl = fetch) {
  const items = await listEvents(nowMs - 86400000, nowMs + (CFG.horizonDays + 2) * 86400000, '', fetchImpl);
  return items.filter((e) => e.status !== 'cancelled' && e.transparency !== 'transparent').map(eventTimes).filter(Boolean);
}

async function createEvent(b, fetchImpl = fetch) {
  const s = Date.parse(b.start), e = s + CFG.callMin * 60000;
  const meet = CFG.meeting === 'meet';
  const body = {
    summary: `Call: ${b.company} (${b.name})`,
    description: [
      'Booked on jacksoninvestments.agency',
      '', `Name: ${b.name}`, `Company: ${b.company}`, `Phone: ${b.phone}`, `Email: ${b.email}`,
      b.trade ? `Trade: ${b.trade}` : '', b.size ? `Employees: ${b.size}` : '', b.notes ? `Notes: ${b.notes}` : '', b.src ? `Found us via: ${b.src}` : '',
      '', meet ? 'Google Meet link is attached.' : `KJ will call ${b.phone} at the booked time.`,
    ].filter((x) => x !== '').join('\n'),
    location: meet ? undefined : `Phone call to ${b.phone}`,
    start: { dateTime: new Date(s).toISOString(), timeZone: 'America/Phoenix' },
    end: { dateTime: new Date(e).toISOString(), timeZone: 'America/Phoenix' },
    attendees: [{ email: b.email, displayName: b.name }],
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }, { method: 'email', minutes: 60 }] },
    extendedProperties: { private: { jig: 'booking' } },
  };
  if (meet) body.conferenceData = { createRequest: { requestId: 'jig-' + s + '-' + Math.random().toString(36).slice(2, 8), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  const q = new URLSearchParams({ sendUpdates: 'all' }); if (meet) q.set('conferenceDataVersion', '1');
  return gapi(`/calendar/v3/calendars/${encodeURIComponent(CFG.calendarId)}/events?${q}`, { method: 'POST', body: JSON.stringify(body) }, fetchImpl);
}

// ---------- Notifications ----------
// Email to you through your own Gmail (needs the gmail.send permission).
async function emailYou(subject, text, fetchImpl = fetch, to = env.NOTIFY_EMAIL) {
  if (!to) return false;
  const subj = '=?UTF-8?B?' + Buffer.from(subject, 'utf8').toString('base64') + '?=';
  const raw = Buffer.from([`To: ${to}`, `Subject: ${subj}`, 'Content-Type: text/plain; charset="UTF-8"', '', text].join('\r\n')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await gapi('/gmail/v1/users/me/messages/send', { method: 'POST', body: JSON.stringify({ raw }) }, fetchImpl);
  return true;
}
// Real SMS to your phone through Twilio (optional: only runs when its variables are set).
async function textYou(body, fetchImpl = fetch) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: tok, TWILIO_FROM: from, ALERT_PHONE: to } = env;
  if (!sid || !tok || !from || !to) return false;
  const r = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + tok).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: from, Body: body.slice(0, 600) }).toString(),
  });
  if (!r.ok) throw new Error('twilio_' + r.status);
  return true;
}
// Free text through the carrier's email-to-text address (e.g. 6025551234@vtext.com). Short, first line only.
async function smsByEmail(text, fetchImpl = fetch) {
  const to = env.SMS_EMAIL; if (!to) return false;
  const short = String(text).split('\n')[0].slice(0, 155);
  return emailYou('JIG', short, fetchImpl, to);
}
async function notify(subject, text, fetchImpl = fetch) {
  const res = await Promise.allSettled([textYou(text, fetchImpl), emailYou(subject, text, fetchImpl), smsByEmail(text, fetchImpl)]);
  return res.map((x) => (x.status === 'fulfilled' ? x.value : String(x.reason && x.reason.message)));
}

// ---------- Validation ----------
const clean = (v, max) => String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
function validate(body) {
  const b = {
    start: clean(body.start, 40), name: clean(body.name, 80), company: clean(body.company, 120), phone: clean(body.phone, 30),
    email: clean(body.email, 120), trade: clean(body.trade, 40), size: clean(body.size, 20), notes: String(body.notes || '').trim().slice(0, 800), website: clean(body.website, 200), src: clean(body.src, 200),
  };
  const errs = [];
  if (!b.name) errs.push('name'); if (!b.company) errs.push('company');
  if (b.phone.replace(/\D/g, '').length < 10) errs.push('phone');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) errs.push('email');
  if (isNaN(Date.parse(b.start))) errs.push('time');
  return { b, errs };
}

module.exports = { CFG, generateSlots, configured, busyTimes, createEvent, listEvents, eventTimes, notify, validate, timeLabel, dateLabel, dateKey, az, azToUtc };
