// Google Tasks, through Apps Script's own Tasks service: nothing to paste.
// Google Tasks has no priorities or labels and keeps dates without times.

const GoogleTasksApp = {
  label: 'Google Tasks',
  needsToken: false,

  places() {
    return (Tasks.Tasklists.list({ maxResults: 100 }).items || []).map((l) => ({ id: l.id, name: l.title }));
  },

  listNamed(name) {
    const found = (Tasks.Tasklists.list({ maxResults: 100 }).items || []).find((l) => l.title === name);
    return found ? found.id : Tasks.Tasklists.insert({ title: name }).id;
  },

  prepare(s) {
    let list = s.target;
    if (!list && s.layout !== 'lists') {
      list = this.listNamed('School');
      saveSettings({ target: list, targetName: 'School' });
    }
    return { list: list, layout: s.layout, lists: {} };
  },

  listFor(ctx, className) {
    if (ctx.layout !== 'lists') return ctx.list;
    if (!ctx.lists[className]) ctx.lists[className] = this.listNamed(className);
    return ctx.lists[className];
  },

  body(ctx, task) {
    const prefix = ctx.layout === 'lists' ? '' : task.className + ': ';
    return {
      title: (task.isTest ? '❗ ' : '') + prefix + task.title,
      notes: [task.link, task.notes].filter(String).join('\n\n').slice(0, 8000),
      due: task.due.date + 'T00:00:00.000Z',
    };
  },

  create(ctx, task) {
    const list = this.listFor(ctx, task.className);
    return list + '/' + Tasks.Tasks.insert(this.body(ctx, task), list).id;
  },

  update(ctx, id, task) {
    const [list, taskId] = id.split('/');
    const b = this.body(ctx, task);
    Tasks.Tasks.patch({ title: b.title, due: b.due }, list, taskId);
  },

  state(ctx, id) {
    const [list, taskId] = id.split('/');
    try {
      const t = Tasks.Tasks.get(list, taskId);
      if (t.deleted) return 'gone';
      return t.status === 'completed' ? 'done' : 'open';
    } catch (e) {
      return 'gone';
    }
  },

  remove(ctx, id) {
    const [list, taskId] = id.split('/');
    Tasks.Tasks.remove(list, taskId);
  },
};
