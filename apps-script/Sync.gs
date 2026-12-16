// The sync itself.
//
// Rules, learned the hard way with the first version of this script:
// - an assignment is matched by its calendar id, or failing that its Toddle link
// - new upcoming work gets added; a moved due date or renamed title is copied over
// - once you tick a task off or delete it, it's yours: never reopened, never re-added
// - past-due work, "do not submit" items and classes you skip are left out

const APPS = { todoist: TodoistApp, gtasks: GoogleTasksApp, notion: NotionApp };
const TIME_BUDGET_MS = 4.5 * 60 * 1000; // Apps Script stops a run at 6 minutes

function appFor(name) {
  const app = APPS[name];
  if (!app) throw new Error('Pick a to-do app in Set up first.');
  return app;
}

function todayIn(tz) {
  return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
}

function dueString(due) {
  return due.date + (due.time ? ' ' + due.time : '');
}

// Toddle's assignment -> what we'd put in the to-do app.
function toTask(a, cls, s) {
  const isTest = isAssessment(a);
  let priority = 3;
  if (cls.high) priority = 2;
  if (isTest && s.testsFirst === 'yes') priority = 1;
  return {
    title: s.titles === 'verb' ? verbTitle(a) : a.title,
    toddleTitle: a.title,
    className: cls.name,
    due: a.due,
    link: a.link,
    notes: a.notes,
    isTest: isTest,
    priority: priority,
  };
}

// Works out what a sync would do. Shared by Preview and the real thing so
// what you preview is exactly what happens.
function planSync(s, assignments, classes, records, today, found) {
  const mine = records.filter((r) => r.app === s.app);
  const byKey = {};
  const byLink = {};
  mine.forEach((r) => {
    byKey[r.key] = r;
    if (r.link) byLink[r.link] = r;
  });
  const steps = [];
  const seen = {};
  let skipped = 0;
  for (const a of assignments) {
    const key = assignmentKey(a);
    if (seen[key]) continue;
    seen[key] = true;
    const cls = classes[a.className] || { name: shortClassName(a.className), high: false, skip: false };
    if (a.doNotSubmit || cls.skip) { skipped++; continue; }
    const task = toTask(a, cls, s);
    const rec = byKey[key] || (a.link && byLink[a.link]);
    if (rec) {
      if (rec.state !== 'open') continue;
      if (a.due.date < today) continue;
      if (rec.due !== dueString(a.due) || rec.title !== task.title) {
        steps.push({ kind: 'update', key: key, rec: rec, task: task, from: rec.due });
      }
      continue;
    }
    if (a.due.date < today) { skipped++; continue; }
    if (found && a.link && found[a.link]) {
      steps.push({ kind: 'found', key: key, task: task, id: found[a.link] });
      continue;
    }
    steps.push({ kind: 'add', key: key, task: task });
  }
  steps.sort((x, y) => (dueString(x.task.due) < dueString(y.task.due) ? -1 : 1));
  return { steps: steps, skipped: skipped };
}

function loadAssignments(s) {
  if (!s.feedUrl) throw new Error('Paste your Toddle calendar link in Set up first.');
  const tz = Session.getScriptTimeZone();
  const assignments = readAssignments(fetchToddleFeed(s.feedUrl), tz);
  const names = [];
  assignments.forEach((a) => { if (names.indexOf(a.className) < 0) names.push(a.className); });
  addNewClasses(names.sort());
  return { assignments: assignments, today: todayIn(tz) };
}

function previewSync() {
  const s = getSettings();
  const { assignments, today } = loadAssignments(s);
  const plan = planSync(s, assignments, readClasses(), readSynced(), today, null);
  return {
    total: assignments.length,
    skipped: plan.skipped,
    steps: plan.steps.slice(0, 40).map((st) => ({
      kind: st.kind, title: st.task.title, className: st.task.className,
      due: dueString(st.task.due), from: st.from || '', isTest: st.task.isTest,
    })),
    more: Math.max(0, plan.steps.length - 40),
  };
}

function runSync() {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) return 'Already syncing.';
  try {
    return runSyncLocked();
  } finally {
    lock.releaseLock();
  }
}

function runSyncLocked() {
  const started = Date.now();
  const s = getSettings();
  const app = appFor(s.app);
  if (app.needsToken && !s.token) throw new Error('Connect ' + app.label + ' in Set up first.');
  const { assignments, today } = loadAssignments(s);
  const records = readSynced();
  const ctx = app.prepare(getSettings());
  const firstRun = !records.some((r) => r.app === s.app);
  const found = firstRun && app.existing ? app.existing(ctx) : null;
  const plan = planSync(s, assignments, readClasses(), records, today, found);

  let added = 0, moved = 0, adopted = 0, closed = 0, left = 0;
  const problems = [];
  for (const st of plan.steps) {
    if (Date.now() - started > TIME_BUDGET_MS) { left++; continue; }
    try {
      if (st.kind === 'add') {
        const id = app.create(ctx, st.task);
        records.push(newRecord(s.app, st, id, 'made'));
        added++;
      } else if (st.kind === 'found') {
        records.push(newRecord(s.app, st, st.id, 'found'));
        adopted++;
      } else {
        const state = app.state(ctx, st.rec.id);
        if (state !== 'open') { st.rec.state = state; closed++; continue; }
        app.update(ctx, st.rec.id, st.task);
        st.rec.due = dueString(st.task.due);
        st.rec.title = st.task.title;
        moved++;
      }
    } catch (e) {
      problems.push(st.task.title + ': ' + e.message);
      if (e.code === 401 || e.code === 403) break;
    }
  }
  writeSynced(records);

  const bits = [];
  if (added) bits.push('added ' + added);
  if (moved) bits.push('updated ' + moved);
  if (adopted) bits.push('matched ' + adopted + ' you already had');
  if (closed) bits.push(closed + ' already done');
  if (left) bits.push(left + ' left for next time');
  if (problems.length) bits.push(problems.length + ' failed (' + problems[0] + ')');
  const summary = bits.length ? cap(bits.join(', ')) : 'Nothing new';
  log(summary);
  PropertiesService.getUserProperties().setProperties({
    lastSync: new Date().toISOString(),
    lastSummary: summary,
  });
  return summary;
}

function newRecord(app, st, id, origin) {
  return {
    key: st.key, link: st.task.link, app: app, id: String(id), due: dueString(st.task.due),
    title: st.task.title, state: 'open', className: st.task.className, origin: origin,
  };
}

function cap(t) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Undo: deletes the still-open tasks this sheet made in the current app,
// leaves anything you'd already ticked off or made yourself, and forgets
// them so syncing again starts fresh.
function removeEverything() {
  stopSyncing();
  const s = getSettings();
  const app = appFor(s.app);
  const ctx = app.prepare(s);
  const records = readSynced();
  let removed = 0;
  const keep = [];
  for (const r of records) {
    if (r.app !== s.app || r.origin !== 'made') { keep.push(r); continue; }
    if (r.state === 'open') {
      try {
        if (app.state(ctx, r.id) === 'open') { app.remove(ctx, r.id); removed++; }
      } catch (e) {
        keep.push(r);
        continue;
      }
    }
  }
  writeSynced(keep);
  log('Removed ' + removed + ' task' + (removed === 1 ? '' : 's') + ' and stopped syncing');
  return removed;
}

// ---- schedule --------------------------------------------------------------

function scheduledSync() {
  try {
    runSync();
  } catch (e) {
    log('Didn\'t sync: ' + e.message);
  }
}

function startSyncing() {
  stopSyncing();
  const hours = [1, 2, 4, 6, 8, 12].indexOf(+getSettings().every) >= 0 ? +getSettings().every : 4;
  ScriptApp.newTrigger('scheduledSync').timeBased().everyHours(hours).create();
  return runSync();
}

function stopSyncing() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'scheduledSync')
    .forEach((t) => ScriptApp.deleteTrigger(t));
}

function isSyncing() {
  return ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'scheduledSync');
}
