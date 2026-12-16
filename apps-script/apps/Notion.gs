// Notion. The student makes an integration (notion.so/profile/integrations),
// pastes its secret, and shares one database with it. We add the columns we
// need if they're missing: Due, Class, Type, Toddle link, Done.

const NOTION = 'https://api.notion.com/v1';
const NOTION_HEADERS = { 'Notion-Version': '2022-06-28' };

function notion(method, path, token, body) {
  return callApi(method, NOTION + path, token, body, NOTION_HEADERS);
}

// Accepts a database link or a bare id.
function notionId(s) {
  const m = String(s || '').replace(/-/g, '').match(/[0-9a-f]{32}/i);
  return m ? m[0] : '';
}

const NotionApp = {
  label: 'Notion',
  needsToken: true,

  places(s) {
    const r = notion('post', '/search', s.token, { filter: { property: 'object', value: 'database' }, page_size: 50 });
    return (r.results || []).map((d) => ({
      id: d.id,
      name: (d.title || []).map((t) => t.plain_text).join('') || 'Untitled',
    }));
  },

  prepare(s) {
    const db = notionId(s.target);
    if (!db) throw new Error('Pick a Notion database in Set up first (and share it with your integration).');
    const info = notion('get', '/databases/' + db, s.token);
    if (info.notFound) throw new Error('Notion can\'t see that database. Open it in Notion, then ••• > Connections > add your integration.');
    const props = info.properties || {};
    const named = (type, preferred) => {
      const names = Object.keys(props).filter((k) => props[k].type === type);
      return names.find((k) => preferred.test(k)) || '';
    };
    const want = {
      title: Object.keys(props).find((k) => props[k].type === 'title'),
      due: named('date', /due|date|deadline/i) || 'Due',
      cls: named('select', /class|subject|course/i) || 'Class',
      type: named('select', /^type$|kind/i) || 'Type',
      link: named('url', /toddle|link|url/i) || 'Toddle',
      done: named('checkbox', /done|complete|finished/i),
      status: named('status', /status/i),
    };
    if (!want.done && !want.status) want.done = 'Done';
    const add = {};
    if (!props[want.due]) add[want.due] = { date: {} };
    if (!props[want.cls]) add[want.cls] = { select: {} };
    if (!props[want.type]) add[want.type] = { select: {} };
    if (!props[want.link]) add[want.link] = { url: {} };
    if (want.done && !props[want.done]) add[want.done] = { checkbox: {} };
    if (Object.keys(add).length) notion('patch', '/databases/' + db, s.token, { properties: add });
    return { token: s.token, db: db, p: want };
  },

  props(ctx, task) {
    const p = ctx.p;
    const out = {};
    out[p.title] = { title: [{ text: { content: task.title.slice(0, 1900) } }] };
    out[p.due] = { date: { start: task.due.time ? task.due.date + 'T' + task.due.time + ':00' : task.due.date } };
    out[p.cls] = { select: { name: task.className.replace(/,/g, ' ').slice(0, 100) } };
    out[p.type] = { select: { name: task.isTest ? 'Test' : 'Assignment' } };
    if (task.link) out[p.link] = { url: task.link };
    return out;
  },

  create(ctx, task) {
    const body = { parent: { database_id: ctx.db }, properties: this.props(ctx, task) };
    if (task.notes) {
      body.children = [{ object: 'block', type: 'paragraph',
        paragraph: { rich_text: [{ type: 'text', text: { content: task.notes.slice(0, 1900) } }] } }];
    }
    return notion('post', '/pages', ctx.token, body).id;
  },

  update(ctx, id, task) {
    const props = this.props(ctx, task);
    const keep = {};
    keep[ctx.p.title] = props[ctx.p.title];
    keep[ctx.p.due] = props[ctx.p.due];
    notion('patch', '/pages/' + id, ctx.token, { properties: keep });
  },

  state(ctx, id) {
    const page = notion('get', '/pages/' + id, ctx.token);
    if (page.notFound || page.archived || page.in_trash) return 'gone';
    const props = page.properties || {};
    if (ctx.p.done && props[ctx.p.done] && props[ctx.p.done].checkbox) return 'done';
    if (ctx.p.status && props[ctx.p.status]) {
      const st = props[ctx.p.status].status;
      if (st && /done|complete|finished|submitted/i.test(st.name)) return 'done';
    }
    return 'open';
  },

  remove(ctx, id) {
    notion('patch', '/pages/' + id, ctx.token, { archived: true });
  },
};
