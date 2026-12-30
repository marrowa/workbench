import {bounds, createSeed, dateKey, dueTime, id, normalizeRefs, parseRefText, periods, priorities, reminderKey, repositoryKey, shiftDate, statuses, statusLabel, stepPeriod, taskOrder, upcoming, versionMatches, weekStart} from './model.js';
import {action, boardPage, completedPage, completedRows, e, formatDone, formatDue, formatPersonDays, icon, iconButton, mobileNav, releasePage, sidebar, statusSelect, topbar, visibleBoards} from './views.js';
import {refsFromDirectory, refsFromFiles} from './git.js';
import {mergeBackup, readBackup, writeBackup} from './backup.js';
import {createMemos} from './memos.js';
import {createLocalFile} from './local-file.js';
import './books-page.js';
import './json-page.js';

const STORE = 'dev-workbench-v1';
const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const toasts = document.querySelector('#toasts');
const fallback = document.querySelector('#directory-fallback');
const views = {boards: boardPage, releases: releasePage, completed: completedPage, books: () => '<workbench-books></workbench-books>'};
const ui = {view: 'boards', date: dateKey(), period: 'week', allDates: false, completedFilter: '', completedScope: null,
  completedWeek: weekStart(dateKey()), releaseSelection: new Map()};
let state = load();
let jsonWorkspace;
let onSubmit = null;
let onInput = null;
let worker = null;
let drag = null;
let suppressClick = 0;
const memos = createMemos({main, dialog, storage: () => localFile.message, getState: () => state, save, toast, navigate, openDialog, confirmDialog});
views.memos = memos.render;
function displayStorage(text) {
  memos.status();
  document.querySelectorAll('.storage-link, #file-status').forEach(node => { node.textContent = text; });
}
const localFile = createLocalFile({
  snapshot: () => JSON.stringify(state),
  hasCache: () => localStorage.getItem(STORE) !== null,
  loadData(data) {
    localStorage.setItem(STORE, JSON.stringify(data));
    state = data;
    render();
  },
  notify: toast, display: displayStorage,
});

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved) return saved;
  } catch { /* A fresh session can still run if storage is unavailable. */ }
  return createSeed();
}
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
    localFile.schedule();
    return true;
  } catch {
    localFile.schedule();
    toast('浏览器缓存写入失败，请检查存储空间或下载备份。');
    return false;
  }
}
function toast(message, taskId = '') {
  const item = document.createElement('div');
  item.className = 'toast';
  item.innerHTML = `${icon(taskId ? 'bell' : 'check')}<span>${e(message)}</span>${taskId ? action('查看', 'task-detail', '', {key: taskId}) : ''}${iconButton('关闭提示', 'close-toast', 'close', {cls: 'subtle compact'})}`;
  toasts.append(item);
  setTimeout(() => item.remove(), taskId ? 20_000 : 4_000);
}
const findBoard = key => state.boards.find(board => board.id === key);
const findTask = key => state.tasks.find(task => task.id === key);
const findRelease = key => state.releases.find(release => release.id === key);
function findBranch(key) {
  const release = state.releases.find(item => item.branches.some(branch => branch.id === key));
  return release && {release, branch: release.branches.find(branch => branch.id === key)};
}
function render() {
  const scroll = main.querySelector('.canvas-scroll');
  const left = scroll?.scrollLeft || 0;
  document.querySelector('#sidebar').innerHTML = sidebar(ui.view, state, ui);
  displayStorage(localFile.message);
  document.querySelector('#topbar').innerHTML = topbar(ui.view, state);
  if ((ui.view === 'books' && main.querySelector('workbench-books')) || (ui.view === 'json' && jsonWorkspace?.parentElement === main)) {
    main.querySelector('.mobile-nav').outerHTML = mobileNav(ui.view, state, ui);
    return;
  }
  if (ui.view === 'json') {
    main.innerHTML = mobileNav(ui.view, state, ui);
    jsonWorkspace ??= document.createElement('workbench-json');
    main.append(jsonWorkspace);
    return;
  }
  main.innerHTML = mobileNav(ui.view, state, ui) + views[ui.view](state, ui);
  if (ui.view === 'memos') memos.refresh();
  sizeCanvas();
  const canvasScroll = main.querySelector('.canvas-scroll');
  if (canvasScroll) canvasScroll.scrollLeft = left;
}
function navigate(view, scope = null) {
  memos.flushPending();
  if (scope || ui.view !== 'completed') ui.completedWeek = weekStart(scope && !ui.allDates ? ui.date : dateKey());
  ui.view = view;
  ui.completedScope = scope;
  ui.completedFilter = '';
  render();
  main.focus({preventScroll: true});
  window.scrollTo(0, 0);
}
function commit(message = '') {
  save();
  dialog.close();
  render();
  if (message) toast(message);
  void checkReminders();
}
function sizeCanvas() {
  const canvas = main.querySelector('.canvas');
  if (!canvas) return;
  const cards = [...canvas.querySelectorAll('.board-card')];
  canvas.style.setProperty('--card-width', `${Math.min(308, Math.max(245, canvas.parentElement.clientWidth - 26))}px`);
  canvas.style.width = `${Math.max(canvas.parentElement.clientWidth, ...cards.map(card => card.offsetLeft + card.offsetWidth + 14))}px`;
  canvas.style.height = `${Math.max(435, ...cards.map(card => card.offsetTop + card.offsetHeight + 14))}px`;
}

const field = (label, content) => `<label class="field"><span>${label}</span>${content}</label>`;
const input = (name, value = '', attrs = '') => `<input name="${name}" value="${e(value)}" ${attrs}>`;
const textarea = (name, value = '', attrs = '') => `<textarea name="${name}" ${attrs}>${e(value)}</textarea>`;
const select = (name, options, selected) => `<select name="${name}">${Object.entries(options).map(([value, label]) => `<option value="${e(value)}" ${selected === value ? 'selected' : ''}>${e(label)}</option>`).join('')}</select>`;
const submit = label => `<button type="submit" class="button primary">${label}</button>`;
function openDialog(title, contents, handlers = {}) {
  onSubmit = handlers.submit || null;
  onInput = handlers.input || null;
  dialog.innerHTML = `<header class="dialog-head"><h2 id="dialog-title">${e(title)}</h2>${iconButton('关闭', 'close-dialog', 'close', {cls: 'subtle'})}</header><div class="dialog-body">${contents}</div>`;
  if (!dialog.open) dialog.showModal();
  const focus = dialog.querySelector('[data-focus], input:not([type=checkbox], [readonly]), textarea, select, .dialog-body button');
  focus?.focus();
}
function formDialog(title, fields, handler, {label = '保存', extra = ''} = {}) {
  openDialog(title, `<form class="dialog-form">${fields}<p class="form-error" hidden role="alert"></p><div class="dialog-actions">${extra}${action('取消', 'close-dialog', '')}${submit(label)}</div></form>`, typeof handler === 'function' ? {submit: handler} : handler);
}
function formError(message) {
  const error = dialog.querySelector('.form-error');
  error.textContent = message;
  error.hidden = false;
}
function confirmDialog(title, message, callback, label = '删除') {
  openDialog(title, `<p>${e(message)}</p><form class="dialog-actions">${action('取消', 'close-dialog', '')}<button type="submit" class="button danger">${label}</button></form>`, {submit: callback});
}
function openMenu(title, buttons) {
  openDialog(title, `<div class="menu-list">${buttons.join('')}</div>`);
}
function details(items) {
  return `<dl class="detail">${items.map(([label, value]) => `<dt>${label}</dt><dd>${e(value || '—')}</dd>`).join('')}</dl>`;
}

function defaultBoardName(period, date) {
  const names = new Set(visibleBoards(state, {period, date}).map(board => board.name.trim()));
  let n = 1;
  while (names.has('面板' + n)) n++;
  return '面板' + n;
}

function transferTask(task) {
  if (!task || task.doneAt) return;
  const source = findBoard(task.boardId);
  const targets = (period, date) => visibleBoards(state, {period, date}).filter(board => board.id !== source.id);
  function update(event) {
    const controls = dialog.querySelector('form').elements;
    const {period, date, target, name} = controls;
    if (!date.value) return;
    if (event?.target === name) return;
    if (event?.target !== target) {
      const options = targets(period.value, date.value);
      target.replaceChildren(new Option('新建面板', ''), ...options.map(board => new Option(board.name + ' · ' + board.date, board.id)));
      const [start, end] = bounds(date.value, period.value);
      dialog.querySelector('#transfer-range').textContent = start === end ? start : start + ' 至 ' + end;
      name.placeholder = defaultBoardName(period.value, date.value);
    }
    name.closest('label').hidden = !!target.value;
    name.disabled = !!target.value;
    dialog.querySelector('[type=submit]').textContent = target.value ? '确认移动' : '新建并移动';
  }
  formDialog('移动任务',
    `<div class="help" style="overflow-wrap:anywhere">${e(source.name)} · ${e(task.title)}</div>
    <div class="field-grid">${field('时间维度', select('period', periods, source.period))}${field('目标日期', input('date', source.date, 'type="date" required min="1000-01-01" max="9999-12-31"'))}</div>
    <div style="display:flex;align-items:center;justify-content:space-between">
      ${iconButton('上一周期', 'transfer-prev', 'left', {cls:'subtle compact'})}
      <strong id="transfer-range" aria-live="polite"></strong>
      ${iconButton('下一周期', 'transfer-next', 'right', {cls:'subtle compact'})}
    </div>` +
    field('目标面板', select('target', {}, '')) +
    field('新面板名称（选填）', input('name', '', 'maxlength="80"')) +
    '<div class="help">移动后将打开目标面板所在的周期，任务的截止时间和花费人天保持不变。</div>',
    {input: update, submit(values) {
      const period = values.get('period');
      const date = values.get('date');
      const key = values.get('target');
      if (findTask(task.id) !== task || task.boardId !== source.id || task.doneAt) return formError('任务已变更，请重新打开。');
      let board = targets(period, date).find(item => item.id === key);
      if (key && !board) return formError('目标面板已变更，请重新选择。');
      if (!board) {
        const name = values.get('name')?.trim() || defaultBoardName(period, date);
        board = {id:id(), name, period, date, color:source.color, sort:'auto', order:[], sample:false};
        state.boards.push(board);
      }
      source.order = source.order.filter(key => key !== task.id);
      if (board.sort === 'manual') board.order = [...taskOrder(board, state.tasks).map(item => item.id), task.id];
      task.boardId = board.id;
      task.sample = false;
      Object.assign(ui, {period, date, allDates:false});
      commit('已移动至「' + board.name + '」');
      main.querySelector(`[data-task="${task.id}"]`)?.scrollIntoView({block:'nearest', inline:'nearest'});
    }});
  const form = dialog.querySelector('form');
  form.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.action;
    if (!['transfer-prev','transfer-next'].includes(action)) return;
    const {date,period} = form.elements;
    date.value = stepPeriod(date.value || source.date, period.value, action === 'transfer-prev' ? -1 : 1);
    update();
  });
  update();
}

function editBoard(board) {
  const adding = !board;
  formDialog(adding ? '新建面板' : '编辑面板',
    field('面板名称', input('name', board?.name, adding ? 'maxlength="80" placeholder="' + defaultBoardName(ui.period, ui.date) + '"' : 'required maxlength="80"')) +
    `<div class="field-grid">${field('时间维度', select('period', periods, board?.period || ui.period))}${field('面板日期', input('date', board?.date || ui.date, 'type="date" required'))}</div>` +
    field('面板颜色', select('color', {indigo: '靛蓝', teal: '青绿', amber: '琥珀'}, board?.color || 'indigo')),
    values => {
      const name = values.get('name').trim() || (adding ? defaultBoardName(values.get('period'), values.get('date')) : '');
      if (!name) return formError('请输入面板名称。');
      const record = {name, period: values.get('period'), date: values.get('date'), color: values.get('color'), sample: false};
      if (adding) state.boards.push({id: id(), sort: 'auto', order: [], ...record});
      else Object.assign(board, record);
      ui.period = record.period;
      ui.date = record.date;
      commit(adding ? '已创建面板' : '已更新面板');
    });
  if (adding) {
    const form = dialog.querySelector('form');
    form.addEventListener('input', () => {
      const {name, period, date} = form.elements;
      if (date.value) name.placeholder = defaultBoardName(period.value, date.value);
    });
  }
}
function removeBoard(board) {
  const count = state.tasks.filter(task => task.boardId === board.id).length;
  confirmDialog('删除面板', `将删除「${board.name}」和其中的 ${count} 项任务（含已完成任务）。`, () => {
    state.boards = state.boards.filter(item => item !== board);
    state.tasks = state.tasks.filter(task => task.boardId !== board.id);
    delete state.positions[board.id];
    commit('已删除面板');
  });
}
function setTaskSort(board) {
  if (board.sort === 'manual') {
    board.sort = 'auto';
    commit('已按优先级和截止时间排序');
  } else {
    board.order = taskOrder(board, state.tasks).map(task => task.id);
    board.sort = 'manual';
    commit('已启用手动排序，可拖动任务右侧手柄');
  }
}
function editTask(board, task) {
  formDialog(task ? '编辑任务' : '新建任务',
    field('任务名称', input('title', task?.title, 'required maxlength="140" placeholder="输入任务名称"')) +
    `<div class="field-grid">${field('截止时间', input('due', task?.due, 'type="datetime-local"'))}${field('紧急程度', select('priority', Object.fromEntries(Object.entries(priorities).map(([key, value]) => [key, value.label])), task?.priority || 'normal'))}</div>` +
    field('花费人天', `<span class="effort-input">${input('personDays', task?.personDays, 'type="number" min="0" step="any" inputmode="decimal" placeholder="选填，例如 0.5"')}<span aria-hidden="true">人天</span></span>`) +
    field('备注', textarea('notes', task?.notes, 'maxlength="5000" placeholder="记录需求、检查项或相关链接"')),
    values => {
      const title = values.get('title').trim();
      if (!title) return formError('请输入任务名称。');
      const rawDays = values.get('personDays');
      const personDays = rawDays === '' ? null : Number(rawDays);
      if (personDays !== null && (!Number.isFinite(personDays) || personDays < 0)) return formError('请填写非负的人天数。');
      const record = {title, personDays, due: values.get('due'), priority: values.get('priority'), notes: values.get('notes').trim(), sample: false};
      if (task) {
        if (task.due !== record.due) delete state.notified[reminderKey(task)];
        Object.assign(task, record);
      } else state.tasks.push({id: id(), boardId: board.id, doneAt: null, ...record});
      commit(task ? '已更新任务' : '已添加任务');
    });
}
function taskDetail(task) {
  const board = findBoard(task.boardId);
  openDialog(task.title, `${details([
    ['面板', board?.name], ['状态', task.doneAt ? '已完成' : '待处理'], ['紧急程度', priorities[task.priority].label],
    ['花费人天', formatPersonDays(task.personDays)], ['截止时间', formatDue(task.due, true)], ...task.doneAt ? [['完成时间', formatDone(task.doneAt)]] : [], ['备注', task.notes],
  ])}<div class="dialog-actions">${action('删除任务', 'delete-task', 'trash', {key: task.id, cls: 'left plain-danger'})}${action('编辑', 'edit-task', 'edit', {key: task.id})}${action(task.doneAt ? '恢复待办' : '标记完成', task.doneAt ? 'restore-task' : 'complete', task.doneAt ? 'refresh' : 'check', {key: task.id, cls: 'primary'})}</div>`);
}
function removeTask(task) {
  confirmDialog('删除任务', `将删除「${task.title}」。`, () => {
    state.tasks = state.tasks.filter(item => item !== task);
    const board = findBoard(task.boardId);
    if (board) board.order = board.order.filter(taskId => taskId !== task.id);
    delete state.notified[reminderKey(task)];
    commit('已删除任务');
  });
}
function complete(task, done) {
  task.doneAt = done ? new Date().toISOString() : null;
  task.sample = false;
  if (!done) delete state.notified[reminderKey(task)];
  commit(done ? '已移至已完成的任务' : '已恢复到待办');
}
function moveTask(task, index) {
  const board = findBoard(task.boardId);
  const order = taskOrder(board, state.tasks).map(item => item.id).filter(key => key !== task.id);
  order.splice(Math.max(0, index), 0, task.id);
  board.order = order;
  commit();
}
function taskOrderMenu(task) {
  const tasks = taskOrder(findBoard(task.boardId), state.tasks);
  const index = tasks.findIndex(item => item === task);
  openMenu('调整任务顺序', [
    action('上移一位', 'move-task-up', 'up', {key: task.id, attrs: !index ? 'disabled' : ''}),
    action('下移一位', 'move-task-down', 'down', {key: task.id, attrs: index === tasks.length - 1 ? 'disabled' : ''}),
    action('编辑任务', 'edit-task', 'edit', {key: task.id}),
  ]);
}
function boardPosition(board) {
  const card = main.querySelector(`[data-board="${board.id}"]`);
  formDialog('设置面板位置', `<div class="field-grid">${field('水平位置（像素）', input('x', card.offsetLeft, 'type="number" min="0" max="10000" step="1" required'))}${field('垂直位置（像素）', input('y', card.offsetTop, 'type="number" min="0" max="10000" step="1" required'))}</div>`,
    values => {
      state.positions[board.id] = {x: Number(values.get('x')), y: Number(values.get('y'))};
      commit('已移动面板');
    }, {extra: action('恢复默认位置', 'reset-position', 'refresh', {key: board.id, cls: 'left'})});
}

function sameRelease(project, version, except) {
  return state.releases.find(item => item !== except && repositoryKey(item.project) === repositoryKey(project) && item.version.toLowerCase() === version.toLowerCase());
}
function editRelease(release, repository = '') {
  const repositories = new Map(state.releases.map(item => [repositoryKey(item.project), item.project.trim()]));
  const names = [...repositories.values()].sort((a, b) => a.localeCompare(b, 'zh-CN', {numeric: true}));
  formDialog(release ? '编辑仓库版本' : '新建仓库版本',
    `<div class="field-grid">${field('仓库名称', input('project', release?.project ?? repository, repository ? 'readonly' : 'required list="repository-names" maxlength="100" placeholder="例如：demo-gateway"'))}${field('版本号', input('version', release?.version, 'data-focus required maxlength="250" placeholder="例如：v2.12.0"'))}</div>` +
    `<datalist id="repository-names">${names.map(name => `<option value="${e(name)}"></option>`).join('')}</datalist>` +
    field('版本备注', textarea('notes', release?.notes, 'maxlength="5000" placeholder="记录发布范围或注意事项"')),
    values => {
      const project = values.get('project').trim();
      const version = values.get('version').trim();
      if (!project || !version) return formError('请输入仓库名称和版本号。');
      if (sameRelease(project, version, release)) return formError('该仓库已有这个版本。');
      const record = {project, version, notes: values.get('notes').trim(), sample: false};
      const target = release ?? {id: id(), branches: []};
      Object.assign(target, record);
      if (!release) state.releases.push(target);
      ui.releaseSelection.set(repositoryKey(project), target.id);
      commit(release ? '已更新版本' : '已创建版本');
    });
}
function editBranch(release, branch, addingStatus = false) {
  formDialog(branch ? '编辑分支' : '添加分支',
    field('分支名', input('name', branch?.name, 'required maxlength="250" placeholder="例如：feature/device-reporting"')) +
    field('备注', textarea('summary', branch?.summary, 'maxlength="5000" placeholder="输入分支备注（选填）"')) +
    field('状态', statusSelect(state, addingStatus ? 'add' : branch?.status || 'pendingTest')) +
    field('新状态名称', input('customStatus', '', 'maxlength="24" placeholder="输入状态名称"')),
    values => {
      const name = values.get('name').trim();
      if (!name) return formError('请输入分支名。');
      if (release.branches.some(item => item !== branch && item.name === name)) return formError('这个版本里已有同名分支。');
      let status = values.get('status');
      if (status === 'add') {
        const label = values.get('customStatus').trim();
        if (!label) return formError('请输入状态名称。');
        if (Object.values(statuses).includes(label) || state.customStatuses?.includes(label)) return formError('已有这个状态，请从列表选择。');
        (state.customStatuses ??= []).push(label);
        status = 'custom:' + label;
      }
      const record = {name, summary: values.get('summary').trim(), status, sample: false};
      if (branch) Object.assign(branch, record);
      else release.branches.push({id: id(), ...record});
      commit(branch ? '已更新分支' : '已添加分支');
    });
  const {status, customStatus} = dialog.querySelector('form').elements;
  function updateStatus() {
    const adding = status.value === 'add';
    customStatus.closest('label').hidden = !adding;
    customStatus.disabled = !adding;
    if (adding) customStatus.focus();
  }
  status.addEventListener('change', updateStatus);
  updateStatus();
}
function branchDetail(release, branch) {
  openDialog('分支详情', `${details([['项目版本', `${release.project} ${release.version}`], ['分支名', branch.name], ['备注', branch.summary], ['状态', statusLabel(branch.status)]])}
    <div class="dialog-actions">${action('删除分支', 'delete-branch', 'trash', {key: branch.id, cls: 'left plain-danger'})}${action('编辑分支', 'edit-branch', 'edit', {key: branch.id, cls: 'primary'})}</div>`);
}
function removeRelease(release) {
  confirmDialog('删除版本', `将删除「${release.project} ${release.version}」和其中的 ${release.branches.length} 条分支记录。`, () => {
    state.releases = state.releases.filter(item => item !== release);
    commit('已删除版本');
  });
}
function removeBranch(release, branch) {
  confirmDialog('删除分支记录', `将从此版本删除「${branch.name}」的跟踪记录。`, () => {
    release.branches = release.branches.filter(item => item !== branch);
    commit('已删除分支记录');
  });
}

const REF_COMMAND = "git for-each-ref --format='%(refname)' refs/heads refs/tags";
function importDialog(message = '') {
  formDialog('导入本地 Git', `<p>选择仓库根目录或 <code>.git</code> 目录，读取本地分支和版本 Tag。若目录选择受限，可在本地仓库执行下方命令并粘贴结果。</p>
    <div>${action('选择仓库目录', 'pick-git', 'folder')}</div><code class="code-block">${e(REF_COMMAND)}</code>
    ${field('Git 命令输出', textarea('refs', '', 'placeholder="refs/heads/feature/device-reporting"'))}${message ? `<p class="form-error" role="alert">${e(message)}</p>` : ''}`,
    values => importReview(normalizeRefs(parseRefText(values.get('refs')))), {label: '读取引用'});
}
async function pickDirectory() {
  if (typeof window.showDirectoryPicker === 'function' && window.self === window.top) {
    try {
      const directory = await window.showDirectoryPicker({id: 'workbench-git', mode: 'read'});
      importReview(await refsFromDirectory(directory));
    } catch (error) {
      if (error.name === 'AbortError') return;
      importDialog(error.name === 'SecurityError' || error.name === 'NotAllowedError' ? '浏览器限制了目录读取。请粘贴 Git 命令输出。' : error.message);
    }
  } else {
    fallback.value = '';
    fallback.click();
  }
}
function importReview(refs) {
  if (!refs.tags.length && !refs.branches.length) {
    formError('未发现本地分支或 Tag，请核对目录或命令输出。');
    return;
  }
  const version = refs.tags.find(tag => /^v?\d+[.]\d+/i.test(tag)) || refs.tags[0] || '';
  const tags = refs.tags.map(tag => `<option value="${e(tag)}"></option>`).join('');
  const branchList = refs.branches.map(name => `<label><input type="checkbox" name="branch" value="${e(name)}" ${versionMatches(name, version) ? 'checked' : ''}><span class="mono">${e(name)}</span></label>`).join('');
  formDialog('确认导入版本', `<p>已读取 ${refs.branches.length} 个本地分支、${refs.tags.length} 个 Tag。一个版本可包含多个分支，请勾选要归入该版本的分支。</p>
    <div class="field-grid">${field('项目名称', input('project', refs.project, 'required maxlength="100" placeholder="例如：demo-gateway"'))}${field('版本 Tag 或计划版本', input('version', version, 'required list="import-tags" placeholder="例如：v2.12.0"'))}</div>
    <datalist id="import-tags">${tags}</datalist>${refs.tags.length ? `<label class="field"><span>已读取的 Tag</span>${select('tag', {'': '选择 Tag', ...Object.fromEntries(refs.tags.map(tag => [tag, tag]))}, version)}</label>` : ''}
    ${refs.branches.length ? `<div class="toolbar-group">${action('全选分支', 'check-import', '', {key: 'all'})}${action('清空选择', 'check-import', '', {key: 'none'})}</div>` : ''}
    <div class="import-list" aria-label="选择分支">${branchList || '<p class="help">此仓库只有 Tag，可以直接创建版本卡片。</p>'}</div>`, {
    input(event) {
      if (event.target.name === 'tag' && event.target.value) {
        dialog.querySelector('[name=version]').value = event.target.value;
        selectMatchingBranches(event.target.value);
      }
    },
    submit(values) {
      const project = values.get('project').trim();
      const selected = values.get('version').trim();
      if (!project || !selected) return formError('请输入项目名称和版本。');
      let release = sameRelease(project, selected);
      if (!release) {
        release = {id: id(), project, version: selected, notes: '', branches: []};
        state.releases.push(release);
      }
      const existing = new Set(release.branches.map(branch => branch.name));
      const added = values.getAll('branch').filter(name => !existing.has(name));
      added.forEach(name => release.branches.push({id: id(), name, summary: '', status: 'pendingTest'}));
      if (added.length) release.sample = false;
      ui.view = 'releases';
      ui.releaseSelection.set(repositoryKey(release.project), release.id);
      commit(`已保存 ${release.version}，新增 ${added.length} 条分支记录`);
    },
  }, {label: '保存到版本卡片', extra: action('返回导入', 'import', '', {cls: 'left'})});
}
function selectMatchingBranches(version) {
  dialog.querySelectorAll('input[name=branch]').forEach(input => { input.checked = versionMatches(input.value, version); });
}

function searchDialog() {
  openDialog('搜索记录', `<input id="global-search" type="search" aria-label="搜索记录" placeholder="输入任务、分支、备忘正文或标签"><div class="search-results"></div>`, {input: event => searchResults(event.target.value)});
  searchResults('');
}
function searchResults(query) {
  const value = query.trim().toLowerCase();
  const match = (...fields) => fields.some(field => field?.toLowerCase().includes(value));
  const result = (title, subtitle, name, key) => `<button type="button" class="result-item" data-action="${name}" data-id="${key}"><strong>${e(title)}</strong><small>${e(subtitle)}</small></button>`;
  const tasks = state.tasks.filter(task => match(task.title, task.notes, findBoard(task.boardId)?.name)).map(task => result(task.title, `${task.doneAt ? '已完成' : '待办'} · ${findBoard(task.boardId)?.name || '任务'}`, 'task-detail', task.id));
  const branches = state.releases.flatMap(release => release.branches.filter(branch => match(branch.name, branch.summary, release.project, release.version)).map(branch => result(branch.name, `${release.project} · ${release.version}`, 'branch-detail', branch.id)));
  dialog.querySelector('.search-results').innerHTML = [...memos.search(value, result), ...tasks, ...branches].join('') || '<p class="help">没有匹配的记录。</p>';
}

function remindersDialog(scoped = false) {
  const boards = scoped ? new Set(visibleBoards(state, ui).map(board => board.id)) : null;
  const tasks = state.tasks.filter(task => upcoming(task) && (!boards || boards.has(task.boardId))).sort((a, b) => dueTime(a) - dueTime(b));
  const permission = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  const descriptions = {
    granted: '系统通知已开启。保持工作台页面打开，剩余 24 小时以内的任务会触发提醒。',
    default: '开启系统通知后，在工作台页面打开期间，任务剩余 24 小时以内时可收到系统弹窗。',
    denied: '浏览器已关闭本站通知权限。可通过地址栏的站点设置开启，或在这里查看即将到期的任务。',
    unsupported: '当前浏览器无法显示系统通知。工作台打开时，仍会显示站内截止提醒。',
  };
  openDialog(scoped ? '当前时段即将到期' : '截止提醒', `<p>${descriptions[permission]}</p><div class="reminder-list">${tasks.map(task => `<button type="button" class="result-item" data-action="task-detail" data-id="${task.id}"><strong>${e(task.title)}</strong><small>${e(formatDue(task.due, true))}</small></button>`).join('') || '<p class="help">未来 24 小时内没有待办任务到期。</p>'}</div>
    <div class="dialog-actions">${state.showDemo ? action('清除示例数据', 'clear-demo', '', {cls: 'left'}) : ''}${permission === 'default' ? action('开启系统通知', 'enable-notifications', 'bell', {cls: 'primary', key: scoped ? 'scoped' : ''}) : ''}</div>`);
}
async function enableNotifications(scoped) {
  try {
    const permission = await Notification.requestPermission();
    const stillUpcoming = state.tasks.filter(task => !task.sample && upcoming(task));
    if (permission === 'granted') {
      stillUpcoming.forEach(task => delete state.notified[reminderKey(task)]);
      save();
      toast('已开启系统通知');
      await checkReminders();
    } else if (permission === 'default') toast('可在浏览器站点设置内开启系统通知');
  } catch {
    toast('当前页面无法开启系统通知，请在独立浏览器标签页打开站点。');
  }
  if (dialog.open) remindersDialog(scoped);
}
async function systemNotify(task) {
  if (globalThis.Notification?.permission !== 'granted') return false;
  const title = '任务将在 24 小时内到期';
  const url = new URL(location.href);
  url.hash = `task=${task.id}`;
  const options = {body: `${task.title} · ${formatDue(task.due)}`, tag: reminderKey(task), icon: './icon.svg', data: {taskId: task.id, url: url.href}};
  try {
    const registration = await worker;
    if (registration?.active) await registration.showNotification(title, options);
    else {
      const notification = new Notification(title, options);
      notification.onclick = () => { window.focus(); openTaskFromNotification(task.id); };
    }
    return true;
  } catch { return false; }
}
let checking = false;
async function checkReminders() {
  if (checking) return;
  checking = true;
  try {
    const upcomingTasks = state.tasks.filter(task => !task.sample && upcoming(task) && !state.notified[reminderKey(task)]);
    if (!upcomingTasks.length) return;
    for (const task of upcomingTasks) state.notified[reminderKey(task)] = true;
    save();
    for (const task of upcomingTasks) {
      const sent = await systemNotify(task);
      if (sent || !document.hidden) toast(`24 小时内到期：${task.title}`, task.id);
      else {
        delete state.notified[reminderKey(task)];
        save();
      }
    }
  } finally {
    checking = false;
  }
}
function openTaskFromNotification(taskId) {
  const task = findTask(taskId);
  if (task) taskDetail(task);
}
function clearDemo() {
  confirmDialog('清除示例数据', '将删除未修改的预置示例，保留你创建或编辑的记录。', () => {
    state.tasks = state.tasks.filter(task => !task.sample);
    const usedBoards = new Set(state.tasks.map(task => task.boardId));
    state.boards = state.boards.filter(board => !board.sample || usedBoards.has(board.id));
    state.releases = state.releases.map(release => ({...release, branches: release.branches.filter(branch => !branch.sample)})).filter(release => !release.sample || release.branches.length);
    state.showDemo = false;
    commit('已清除示例数据');
  }, '清除示例');
}

function backupDialog() {
  memos.flushPending();
  const fileControls = window.showDirectoryPicker
    ? action('连接本地文件夹', 'file-pick', 'folder') + (localFile.path ? action('重新读取', 'file-read', 'refresh') + action('断开', 'file-stop') : '')
    : '<p class="help">请用桌面 Chrome 或 Edge 打开本站以连接本地文件夹。</p>';
  formDialog('备份与导入', `<div class="file-settings"><strong>本地文件同步</strong><p id="file-status" role="status">${e(localFile.message)}</p>
    <p class="help">${e(localFile.path || '选择文件夹后自动读写 workbench.json')}。包含待办、项目版本、备忘录和回收站。电子书单独保存在浏览器。</p>
    <div class="toolbar-group">${fileControls}</div></div><p>下载当前记录，或从 JSON 备份合并导入。</p>
    <div>${action('下载备份', 'download-backup', 'folder')}</div>
    ${field('导入备份文件', '<input type="file" name="backup" accept=".json,application/json">')}`, async values => {
    const file = values.get('backup');
    if (!file?.size) return formError('请选择工作台导出的 JSON 备份。');
    if (file.size > 15_000_000) return formError('备份过大，单次最多导入 15 MB。');
    const form = dialog.querySelector('form');
    try {
      const imported = readBackup(await file.text());
      if (!dialog.open || form !== dialog.querySelector('form')) return;
      const next = localStorage.getItem(STORE) ? mergeBackup(state, imported) : imported;
      localStorage.setItem(STORE, JSON.stringify(next));
      state = next;
      localFile.schedule();
      dialog.close();
      render();
      toast(`导入完成，读取 ${imported.boards.length} 个面板、${imported.tasks.length} 项任务、${imported.releases.length} 个项目版本、${imported.memos.length} 条备忘。`);
      void checkReminders();
    } catch (error) {
      if (dialog.open && form === dialog.querySelector('form')) formError(error.name === 'QuotaExceededError' ? '浏览器空间不足，导入未保存。' : error.message);
    }
  }, {label: '导入备份'});
}

function downloadBackup() {
  const blob = new Blob([writeBackup(state)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `workbench-backup-${dateKey()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function manageFile(key) {
  const buttons = dialog.querySelectorAll('button');
  buttons.forEach(button => { button.disabled = true; });
  try {
    if (key === 'stop') await localFile.disconnect();
    else await localFile.connect(key === 'pick');
    if (dialog.open && dialog.querySelector('#file-status')) backupDialog();
  } catch { toast('文件设置保存失败'); }
  finally { buttons.forEach(button => { button.disabled = false; }); }
}
const actions = {
  ...memos.actions,
  'file-pick': () => manageFile('pick'),
  'file-read': () => manageFile('read'),
  'file-stop': () => manageFile('stop'),
  nav: key => navigate(key),
  period: key => { ui.period = key; render(); },
  'step-date': key => { ui.date = stepPeriod(ui.date, ui.period, Number(key)); render(); },
  'all-dates': () => { ui.allDates = !ui.allDates; render(); },
  'toggle-layout': () => {
    state.settings.layout = state.settings.layout === 'free' ? 'grid' : 'free';
    commit();
  },
  'jump-boards': () => document.querySelector('#task-boards').scrollIntoView({block: 'start', behavior: 'smooth'}),
  'scope-completed': () => navigate('completed', new Set(visibleBoards(state, ui).map(board => board.id))),
  'step-completed-week': key => {
    ui.completedWeek = shiftDate(ui.completedWeek, Number(key) * 7);
    render();
    main.querySelector(`[data-action="step-completed-week"][data-id="${key}"]`)?.focus({preventScroll: true});
  },
  'clear-scope': () => { ui.completedScope = null; render(); },
  'scope-reminders': () => remindersDialog(true),
  reminders: () => remindersDialog(),
  'enable-notifications': key => void enableNotifications(key === 'scoped'),
  search: searchDialog,
  backup: backupDialog,
  'download-backup': downloadBackup,
  'clear-demo': clearDemo,
  'new-board': () => editBoard(),
  'board-menu': key => {
    const board = findBoard(key);
    openMenu(board.name, [
      action('编辑或重命名面板', 'edit-board', 'edit', {key}),
      action(board.sort === 'manual' ? '按优先级和截止时间排序' : '手动排序任务', 'task-sort', 'grip', {key}),
      action('删除整个面板', 'delete-board', 'trash', {key, cls: 'plain-danger'}),
    ]);
  },
  'edit-board': key => editBoard(findBoard(key)),
  'delete-board': key => removeBoard(findBoard(key)),
  'board-position': key => boardPosition(findBoard(key)),
  'reset-position': key => { delete state.positions[key]; commit('已恢复面板默认位置'); },
  'task-sort': key => setTaskSort(findBoard(key)),
  'transfer-task': key => transferTask(findTask(key)),
  'new-task': key => editTask(findBoard(key)),
  'edit-task': key => {
    const task = findTask(key);
    if (task) editTask(findBoard(task.boardId), task);
  },
  'task-detail': key => {
    const task = findTask(key);
    if (task) taskDetail(task);
  },
  'delete-task': key => removeTask(findTask(key)),
  'task-order': key => taskOrderMenu(findTask(key)),
  'move-task-up': key => stepTask(key, -1),
  'move-task-down': key => stepTask(key, 1),
  complete: key => complete(findTask(key), true),
  'restore-task': key => complete(findTask(key), false),
  'new-release': () => editRelease(),
  'new-repository-version': key => editRelease(undefined, findRelease(key).project.trim()),
  'release-menu': key => {
    const release = findRelease(key);
    openMenu(`${release.project} ${release.version}`, [
      action('为此仓库新建版本', 'new-repository-version', 'plus', {key}),
      action('编辑当前版本', 'edit-release', 'edit', {key}),
      action('删除当前版本', 'delete-release', 'trash', {key, cls: 'plain-danger'}),
    ]);
  },
  'edit-release': key => editRelease(findRelease(key)),
  'delete-release': key => removeRelease(findRelease(key)),
  'new-branch': key => editBranch(findRelease(key)),
  'edit-branch': key => { const {release, branch} = findBranch(key); editBranch(release, branch); },
  'branch-detail': key => { const {release, branch} = findBranch(key); branchDetail(release, branch); },
  'delete-branch': key => { const {release, branch} = findBranch(key); removeBranch(release, branch); },
  import: () => importDialog(),
  'pick-git': () => void pickDirectory(),
  'check-import': key => dialog.querySelectorAll('input[name=branch]').forEach(input => { input.checked = key === 'all'; }),
  'close-dialog': () => dialog.close(),
  'close-toast': (_key, button) => button.closest('.toast').remove(),
};

function stepTask(key, change) {
  const task = findTask(key);
  const order = taskOrder(findBoard(task.boardId), state.tasks);
  const index = order.indexOf(task) + change;
  if (index >= 0 && index < order.length) moveTask(task, index);
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (Date.now() < suppressClick && button.matches('[data-board-drag], [data-task-drag]')) return;
  actions[button.dataset.action]?.(button.dataset.id, button);
});
dialog.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const error = form.querySelector('.form-error');
  if (error) error.hidden = true;
  onSubmit?.(new FormData(form));
});
dialog.addEventListener('input', event => onInput?.(event));
document.addEventListener('input', event => {
  if (event.target.id !== 'completed-filter') return;
  ui.completedFilter = event.target.value;
  document.querySelector('#completed-rows').innerHTML = completedRows(state, ui);
});
document.addEventListener('change', event => {
  const field = event.target;
  if (field.matches('select[data-branch-status]')) {
    const {release, branch} = findBranch(field.dataset.branchStatus);
    if (field.value === 'add') {
      field.value = branch.status;
      return editBranch(release, branch, true);
    }
    branch.status = field.value;
    branch.sample = false;
    commit('已更新分支状态');
    main.querySelector(`[data-branch-status="${CSS.escape(branch.id)}"]`)?.focus({preventScroll:true});
    return;
  }
  if (field.matches('select[data-repository]')) {
    const key = field.dataset.repository;
    ui.releaseSelection.set(key, field.value);
    render();
    main.querySelector(`select[data-repository="${CSS.escape(key)}"]`)?.focus({preventScroll: true});
  }
  if (field.id === 'completed-week' && field.value) {
    ui.completedWeek = field.value;
    render();
    main.querySelector('#completed-week')?.focus({preventScroll: true});
  }
  if (event.target.id === 'panel-order') {
    state.settings.panelOrder = event.target.value;
    commit();
  }
});
fallback.addEventListener('change', async () => {
  try { importReview(await refsFromFiles(fallback.files)); }
  catch (error) { importDialog(error.message); }
  fallback.value = '';
});
document.addEventListener('keydown', event => {
  if (!document.querySelector('dialog[open]') && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    searchDialog();
  }
});

document.addEventListener('pointerdown', event => {
  const handle = event.target.closest('[data-board-drag], [data-task-drag]');
  if (!handle || event.button !== 0 || drag) return;
  const boardMove = handle.hasAttribute('data-board-drag');
  const card = handle.closest(boardMove ? '.board-card' : '.task');
  drag = {handle, card, boardMove, key: handle.dataset.id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, originalX: card.offsetLeft, originalY: card.offsetTop, moving: false};
});
document.addEventListener('pointermove', event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.moving && Math.hypot(dx, dy) < 5) return;
  if (!drag.moving) {
    drag.moving = true;
    drag.card.classList.add('moving');
    drag.handle.setPointerCapture(event.pointerId);
  }
  if (drag.boardMove) {
    drag.x = Math.min(10_000, Math.max(0, Math.round(drag.originalX + dx)));
    drag.y = Math.min(10_000, Math.max(0, Math.round(drag.originalY + dy)));
    drag.card.style.setProperty('--x', `${drag.x}px`);
    drag.card.style.setProperty('--y', `${drag.y}px`);
  } else {
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.task');
    drag.target?.classList.remove('drop-target');
    drag.target = target !== drag.card && target?.parentElement === drag.card.parentElement ? target : null;
    drag.target?.classList.add('drop-target');
  }
});
document.addEventListener('pointerup', finishDrag);
document.addEventListener('pointercancel', finishDrag);
function finishDrag(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const finished = drag;
  drag = null;
  if (!finished.moving) return;
  suppressClick = Date.now() + 300;
  finished.card.classList.remove('moving');
  finished.target?.classList.remove('drop-target');
  if (event.type === 'pointercancel') { render(); return; }
  if (finished.boardMove) {
    state.positions[finished.key] = {x: finished.x, y: finished.y};
    commit();
  } else if (finished.target) {
    const task = findTask(finished.key);
    const order = taskOrder(findBoard(task.boardId), state.tasks).filter(item => item !== task);
    const dropIndex = order.findIndex(item => item.id === finished.target.dataset.task);
    const rect = finished.target.getBoundingClientRect();
    moveTask(task, dropIndex + (event.clientY >= rect.top + rect.height / 2 ? 1 : 0));
  }
}

window.addEventListener('resize', sizeCanvas);
window.addEventListener('storage', event => {
  if (event.key === STORE && event.newValue && !dialog.open && !drag) {
    state = JSON.parse(event.newValue);
    render();
  }
});
if ('serviceWorker' in navigator) {
  worker = navigator.serviceWorker.register('./sw.js').catch(() => null);
  navigator.serviceWorker.addEventListener('message', event => openTaskFromNotification(event.data?.taskId));
}
function openHashTask() {
  if (location.hash.startsWith('#task=')) openTaskFromNotification(location.hash.slice(6));
}
window.addEventListener('hashchange', openHashTask);
window.addEventListener('focus', () => void checkReminders());
document.addEventListener('visibilitychange', () => { if (!document.hidden) void checkReminders(); });
await localFile.start();
render();
window.addEventListener('beforeunload', event => {
  memos.flushPending();
  if (localFile.busy) { event.preventDefault(); event.returnValue = true; }
});
openHashTask();
void checkReminders();
setInterval(() => {
  if (!drag) void checkReminders();
}, 15_000);
