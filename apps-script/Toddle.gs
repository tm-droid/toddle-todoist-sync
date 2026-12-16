// Turns Toddle calendar events into assignments.
//
// Each Toddle event's description is a few labelled lines, e.g.
//   Task Type: Assessment
//   Classes: AP Spanish Language/Culture 2
//   View Task: https://share.toddleapp.com/tiny/abc123
//   Description: ...

function fetchToddleFeed(url) {
  const res = UrlFetchApp.fetch(normaliseFeedUrl(url), {
    muteHttpExceptions: true,
    followRedirects: true,
  });
  const code = res.getResponseCode();
  if (code !== 200) {
    throw new Error('Toddle\'s calendar link answered ' + code + '. Copy a fresh link from Toddle and paste it again.');
  }
  const text = res.getContentText();
  if (text.indexOf('BEGIN:VCALENDAR') < 0) {
    throw new Error('That link doesn\'t look like a calendar. In Toddle use Calendar > Subscribe > Others and copy the link it gives you.');
  }
  return text;
}

// Toddle (and Google) sometimes hand out webcal:// links.
function normaliseFeedUrl(url) {
  return String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');
}

function toddleField(description, label) {
  const m = description.match(new RegExp('^\\s*' + label + ':\\s*(.+)$', 'mi'));
  return m ? m[1].trim() : '';
}

function readAssignments(icsText_, tz) {
  const out = [];
  for (const ev of parseIcs(icsText_)) {
    const description = icsText(ev.DESCRIPTION);
    const type = toddleField(description, 'Task Type');
    const cls = toddleField(description, 'Classes');
    if (!type && !cls) continue; // holidays, school events
    const link = (toddleField(description, 'View Task').match(/https?:\/\/\S+/) || [''])[0];
    // The deadline is the end of the event; fall back to the start.
    const due = icsDate(ev.DTEND, tz) || icsDate(ev.DTSTART, tz);
    if (!due) continue;
    const title = icsText(ev.SUMMARY).trim() || 'Untitled task';
    out.push({
      uid: ev.UID ? ev.UID.value.trim() : '',
      link: link,
      title: title,
      type: type,
      className: cls,
      due: due,
      notes: toddleField(description, 'Description'),
      doNotSubmit: /do not submit/i.test(description),
    });
  }
  return out;
}

function assignmentKey(a) {
  return a.uid || a.link || ('title:' + a.title.toLowerCase() + '|' + a.className);
}

// Tests, quizzes and anything Toddle calls an assessment.
function isAssessment(a) {
  if (/assessment/i.test(a.type)) return true;
  return /\b(quiz|test|exam|prueba|summative|formative)\b/i.test(a.title);
}

function verbTitle(a) {
  const t = a.title;
  if (/^(finish|complete|submit|take|prepare|study|review|read|write|do)\b/i.test(t)) return t;
  if (isAssessment(a)) return /\b(test|exam|summative)\b/i.test(t) ? 'Prepare for ' + t : 'Take ' + t;
  if (/\b(due|project|essay|draft|submission|report|presentation|poster)\b/i.test(t)) return 'Submit ' + t;
  return 'Finish ' + t;
}
