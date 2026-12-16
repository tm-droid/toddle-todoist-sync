// Menu, and the functions the Set up sidebar calls.

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Toddle Sync')
    .addItem('Set up…', 'showSetup')
    .addItem('Sync now', 'menuSyncNow')
    .addSeparator()
    .addItem('Stop syncing', 'menuStop')
    .addItem('Remove everything it added…', 'menuRemove')
    .addToUi();
}

function onInstall() {
  onOpen();
}

function showSetup() {
  const html = HtmlService.createTemplateFromFile('Setup').evaluate()
    .setTitle('Toddle Sync');
  SpreadsheetApp.getUi().showSidebar(html);
}

function menuSyncNow() {
  try {
    SpreadsheetApp.getActive().toast(runSync(), 'Toddle Sync');
  } catch (e) {
    SpreadsheetApp.getUi().alert(e.message);
  }
}

function menuStop() {
  stopSyncing();
  log('Stopped syncing');
  SpreadsheetApp.getActive().toast('Stopped. Nothing in your to-do app was changed.', 'Toddle Sync');
}

function menuRemove() {
  const ui = SpreadsheetApp.getUi();
  const ok = ui.alert('Remove everything it added?',
    'This deletes the tasks Toddle Sync made that you haven\'t finished yet, and stops syncing. ' +
    'Tasks you ticked off or made yourself stay.', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  const n = removeEverything();
  ui.alert('Removed ' + n + ' task' + (n === 1 ? '' : 's') + '.');
}

// ---- for the sidebar -------------------------------------------------------

function setupState() {
  const props = PropertiesService.getUserProperties();
  return {
    settings: publicSettings(),
    syncing: isSyncing(),
    lastSync: props.getProperty('lastSync') || '',
    lastSummary: props.getProperty('lastSummary') || '',
    classes: Object.keys(readClasses()).length,
  };
}

function checkFeed(url) {
  const tz = Session.getScriptTimeZone();
  const list = readAssignments(fetchToddleFeed(url), tz);
  saveSettings({ feedUrl: normaliseFeedUrl(url) });
  const names = [];
  list.forEach((a) => { if (names.indexOf(a.className) < 0) names.push(a.className); });
  addNewClasses(names.sort());
  const today = todayIn(tz);
  return {
    assignments: list.length,
    upcoming: list.filter((a) => a.due.date >= today).length,
    classes: names.length,
  };
}

function connectApp(app, token) {
  const patch = { app: app };
  if (token) patch.token = token.trim();
  const before = getSettings();
  if (before.app !== app) {
    patch.target = '';
    patch.targetName = '';
    patch.layout = app === 'gtasks' ? 'one' : 'sections';
  }
  const s = saveSettings(patch);
  const a = appFor(app);
  if (a.needsToken && !s.token) throw new Error('Paste your ' + a.label + ' token first.');
  return a.places(s);
}

function saveChoices(choices) {
  return saveSettings(choices);
}

function openClassesTab() {
  const sh = book().getSheetByName(CLASSES);
  if (sh) book().setActiveSheet(sh);
}
