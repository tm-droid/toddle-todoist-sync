// node apps-script/test/run.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./harness');

const FEED = fs.readFileSync(path.join(__dirname, 'fixtures/feed.ics'), 'utf8');
const URL_ = 'https://feed.example/toddle.ics';

function setup(app, extra) {
  const env = makeEnv({ feed: FEED });
  env.api.saveSettings(Object.assign({ feedUrl: URL_, app, token: app === 'gtasks' ? '' : 'tok' }, extra || {}));
  return env;
}

const openTodoist = (env) => Object.values(env.todoist.tasks).filter((t) => !t.checked);

test('reads Toddle events: folding, escapes, dates, skips holidays', () => {
  const env = makeEnv({ feed: FEED });
  const list = env.api.readAssignments(FEED, 'Asia/Singapore');
  assert.equal(list.length, 6); // holiday dropped, everything else kept for later rules
  const lab = list.find((a) => a.uid === 'task-101@toddleapp.com');
  assert.equal(lab.className, 'Accelerated Chemistry** 2');
  assert.equal(lab.link, 'https://share.toddleapp.com/tiny/AAA111');
  assert.equal(lab.notes, 'Write up the titration lab, include graphs');
  assert.deepEqual({ ...lab.due }, { date: '2099-10-20', time: '23:59' }); // 15:59Z is 11:59 pm in Singapore
  const spanish = list.find((a) => a.uid === 'task-102@toddleapp.com');
  assert.deepEqual({ ...spanish.due }, { date: '2099-10-22', time: null });
  const english = list.find((a) => a.uid === 'task-103@toddleapp.com');
  assert.deepEqual({ ...english.due }, { date: '2099-10-25', time: '22:00' }); // 10 am New York = 10 pm Singapore
  assert.equal(list.find((a) => a.uid === 'task-105@toddleapp.com').doNotSubmit, true);
});

test('webcal links and bad links', () => {
  const env = setup('todoist');
  env.feed = null;
  assert.throws(() => env.api.checkFeed(URL_), /answered 404/);
  env.feed = '<html>sign in</html>';
  assert.throws(() => env.api.checkFeed(URL_), /doesn't look like a calendar/);
  env.feed = FEED;
  const r = env.api.checkFeed('webcal://feed.example/toddle.ics');
  assert.equal(r.assignments, 6);
  assert.equal(r.upcoming, 5);
  assert.equal(env.api.getSettings().feedUrl, 'https://feed.example/toddle.ics');
});

test('class names get a tidy default and land in the Classes tab', () => {
  const env = setup('todoist');
  env.api.checkFeed(URL_);
  const classes = env.api.readClasses();
  assert.equal(classes['Accelerated Chemistry** 2'].name, 'Accelerated Chemistry');
  assert.equal(classes['AP Spanish Language/Culture 2'].name, 'AP Spanish Language/Culture');
  assert.equal(Object.keys(classes).length, 5);
});

test('preview changes nothing', () => {
  const env = setup('todoist');
  const p = env.api.previewSync();
  assert.equal(p.steps.length, 4); // 6 assignments - past due - do not submit
  assert.ok(!env.calls.some(([m, u]) => u.includes('todoist')));
});

test('Todoist: first sync adds upcoming work, adopts what is already there', () => {
  const env = setup('todoist', { target: 'inbox', layout: 'sections', titles: 'verb' });
  // A task the old script made for the Spanish test.
  env.todoist.tasks.old = { id: 'old', project_id: 'inbox', content: 'Take Prueba 4', description: '[Prueba 4](https://share.toddleapp.com/tiny/BBB222)', checked: false };
  const summary = env.api.runSync();
  assert.match(summary, /Added 3, matched 1 you already had/);
  const tasks = openTodoist(env);
  assert.equal(tasks.length, 4);
  const lab = tasks.find((t) => t.content === 'Submit Unit 3 Lab Report');
  assert.ok(lab, 'verb title');
  assert.equal(lab.due_datetime, '2099-10-20T23:59:00');
  assert.equal(lab.priority, 2); // normal class -> P3 in the app
  assert.deepEqual([...lab.labels], ['accelerated-chemistry']);
  assert.equal(env.todoist.sections.find((s) => s.id === lab.section_id).name, 'Accelerated Chemistry');
  assert.match(lab.description, /share\.toddleapp\.com\/tiny\/AAA111/);
  assert.match(env.api.runSync(), /Nothing new/);
  assert.equal(openTodoist(env).length, 4);
});

test('Todoist: tests go to P1, high classes to P2', () => {
  const env = setup('todoist', { target: 'inbox' });
  env.api.checkFeed(URL_);
  const sh = env.sheets.Classes;
  for (let r = 2; r <= sh.getLastRow(); r++) if (sh.get(r, 1) === 'AT Computer Science 1') { sh.set(r, 2, 'CS'); sh.set(r, 3, 'High'); }
  env.api.runSync();
  const tasks = openTodoist(env);
  assert.equal(tasks.find((t) => t.content === 'Prueba 4').priority, 4);
  const cs = tasks.find((t) => t.content === 'Recursion practice set');
  assert.equal(cs.priority, 3);
  assert.deepEqual([...cs.labels], ['cs']);
});

test('a moved due date is copied over; finished or deleted tasks are left alone', () => {
  const env = setup('todoist', { target: 'inbox' });
  env.api.runSync();
  const find = (title) => openTodoist(env).find((t) => t.content === title);
  const english = find('Reading reflection');
  const cs = find('Recursion practice set');
  const spanish = find('Prueba 4');
  cs.checked = true;                    // student ticked it off
  delete env.todoist.tasks[spanish.id]; // student deleted it
  env.feed = FEED.replace(/20991025T/g, '20991027T').replace(/20991101T/g, '20991103T').replace(/20991022/g, '20991024');
  const summary = env.api.runSync();
  assert.match(summary, /Updated 1, 2 already done/);
  assert.equal(env.todoist.tasks[english.id].due_datetime, '2099-10-27T22:00:00');
  assert.equal(env.todoist.tasks[cs.id].checked, true);
  assert.equal(env.todoist.tasks[cs.id].due_datetime, '2099-11-01T23:00:00');
  assert.equal(Object.values(env.todoist.tasks).filter((t) => t.content === 'Prueba 4').length, 0);
  assert.match(env.api.runSync(), /Nothing new/);
});

test('skipped classes are left out', () => {
  const env = setup('todoist', { target: 'inbox' });
  env.api.checkFeed(URL_);
  const sh = env.sheets.Classes;
  for (let r = 2; r <= sh.getLastRow(); r++) if (/Spanish/.test(sh.get(r, 1))) sh.set(r, 4, true);
  env.api.runSync();
  assert.ok(!openTodoist(env).some((t) => t.content === 'Prueba 4'));
});

test('a new School project is made when none is picked', () => {
  const env = setup('todoist');
  env.api.runSync();
  const school = env.todoist.projects.find((p) => p.name === 'School');
  assert.ok(school);
  assert.ok(openTodoist(env).every((t) => t.project_id === school.id));
});

test('one project per class', () => {
  const env = setup('todoist', { layout: 'projects' });
  env.api.runSync();
  const school = env.todoist.projects.find((p) => p.name === 'School');
  const kids = env.todoist.projects.filter((p) => p.parent_id === school.id).map((p) => p.name).sort();
  assert.deepEqual(kids, ['AP Spanish Language/Culture', 'AT Computer Science', 'Accelerated Chemistry', 'English 10/American History']);
});

test('undo removes only what it made and is still open', () => {
  const env = setup('todoist', { target: 'inbox' });
  env.todoist.tasks.old = { id: 'old', project_id: 'inbox', content: 'Mine', description: 'https://share.toddleapp.com/tiny/BBB222', checked: false };
  env.api.startSyncing();
  assert.equal(env.triggers.length, 1);
  const lab = openTodoist(env).find((t) => t.content === 'Unit 3 Lab Report');
  lab.checked = true;
  const n = env.api.removeEverything();
  assert.equal(n, 2);
  assert.equal(env.triggers.length, 0);
  assert.ok(env.todoist.tasks.old, 'kept the one the student had already');
  assert.ok(env.todoist.tasks[lab.id], 'kept the finished one');
});

test('Google Tasks: one School list, class in front, tests marked', () => {
  const env = setup('gtasks', { layout: 'one' });
  env.api.runSync();
  const school = env.gtasks.lists.find((l) => l.title === 'School');
  const titles = Object.values(env.gtasks.tasks).map((t) => t.title).sort();
  assert.deepEqual(titles, [
    'AT Computer Science: Recursion practice set',
    'Accelerated Chemistry: Unit 3 Lab Report',
    'English 10/American History: Reading reflection',
    '❗ AP Spanish Language/Culture: Prueba 4',
  ]);
  assert.ok(Object.values(env.gtasks.tasks).every((t) => t.list === school.id && /T00:00:00.000Z$/.test(t.due)));
  const done = Object.values(env.gtasks.tasks)[0];
  done.status = 'completed';
  env.feed = FEED.replace(/2099/g, '2098');
  env.api.runSync();
  assert.equal(done.due.slice(0, 4), '2099');
});

test('Google Tasks: a list per class', () => {
  const env = setup('gtasks', { layout: 'lists' });
  env.api.runSync();
  assert.equal(env.gtasks.lists.length, 5);
  assert.ok(Object.values(env.gtasks.tasks).some((t) => t.title === 'Unit 3 Lab Report'));
});

test('Notion: adds missing columns and uses the Status column for done', () => {
  const env = setup('notion', { target: 'https://www.notion.so/me/Homework-' + 'a'.repeat(32) + '?v=1' });
  env.api.runSync();
  const props = env.notion.db.properties;
  assert.equal(props.Due.type, 'date');
  assert.equal(props.Class.type, 'select');
  assert.equal(props.Toddle.type, 'url');
  assert.ok(!props.Done, 'uses the existing Status instead of adding Done');
  const pages = Object.values(env.notion.pages);
  assert.equal(pages.length, 4);
  const lab = pages.find((p) => p.properties.Name.title[0].text.content === 'Unit 3 Lab Report');
  assert.equal(lab.properties.Due.date.start, '2099-10-20T23:59:00');
  lab.properties.Status = { status: { name: 'Done' } };
  env.feed = FEED.replace(/20991020T/g, '20991021T');
  assert.match(env.api.runSync(), /1 already done/);
});

test('the token never reaches the setup screen', () => {
  const env = setup('todoist', { token: 'secret-token-1234' });
  const s = env.api.publicSettings();
  assert.equal(s.token, '•••• 1234');
  assert.equal(s.hasToken, true);
});
