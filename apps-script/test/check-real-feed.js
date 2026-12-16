// Reads a real Toddle feed (URL in TODDLE_ICS_URL) and prints only counts,
// never titles or class names, so it's safe to run where logs are public.
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./harness');

(async () => {
  const url = String(process.env.TODDLE_ICS_URL || '').replace(/^webcals?:\/\//i, 'https://');
  if (!url) throw new Error('TODDLE_ICS_URL not set');
  const res = await fetch(url);
  const text = await res.text();
  console.log('http', res.status, 'bytes', text.length, 'calendar', text.includes('BEGIN:VCALENDAR'));
  const env = makeEnv({ feed: text });
  const events = env.api.parseIcs(text);
  const list = env.api.readAssignments(text, 'Asia/Singapore');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' });
  const count = (f) => events.filter(f).length;
  const types = {};
  list.forEach((a) => { types[a.type] = (types[a.type] || 0) + 1; });
  const classes = new Set(list.map((a) => a.className));
  const uids = new Set(list.map((a) => a.uid));
  console.log({
    events: events.length,
    assignments: list.length,
    upcoming: list.filter((a) => a.due.date >= today).length,
    classes: classes.size,
    classesEndingInNumber: [...classes].filter((c) => /\s\d+$/.test(c)).length,
    classesWithComma: [...classes].filter((c) => c.includes(',')).length,
    types,
    withUid: list.filter((a) => a.uid).length,
    uniqueUids: uids.size,
    withLink: list.filter((a) => a.link).length,
    withNotes: list.filter((a) => a.notes).length,
    timed: list.filter((a) => a.due.time).length,
    allDay: list.filter((a) => !a.due.time).length,
    startEqualsEnd: count((e) => e.DTSTART && e.DTEND && e.DTSTART.value === e.DTEND.value),
    withTzid: count((e) => e.DTEND && e.DTEND.params.TZID),
    utcTimes: count((e) => e.DTEND && /Z$/.test(e.DTEND.value)),
    dueTimes: [...new Set(list.map((a) => a.due.time || 'all-day'))].slice(0, 8),
    doNotSubmit: list.filter((a) => a.doNotSubmit).length,
    nonAssignmentEvents: events.length - list.length,
    assessmentsByRule: list.filter((a) => /assessment/i.test(a.type) || /\b(quiz|test|exam|prueba|summative|formative)\b/i.test(a.title)).length,
  });
  // How many upcoming ones the current live sync already made.
  const synced = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, '../../synced_links.json'), 'utf8')));
  const up = list.filter((a) => a.due.date >= today);
  console.log('upcoming already synced by the live script:', up.filter((a) => synced.has(a.link)).length, 'of', up.length);

  // Dry run of the planner against an empty to-do app with default settings.
  env.api.saveSettings({ feedUrl: 'https://feed.example/x', app: 'todoist', token: 'x' });
  const plan = env.api.previewSync();
  console.log('preview on an empty app:', { adds: plan.steps.length + plan.more, skipped: plan.skipped });
})().catch((e) => { console.error(e.message); process.exit(1); });
