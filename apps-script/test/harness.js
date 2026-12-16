// Runs the Apps Script files in Node with small fakes of the Google
// services and of Todoist / Notion, so the sync can be tested offline.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..');

function fmt(d, tz, pattern) {
  const parts = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).forEach((p) => { parts[p.type] = p.value; });
  return pattern.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day)
    .replace('HH', parts.hour).replace('mm', parts.minute).replace('ss', parts.second);
}

class FakeRange {
  constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
  setValues(v) {
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.set(this.r + i, this.c + j, v[i][j]);
    return this;
  }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sheet.get(this.r + i, this.c + j)); out.push(row); }
    return out;
  }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.set(this.r + i, this.c + j, ''); return this; }
  setFontWeight() { return this; }
  setNumberFormat() { return this; }
  setDataValidation() { return this; }
  insertCheckboxes() { for (let i = 0; i < this.nr; i++) this.sheet.set(this.r + i, this.c, false); return this; }
}

class FakeSheet {
  constructor(name) { this.name = name; this.rows = []; this.hidden = false; }
  get(r, c) { const row = this.rows[r - 1]; return row && row[c - 1] !== undefined ? row[c - 1] : ''; }
  set(r, c, v) { while (this.rows.length < r) this.rows.push([]); this.rows[r - 1][c - 1] = v; }
  getLastRow() {
    for (let i = this.rows.length; i > 0; i--) if ((this.rows[i - 1] || []).some((v) => v !== '' && v !== undefined)) return i;
    return 0;
  }
  getRange(r, c, nr, nc) { return new FakeRange(this, r, c, nr || 1, nc || 1); }
  setFrozenRows() {}
  insertRowAfter(r) { this.rows.splice(r, 0, []); }
  deleteRows(r, n) { this.rows.splice(r - 1, n); }
  isSheetHidden() { return this.hidden; }
  hideSheet() { this.hidden = true; }
}

function makeEnv(opts) {
  const sheets = {};
  const props = {};
  const calls = [];
  const triggers = [];
  const env = { sheets, props, calls, triggers, feed: opts.feed, todoist: null, gtasks: null, notion: null };

  // ---- fake Todoist -------------------------------------------------------
  const td = { projects: [{ id: 'inbox', name: 'Inbox', inbox_project: true }], sections: [], tasks: {}, n: 0 };
  env.todoist = td;
  function todoist(method, url, body) {
    const u = new URL(url);
    const p = u.pathname.replace('/api/v1', '');
    const q = Object.fromEntries(u.searchParams);
    const id = () => 'T' + (++td.n);
    if (method === 'get' && p === '/projects') return { results: td.projects };
    if (method === 'post' && p === '/projects') { const x = { id: id(), name: body.name, parent_id: body.parent_id || null }; td.projects.push(x); return x; }
    if (method === 'get' && p === '/sections') return { results: td.sections.filter((s) => s.project_id === q.project_id) };
    if (method === 'post' && p === '/sections') { const x = { id: id(), name: body.name, project_id: body.project_id }; td.sections.push(x); return x; }
    if (method === 'get' && p === '/tasks') return { results: Object.values(td.tasks).filter((t) => !t.checked && t.project_id === q.project_id) };
    if (method === 'post' && p === '/tasks') { const x = Object.assign({ id: id(), checked: false }, body); td.tasks[x.id] = x; return x; }
    let m = p.match(/^\/tasks\/(\w+)$/);
    if (m) {
      const t = td.tasks[m[1]];
      if (!t) return 404;
      if (method === 'get') return t;
      if (method === 'post') { delete t.due_date; delete t.due_datetime; Object.assign(t, body); return t; }
      if (method === 'delete') { delete td.tasks[m[1]]; return {}; }
    }
    throw new Error('fake todoist: ' + method + ' ' + p);
  }

  // ---- fake Notion ---------------------------------------------------------
  const nt = { db: { id: 'a'.repeat(32), properties: { Name: { type: 'title' }, Status: { type: 'status' } } }, pages: {}, n: 0 };
  env.notion = nt;
  function notion(method, url, body) {
    const p = new URL(url).pathname.replace('/v1', '');
    if (method === 'post' && p === '/search') return { results: [{ id: nt.db.id, title: [{ plain_text: 'Homework' }] }] };
    if (p === '/databases/' + nt.db.id) {
      if (method === 'patch') { for (const k in body.properties) nt.db.properties[k] = { type: Object.keys(body.properties[k])[0] }; }
      return nt.db;
    }
    if (method === 'post' && p === '/pages') { const x = { id: 'P' + (++nt.n), properties: body.properties, archived: false }; nt.pages[x.id] = x; return x; }
    const m = p.match(/^\/pages\/(\w+)$/);
    if (m) {
      const pg = nt.pages[m[1]];
      if (!pg) return 404;
      if (method === 'get') return pg;
      if (body.archived) pg.archived = true;
      if (body.properties) Object.assign(pg.properties, body.properties);
      return pg;
    }
    throw new Error('fake notion: ' + method + ' ' + p);
  }

  // ---- fake Google Tasks ----------------------------------------------------
  const gt = { lists: [{ id: 'L0', title: 'My Tasks' }], tasks: {}, n: 0 };
  env.gtasks = gt;
  const Tasks = {
    Tasklists: {
      list: () => ({ items: gt.lists }),
      insert: (b) => { const x = { id: 'L' + (++gt.n), title: b.title }; gt.lists.push(x); return x; },
    },
    Tasks: {
      insert: (b, list) => { const x = Object.assign({ id: 'G' + (++gt.n), list, status: 'needsAction' }, b); gt.tasks[x.id] = x; calls.push(['gtasks', 'insert']); return x; },
      patch: (b, list, id) => { Object.assign(gt.tasks[id], b); calls.push(['gtasks', 'patch']); return gt.tasks[id]; },
      get: (list, id) => { if (!gt.tasks[id]) throw new Error('Not Found'); return gt.tasks[id]; },
      remove: (list, id) => { delete gt.tasks[id]; },
    },
  };

  const response = (code, body) => ({
    getResponseCode: () => code,
    getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });

  const ctx = {
    console,
    URL,
    UrlFetchApp: {
      fetch(url, o) {
        const method = ((o && o.method) || 'get').toLowerCase();
        const body = o && o.payload ? JSON.parse(o.payload) : undefined;
        calls.push([method, url.replace(/\?.*/, '')]);
        if (url.startsWith('https://feed.example')) return env.feed === null ? response(404, 'gone') : response(200, env.feed);
        let r;
        if (url.startsWith('https://api.todoist.com')) r = todoist(method, url, body);
        else if (url.startsWith('https://api.notion.com')) r = notion(method, url, body);
        else throw new Error('unexpected fetch ' + url);
        return r === 404 ? response(404, '') : response(200, r);
      },
    },
    Utilities: { formatDate: fmt, sleep() {} },
    Session: { getScriptTimeZone: () => 'Asia/Singapore' },
    PropertiesService: {
      getUserProperties: () => ({
        getProperties: () => Object.assign({}, props),
        getProperty: (k) => (k in props ? props[k] : null),
        setProperties: (o) => { Object.assign(props, o); },
      }),
    },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (n) => sheets[n] || null,
        insertSheet: (n) => (sheets[n] = new FakeSheet(n)),
        setActiveSheet() {},
      }),
      newDataValidation: () => ({ requireValueInList() { return this; }, build() { return {}; } }),
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => ({ timeBased: () => ({ everyHours: (h) => ({ create: () => { triggers.push({ getHandlerFunction: () => fn, hours: h }); } }) }) }),
    },
    Tasks,
  };
  vm.createContext(ctx);
  const files = ['Ics.gs', 'Toddle.gs', 'Settings.gs', 'Sheet.gs', 'Http.gs', 'apps/Todoist.gs', 'apps/GoogleTasks.gs', 'apps/Notion.gs', 'Sync.gs', 'Menu.gs'];
  const code = files.map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n;\n') +
    '\n;globalThis.__api = { parseIcs, readAssignments, planSync, runSync, previewSync, removeEverything, startSyncing, saveSettings, getSettings, readClasses, readSynced, checkFeed, connectApp, verbTitle, shortClassName, publicSettings };';
  vm.runInContext(code, ctx, { filename: 'apps-script.js' });
  env.api = ctx.__api;
  return env;
}

module.exports = { makeEnv };
