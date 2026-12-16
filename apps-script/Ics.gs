// Small iCalendar reader. Only what Toddle's feed needs: VEVENTs, their
// properties, folded lines, escapes, and the three date shapes
// (floating, UTC "Z", TZID=..., and all-day VALUE=DATE).

function parseIcs(text) {
  // Lines are folded at 75 bytes: a line starting with a space or tab
  // continues the previous one.
  const lines = String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  let ev = null;
  let depth = 0; // ignore VALARMs and anything nested inside an event
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = {}; depth = 0; continue; }
    if (line === 'END:VEVENT') { if (ev) events.push(ev); ev = null; continue; }
    if (!ev) continue;
    if (line.startsWith('BEGIN:')) { depth++; continue; }
    if (line.startsWith('END:')) { depth--; continue; }
    if (depth > 0) continue;
    const colon = findValueColon(line);
    if (colon < 0) continue;
    const head = line.slice(0, colon).split(';');
    const name = head[0].toUpperCase();
    const params = {};
    for (const p of head.slice(1)) {
      const eq = p.indexOf('=');
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    ev[name] = { value: line.slice(colon + 1), params: params };
  }
  return events;
}

// The first colon that isn't inside a quoted parameter value.
function findValueColon(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) return i;
  }
  return -1;
}

function icsText(prop) {
  if (!prop) return '';
  return prop.value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\;/g, ';')
    .replace(/\\\\/g, '\\');
}

// Returns { date: 'YYYY-MM-DD', time: 'HH:mm' | null } in the given time
// zone, or null. All-day values keep their date as written.
function icsDate(prop, tz) {
  if (!prop) return null;
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/);
  if (!m) return null;
  const day = m[1] + '-' + m[2] + '-' + m[3];
  if (!m[4] || prop.params.VALUE === 'DATE') return { date: day, time: null };
  if (m[7] === 'Z') {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return { date: formatInZone(d, tz, 'yyyy-MM-dd'), time: formatInZone(d, tz, 'HH:mm') };
  }
  const zone = prop.params.TZID;
  if (zone && zone !== tz) {
    // Wall time in another zone: find the instant, then show it in ours.
    const d = wallTimeToDate(+m[1], +m[2], +m[3], +m[4], +m[5], zone);
    if (d) return { date: formatInZone(d, tz, 'yyyy-MM-dd'), time: formatInZone(d, tz, 'HH:mm') };
  }
  return { date: day, time: m[4] + ':' + m[5] };
}

function formatInZone(d, tz, pattern) {
  return Utilities.formatDate(d, tz, pattern);
}

// Guess the UTC instant for a wall-clock time in `zone` (two passes is
// enough for any real offset, DST included).
function wallTimeToDate(y, mo, d, h, mi, zone) {
  try {
    let guess = Date.UTC(y, mo - 1, d, h, mi);
    for (let i = 0; i < 2; i++) {
      const shown = Utilities.formatDate(new Date(guess), zone, 'yyyy-MM-dd HH:mm').match(/(\d+)-(\d+)-(\d+) (\d+):(\d+)/);
      const shownUtc = Date.UTC(+shown[1], +shown[2] - 1, +shown[3], +shown[4], +shown[5]);
      guess += Date.UTC(y, mo - 1, d, h, mi) - shownUtc;
    }
    return new Date(guess);
  } catch (e) {
    return null;
  }
}
