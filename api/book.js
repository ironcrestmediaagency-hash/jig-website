'use strict';
const bk = require('../lib/booking.js');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!bk.configured()) return res.status(503).json({ error: 'not_configured' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const { b, errs } = bk.validate(body || {});
  if (b.website) return res.status(200).json({ ok: true, label: '' }); // spam trap: pretend success
  if (errs.length) return res.status(400).json({ error: 'invalid', fields: errs });
  try {
    const now = Date.now();
    const open = bk.generateSlots(now, await bk.busyTimes(now));
    const slot = open.find((s) => Date.parse(s.start) === Date.parse(b.start));
    if (!slot) return res.status(409).json({ error: 'taken' });
    const ev = await bk.createEvent(b);
    const when = `${slot.dateLabel} at ${slot.label} AZ`;
    const sms = `New call booked: ${when}. ${b.company} (${b.name}) ${b.phone}. ${bk.CFG.callMin} min.`;
    const notified = await bk.notify(`New call booked: ${b.company}, ${when}`, sms + (b.notes ? `\nNotes: ${b.notes}` : '') + `\nEmail: ${b.email}` + (b.src ? `\nFound us via: ${b.src}` : ''));
    console.log('booked', ev.id, 'notify', JSON.stringify(notified));
    res.status(200).json({ ok: true, label: when, meet: ev.hangoutLink || null });
  } catch (e) {
    console.error('book failed', e.message);
    res.status(502).json({ error: 'calendar_unavailable' });
  }
};
