'use strict';
// Runs every morning (see vercel.json) and texts/emails you today's booked calls.
const bk = require('../lib/booking.js');

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' });
  if (!bk.configured()) return res.status(503).json({ error: 'not_configured' });
  try {
    const t = bk.az(Date.now());
    const start = bk.azToUtc(t.y, t.m, t.d, 0, 0), end = start + 86400000;
    const items = (await bk.listEvents(start, end, '&privateExtendedProperty=' + encodeURIComponent('jig=booking'))).filter((e) => e.status !== 'cancelled');
    if (!items.length) {
      if (process.env.DAILY_EMPTY_TEXT === '1') await bk.notify('No calls booked today', 'No calls booked today.');
      return res.status(200).json({ ok: true, count: 0 });
    }
    const lines = items.map((e) => { const s = bk.eventTimes(e).start; return `${bk.timeLabel(s)} ${(e.summary || '').replace(/^Call:\s*/, '')}`; });
    const text = `Today's calls (${items.length}): ` + lines.join('; ');
    await bk.notify(`Today's calls: ${items.length}`, text);
    res.status(200).json({ ok: true, count: items.length });
  } catch (e) {
    console.error('daily failed', e.message);
    res.status(502).json({ error: 'failed' });
  }
};
