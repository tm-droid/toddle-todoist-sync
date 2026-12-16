// The three tabs a student sees: Classes (theirs to edit), Log, and a
// hidden Synced tab that remembers every task we've made.

const CLASSES = 'Classes';
const LOG = 'Log';
const SYNCED = 'Synced';
// origin: 'made' (we created it) or 'found' (it was already there; undo leaves it alone)
const SYNCED_HEADER = ['key', 'link', 'app', 'task id', 'due', 'title', 'state', 'class', 'origin'];

function book() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function tab(name, header) {
  const ss = book();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (header) {
      sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

// ---- Classes -------------------------------------------------------------
// Toddle's name | What you call it | Priority | Skip

function readClasses() {
  const sh = tab(CLASSES, ['Toddle calls it', 'You call it', 'Priority', 'Skip']);
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues() : [];
  const map = {};
  for (const r of rows) {
    const name = String(r[0]).trim();
    if (!name) continue;
    map[name] = {
      name: String(r[1]).trim() || name,
      high: /high/i.test(String(r[2])),
      skip: r[3] === true || /^(y|yes|true|x)$/i.test(String(r[3]).trim()),
    };
  }
  return map;
}

// Adds any class we haven't seen yet, with a tidied-up guess at a name.
function addNewClasses(names) {
  const known = readClasses();
  const fresh = names.filter((n) => n && !known[n]);
  if (!fresh.length) return [];
  const sh = tab(CLASSES);
  const start = sh.getLastRow() + 1;
  sh.getRange(start, 1, fresh.length, 4).setValues(fresh.map((n) => [n, shortClassName(n), 'Normal', false]));
  sh.getRange(start, 3, fresh.length, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Normal', 'High'], true).build());
  sh.getRange(start, 4, fresh.length, 1).insertCheckboxes();
  return fresh;
}

// "AP Spanish Language/Culture 2" -> "AP Spanish Language/Culture"
// "Accelerated Chemistry** 2" -> "Accelerated Chemistry"
// Students rename these anyway; this just saves them some typing.
function shortClassName(n) {
  return String(n).replace(/\*+/g, '').replace(/\s+\d+$/, '').replace(/\s{2,}/g, ' ').trim() || n;
}

// ---- Log -----------------------------------------------------------------

function log(line) {
  const sh = tab(LOG, ['When', 'What happened']);
  sh.insertRowAfter(1);
  sh.getRange(2, 1, 1, 2).setValues([[new Date(), line]]);
  const extra = sh.getLastRow() - 201;
  if (extra > 0) sh.deleteRows(202, extra);
}

// ---- Synced (hidden) -----------------------------------------------------

function syncedTab() {
  const sh = tab(SYNCED, SYNCED_HEADER);
  if (!sh.isSheetHidden()) sh.hideSheet();
  return sh;
}

function readSynced() {
  const sh = syncedTab();
  const n = sh.getLastRow() - 1;
  const rows = n > 0 ? sh.getRange(2, 1, n, SYNCED_HEADER.length).getValues() : [];
  return rows.map((r, i) => ({
    row: i + 2,
    key: String(r[0]), link: String(r[1]), app: String(r[2]), id: String(r[3]),
    due: String(r[4]), title: String(r[5]), state: String(r[6]), className: String(r[7]),
    origin: String(r[8]) || 'made',
  }));
}

function writeSynced(records) {
  const sh = syncedTab();
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SYNCED_HEADER.length).clearContent();
  if (!records.length) return;
  // Plain text, or Sheets turns "2026-12-18" into a date and ids into numbers.
  sh.getRange(2, 1, records.length, SYNCED_HEADER.length).setNumberFormat('@').setValues(records.map((r) =>
    [r.key, r.link, r.app, r.id, r.due, r.title, r.state, r.className, r.origin || 'made']));
}
