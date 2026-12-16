// Todoist (API v1). Token: Todoist > Settings > Integrations > Developer.

const TODOIST = 'https://api.todoist.com/api/v1';

const TodoistApp = {
  label: 'Todoist',
  needsToken: true,

  // Every page of a list endpoint.
  all(token, path) {
    const out = [];
    let cursor = '';
    do {
      const sep = path.indexOf('?') < 0 ? '?' : '&';
      const page = callApi('get', TODOIST + path + (cursor ? sep + 'cursor=' + encodeURIComponent(cursor) : ''), token);
      (page.results || []).forEach((r) => out.push(r));
      cursor = page.next_cursor || '';
    } while (cursor);
    return out;
  },

  // Projects to offer on the setup screen.
  places(s) {
    return this.all(s.token, '/projects').filter((p) => !p.is_archived && !p.inbox_project && !p.parent_id)
      .map((p) => ({ id: p.id, name: p.name }))
      .concat(this.all(s.token, '/projects').filter((p) => p.inbox_project).map((p) => ({ id: p.id, name: 'Inbox' })));
  },

  prepare(s) {
    let project = s.target;
    if (!project) {
      const found = this.all(s.token, '/projects').find((p) => p.name === 'School' && !p.is_archived);
      project = found ? found.id : callApi('post', TODOIST + '/projects', s.token, { name: 'School' }).id;
      saveSettings({ target: project, targetName: 'School' });
    }
    return { token: s.token, project: project, layout: s.layout, sections: null, projects: null };
  },

  // Where a class's tasks go, made on first use.
  placeFor(ctx, className) {
    if (ctx.layout === 'projects') {
      if (!ctx.projects) {
        ctx.projects = {};
        this.all(ctx.token, '/projects').filter((p) => p.parent_id === ctx.project && !p.is_archived)
          .forEach((p) => { ctx.projects[p.name] = p.id; });
      }
      if (!ctx.projects[className]) {
        ctx.projects[className] = callApi('post', TODOIST + '/projects', ctx.token,
          { name: className, parent_id: ctx.project }).id;
      }
      return { project_id: ctx.projects[className] };
    }
    if (ctx.layout === 'sections') {
      if (!ctx.sections) {
        ctx.sections = {};
        this.all(ctx.token, '/sections?project_id=' + encodeURIComponent(ctx.project))
          .forEach((x) => { ctx.sections[x.name] = x.id; });
      }
      if (!ctx.sections[className]) {
        ctx.sections[className] = callApi('post', TODOIST + '/sections', ctx.token,
          { name: className, project_id: ctx.project }).id;
      }
      return { project_id: ctx.project, section_id: ctx.sections[className] };
    }
    return { project_id: ctx.project };
  },

  body(task) {
    const b = {
      content: task.title,
      description: task.link ? '[' + task.toddleTitle.replace(/[\[\]]/g, '') + '](' + task.link + ')' : '',
      priority: 5 - task.priority, // Todoist's API counts backwards: 4 is the red P1
      labels: [labelName(task.className)].concat(task.isTest ? ['test'] : []),
    };
    if (task.due.time) b.due_datetime = task.due.date + 'T' + task.due.time + ':00';
    else b.due_date = task.due.date;
    return b;
  },

  create(ctx, task) {
    const b = Object.assign(this.body(task), this.placeFor(ctx, task.className));
    return String(callApi('post', TODOIST + '/tasks', ctx.token, b).id);
  },

  update(ctx, id, task) {
    const b = this.body(task);
    delete b.description;
    delete b.labels;
    delete b.priority;
    callApi('post', TODOIST + '/tasks/' + id, ctx.token, b);
  },

  state(ctx, id) {
    const t = callApi('get', TODOIST + '/tasks/' + id, ctx.token);
    if (t.notFound || t.is_deleted) return 'gone';
    return t.checked || t.completed_at ? 'done' : 'open';
  },

  remove(ctx, id) {
    callApi('delete', TODOIST + '/tasks/' + id, ctx.token);
  },

  // Tasks someone already made by hand or with the old script, found by the
  // Toddle link in their description, so we don't add them twice.
  existing(ctx) {
    const byLink = {};
    this.all(ctx.token, '/tasks?project_id=' + encodeURIComponent(ctx.project)).forEach((t) => {
      (String(t.description || '').match(/https:\/\/share\.toddleapp\.com\/tiny\/[^\s)\]]+/g) || [])
        .forEach((l) => { byLink[l] = String(t.id); });
    });
    return byLink;
  },
};

// Todoist labels can't hold spaces nicely in filters; keep them readable.
function labelName(className) {
  return String(className).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'class';
}
