'use strict';
const bk = require('../lib/booking.js');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
  if (!bk.configured()) return res.status(503).json({ error: 'not_configured' });
  try {
    const now = Date.now();
    const slots = bk.generateSlots(now, await bk.busyTimes(now), bk.CFG, { withHeld: true });
    const t = bk.az(now);
    res.status(200).json({ tz: 'America/Phoenix', callMin: bk.CFG.callMin, meeting: bk.CFG.meeting, today: bk.dateKey(now), lastDay: bk.dateKey(bk.azToUtc(t.y, t.m, t.d + bk.CFG.horizonDays, 12, 0)), slots });
  } catch (e) {
    console.error('slots failed', e.message);
    res.status(502).json({ error: 'calendar_unavailable' });
  }
};
