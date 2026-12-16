// Settings live in the student's own user properties, not in the sheet,
// so a token never shows up in a cell or in a copy of the sheet.

const SETTING_DEFAULTS = {
  feedUrl: '',
  app: '',            // 'todoist' | 'gtasks' | 'notion'
  token: '',          // Todoist or Notion token
  target: '',         // Todoist project id / Google Tasks list id / Notion database id
  targetName: '',
  layout: 'sections', // Todoist: 'sections' | 'projects' | 'labels'; Google Tasks: 'one' | 'lists'
  titles: 'toddle',   // 'toddle' | 'verb'
  testsFirst: 'yes',
  every: '4',         // hours between syncs
};

function getSettings() {
  const stored = PropertiesService.getUserProperties().getProperties();
  const s = {};
  for (const k in SETTING_DEFAULTS) s[k] = stored[k] !== undefined ? stored[k] : SETTING_DEFAULTS[k];
  return s;
}

function saveSettings(patch) {
  const clean = {};
  for (const k in patch) if (k in SETTING_DEFAULTS) clean[k] = String(patch[k] == null ? '' : patch[k]);
  PropertiesService.getUserProperties().setProperties(clean);
  return getSettings();
}

// What the setup screen may see: everything but the token itself.
function publicSettings() {
  const s = getSettings();
  const t = s.token;
  s.token = t ? '•••• ' + t.slice(-4) : '';
  s.hasToken = !!t;
  return s;
}
