import {bounds, compareVersions, dateKey, dueTime, periods, periodLabel, priorities, repositoryKey, shiftDate, shortDay, statuses, legacyStatuses, statusLabel, taskOrder, upcoming, weekStart, workweekLabel} from './model.js';

const paths = {
  memo: 'M5 3h14v18H5zM3 7h4M3 12h4M3 17h4M10 8h6m-6 4h5',
  pin: 'm15 3 6 6-3 1-4 5-1 5-9-9 5-1 5-4zM8 16l-5 5',
  logo: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 4 2.5 2.5L22 15',
  board: 'M3 4h18v16H3zM3 9h18M9 9v11', check: 'm5 12 4 4L19 6',
  done: 'M20.6 10a9 9 0 1 1-5.5-6.4M7 11l4 4 9-10',
  git: 'M6 7v10m12-10v3a5 5 0 0 1-5 5H6M8 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM8 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v5m8-5v5m-8 6h2m4 0h2m-8 4h2',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-2 7-2 9h16c0-2-2-2-2-9m-8 12a2 2 0 0 0 4 0',
  search: 'M15.5 15.5 21 21M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
  left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7', down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6', plus: 'M12 5v14M5 12h14',
  layers: 'm12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5',
  cube: 'm12 3 8 4.5v9L12 21l-8-4.5v-9L12 3zm0 9 8-4.5m-8 4.5L4 7.5m8 4.5v9',
  book: 'M4 19a3 3 0 0 1 3-3h13M7 3h13v19H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm1 5h8m-8 4h6',
  rocket: 'M8 16c3 1 4-2 6-4 4-4 4-7 4-9-2 0-5 0-9 4-2 2-5 3-4 6m3 3-2 2m2-2-3-3m2-4H4l-1 4h2m8 3v3l-4 1v-3m5-9h.01M3 21l2-2',
  layout: 'M3 4h18v16H3zM3 9h18m-12 0v11m6-11v11', move: 'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  more: 'M4 12h.01M12 12h.01M20 12h.01', clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  edit: 'm14 5 5 5m-15 7 1-4L15 3a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3L11 19l-4 1H4z',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v6m4-6v6', close: 'm6 6 12 12M6 18 18 6',
  folder: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  terminal: 'M3 5h18v14H3zM7 9l3 3-3 3m6 0h4', refresh: 'M20 8a8 8 0 1 0 0 8M20 4v5h-5',
  person: 'M5 21v-2a7 7 0 0 1 14 0v2M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  braces: 'M9 3H7a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h2m6-18h2a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-2',
  copy: 'M8 8h12v12H8zM16 4H4v12',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
};
export const icon = (name, size = 19) => `<svg class="icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name] || paths.board}"/></svg>`;
export const e = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
export const action = (label, name, glyph, {key = '', cls = '', attrs = ''} = {}) => `<button type="button" class="button ${cls}" data-action="${name}" data-id="${e(key)}" ${attrs}>${glyph ? icon(glyph) : ''}${label}</button>`;
export const iconButton = (label, name, glyph, {key = '', cls = '', attrs = ''} = {}) => `<button type="button" class="icon-button ${cls}" data-action="${name}" data-id="${e(key)}" title="${e(label)}" aria-label="${e(label)}" ${attrs}>${icon(glyph)}</button>`;
export const empty = (glyph, title, message, button = '') => `<div class="empty">${icon(glyph)}<strong>${title}</strong><p>${message}</p>${button}</div>`;
export const viewLabels = {boards: '待办面板', releases: '项目版本', completed: '已完成的任务', json: 'JSON 格式化', memos: '备忘录', books: '书库'};

function nav(view, state, ui) {
  const count = completedForWeek(state, view === 'completed' ? ui : undefined).length;
  return Object.entries(viewLabels).map(([name, label]) => {
    const glyph = {boards: 'board', releases: 'git', completed: 'done', json: 'braces', memos: 'memo', books: 'book'}[name];
    const selected = name === view;
    return `<button type="button" data-action="nav" data-id="${name}" class="nav-button ${selected ? 'active' : ''}" ${selected ? 'aria-current="page"' : ''}>${icon(glyph)}${label}${name === 'completed' ? `<span class="nav-count">${count}</span>` : ''}</button>`;
  }).join('');
}
export const mobileNav = (view, state, ui) => `<nav class="mobile-nav" aria-label="工作区">${nav(view, state, ui)}</nav>`;
export function sidebar(view, state, ui) {
  return `<div class="brand"><span class="brand-icon">${icon('logo')}</span><div><strong class="brand-name">开发工作台</strong><span class="brand-subtitle">Workbench</span></div></div>
    <div class="nav-label">工作区</div><nav class="nav" aria-label="工作区">${nav(view, state, ui)}</nav>
    <div class="sidebar-bottom">${state.showDemo ? `<div class="demo-card">当前包含示例记录<button type="button" data-action="clear-demo">清除示例数据</button></div>` : ''}<div class="workspace-note"><div class="avatar">${icon('person')}</div><div><strong>个人工作区</strong><small><button class="storage-link" data-action="backup">浏览器存储</button></small></div></div></div>`;
}
export function topbar(view, state) {
  return `<div class="breadcrumb"><span>工作区</span>${icon('right')}<strong>${viewLabels[view]}</strong></div>
    <div class="top-actions"><button type="button" class="search-trigger" data-action="search" aria-label="搜索任务、分支和备忘录">${icon('search')}<span>搜索记录</span><kbd>Ctrl K</kbd></button>${iconButton('快速记录 (Alt + N)', 'quick-memo', 'memo')}${iconButton('备份与导入', 'backup', 'layers')}
    <button type="button" class="icon-button" data-action="reminders" title="截止提醒" aria-label="截止提醒">${icon('bell')}${state.tasks.some(task => upcoming(task)) ? '<span class="notice-dot"></span>' : ''}</button></div>`;
}
export const heading = (title, desc, buttons = '') => `<div class="page-heading"><div><h1>${title}</h1><p>${desc}</p></div>${buttons ? `<div class="heading-actions">${buttons}</div>` : ''}</div>`;

export function formatDue(value, showYear = false) {
  if (!value) return '未设截止时间';
  const iso = value.slice(0, 10);
  const time = value.slice(11, 16);
  return `${showYear ? `${iso.slice(0, 4)}年` : ''}${shortDay(iso)}${time ? ` ${time}` : ''}`;
}
export function formatDone(value) {
  const date = new Date(value);
  return `${shortDay(dateKey(date))} ${date.toLocaleTimeString('zh-CN', {hour: '2-digit', minute: '2-digit'})}`;
}

function overview(tasks, date, period, allDates) {
  const completed = tasks.filter(task => task.doneAt).length;
  const remaining = tasks.length - completed;
  const soon = tasks.filter(task => upcoming(task)).length;
  const progress = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
  const current = bounds(dateKey(), period)[0] === bounds(date, period)[0];
  const title = allDates ? '全部日期进度' : current ? {day: '今日进度', week: '本周进度', month: '本月进度'}[period] : `${periods[period]}计划进度`;
  const stat = (label, value, glyph, name) => `<button type="button" class="stat" data-action="${name}"><span>${icon(glyph)}${label}</span><strong>${value}</strong></button>`;
  return `<section class="overview" aria-labelledby="overview-title"><div><div class="overview-date">${icon('calendar')}${allDates ? `全部${periods[period]}面板` : e(periodLabel(date, period))}</div><h2 id="overview-title">${title}</h2><div class="progress-line"><div class="meter" role="progressbar" aria-label="完成度" aria-valuenow="${progress}"><i style="width:${progress}%"></i></div><span>${progress}% 已完成</span></div></div>
    <div class="stats">${stat('待处理', remaining, 'board', 'jump-boards')}${stat('即将到期', soon, 'clock', 'scope-reminders')}${stat('已完成', completed, 'done', 'scope-completed')}</div></section>`;
}

function taskRow(task, manual) {
  const overdue = task.due && dueTime(task) <= Date.now();
  const due = task.due ? formatDue(task.due) : '无截止时间';
  const title = e(task.title);
  return `<article class="task ${task.priority}" data-task="${task.id}"><button class="task-check" type="button" data-action="complete" data-id="${task.id}" aria-label="完成任务：${title}" title="标记完成">${icon('check')}</button>
    <div><button type="button" class="task-title" data-action="task-detail" data-id="${task.id}">${title}</button><div class="task-meta"><span class="pill ${task.priority}">${priorities[task.priority].label}</span><span class="due-date ${overdue ? 'overdue' : ''}">${icon('clock')}${overdue ? '已逾期 · ' : ''}${e(due)}</span>${Number.isFinite(task.personDays) ? `<span class="task-effort">${formatPersonDays(task.personDays)}</span>` : ''}</div></div>
    <div class="task-actions">${manual ? iconButton('拖动任务或调整顺序', 'task-order', 'grip', {key: task.id, cls: 'subtle task-drag', attrs: 'data-task-drag'}) : iconButton('编辑任务', 'edit-task', 'more', {key: task.id, cls: 'subtle compact'})}${iconButton('移动任务', 'transfer-task', 'move', {key: task.id, cls: 'subtle compact'})}</div></article>`;
}
function boardCard(board, state, position) {
  const list = taskOrder(board, state.tasks);
  const style = position ? `style="--x:${position.x}px;--y:${position.y}px"` : '';
  const emblem = {indigo: 'cube', teal: 'rocket', amber: 'book'}[board.color];
  return `<article class="board-card ${board.color}" data-board="${board.id}" ${style}><header class="board-head"><div class="board-emblem">${icon(emblem)}</div><div class="board-head-copy"><div class="board-title"><h3>${e(board.name)}</h3><span class="count-badge">${list.length}</span></div><p>${periods[board.period]}面板 · ${shortDay(board.date)}${board.sort === 'manual' ? ' · 手动排序' : ''}</p></div>
    <div class="board-tools">${position ? iconButton('拖动面板或输入坐标', 'board-position', 'move', {key: board.id, cls: 'subtle compact board-move', attrs: 'data-board-drag'}) : ''}${iconButton('面板设置', 'board-menu', 'more', {key: board.id, cls: 'subtle compact'})}</div></header>
    <div class="task-list">${list.map(task => taskRow(task, board.sort === 'manual')).join('') || '<p class="board-empty">暂无待办任务</p>'}</div>${action('添加任务', 'new-task', 'plus', {key: board.id, cls: 'add-row'})}</article>`;
}

export function visibleBoards(state, ui) {
  const [start, end] = bounds(ui.date, ui.period);
  return state.boards.filter(board => board.period === ui.period && (ui.allDates || (board.date >= start && board.date <= end)))
    .sort((a, b) => (state.settings.panelOrder === 'desc' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) || a.name.localeCompare(b.name, 'zh-CN'));
}
export function boardPage(state, ui) {
  const boards = visibleBoards(state, ui);
  const ids = new Set(boards.map(board => board.id));
  const free = state.settings.layout === 'free';
  const cards = free
    ? `<p class="custom-hint">按住面板右上角的移动图标拖动，或点击图标输入坐标。</p><div class="canvas-scroll"><div class="canvas">${boards.map((board, index) => boardCard(board, state, state.positions[board.id] || {x: 12 + (index % 3) * 325, y: 12 + Math.floor(index / 3) * 432})).join('')}</div></div>`
    : `<div class="boards">${boards.map(board => boardCard(board, state)).join('')}</div>`;
  return `${heading('待办工作台', '按日、周、月组织待办，随时查看截止时间和完成进度。', action('新建面板', 'new-board', 'plus', {cls: 'primary'}))}
    ${overview(state.tasks.filter(task => ids.has(task.boardId)), ui.date, ui.period, ui.allDates)}
    <section class="board-section" id="task-boards" aria-labelledby="boards-title"><div class="section-heading"><h2 id="boards-title">我的面板</h2><span class="count-badge">${boards.length}</span></div>
    <div class="board-toolbar"><div class="toolbar-group"><div class="segmented" aria-label="时间维度">${Object.entries(periods).map(([name, label]) => `<button type="button" data-action="period" data-id="${name}" class="${ui.period === name ? 'active' : ''}" aria-pressed="${ui.period === name}">${label}</button>`).join('')}</div>
    <div class="date-switch">${iconButton('上一时间段', 'step-date', 'left', {key: '-1', cls: 'subtle compact', attrs: ui.allDates ? 'disabled' : ''})}<span>${ui.allDates ? '全部日期' : e(periodLabel(ui.date, ui.period))}</span>${iconButton('下一时间段', 'step-date', 'right', {key: '1', cls: 'subtle compact', attrs: ui.allDates ? 'disabled' : ''})}</div>
    ${action(ui.allDates ? '仅当前时段' : '全部日期', 'all-dates', '', {cls: ui.allDates ? 'selected' : '', attrs: `aria-pressed="${ui.allDates}"`})}</div>
    <div class="toolbar-group"><label class="toolbar-select"><select id="panel-order" aria-label="面板日期排序" ${free ? 'disabled' : ''}><option value="asc">日期升序</option><option value="desc" ${state.settings.panelOrder === 'desc' ? 'selected' : ''}>日期降序</option></select>${icon('down')}</label>
    ${action(free ? '自由布局' : '日期布局', 'toggle-layout', free ? 'move' : 'layout', {cls: free ? 'selected' : '', attrs: `aria-pressed="${free}" title="切换日期布局和自由布局"`})}</div></div>
    ${boards.length ? cards : empty('board', '这个时段还没有面板', '新建面板，或切换日期查看其他计划。', action('新建面板', 'new-board', 'plus'))}</section>`;
}

export function releasePage(state, ui) {
  const repositories = new Map();
  for (const release of state.releases) {
    const key = repositoryKey(release.project);
    if (!repositories.has(key)) repositories.set(key, []);
    repositories.get(key).push(release);
  }
  const cards = [...repositories].sort(([a], [b]) => a.localeCompare(b, 'zh-CN', {numeric: true})).map(([key, versions]) => {
    const project = versions[0].project.trim();
    versions.sort((a, b) => compareVersions(b.version, a.version));
    const release = versions.find(item => item.id === ui.releaseSelection.get(key)) ?? versions[0];
    const picker = `<label class="release-version"><span>版本</span><select data-repository="${e(key)}" aria-label="${e(project)} 的版本" title="${e(release.version)}">${versions.map(item => `<option value="${e(item.id)}"${item === release ? ' selected' : ''}>${e(item.version)}</option>`).join('')}</select></label>`;
    return `<article class="release-card"><header class="release-header"><div class="board-emblem">${icon('git')}</div><div class="release-copy"><h2>${e(project)}</h2><p>${versions.length} 个版本 <span aria-hidden="true">·</span> ${release.branches.length} 个分支</p></div>
      <div class="release-actions">${picker}${action('添加分支', 'new-branch', 'plus', {key: release.id})}${iconButton('版本操作', 'release-menu', 'more', {key: release.id, cls: 'subtle'})}</div></header>
      ${release.notes ? `<p class="release-notes">${e(release.notes)}</p>` : ''}${releaseBranches(release, project, state)}</article>`;
  }).join('');
  return `${heading('项目版本', '按仓库管理版本和 Git 分支。', action('导入本地 Git', 'import', 'folder') + action('新建版本', 'new-release', 'plus', {cls: 'primary'}))}<div class="release-list">${cards || empty('git', '还没有仓库', '新建版本，或从本地 Git 仓库导入分支和 Tag。', action('新建版本', 'new-release', 'plus'))}</div>`;
}

export function statusSelect(state, current, branch) {
  const options = [...Object.entries(statuses), ...(state.customStatuses || []).map(text => ['custom:' + text, text]), ['add', '＋ 新增…']];
  const legacy = Object.hasOwn(legacyStatuses, current) ? `<option hidden selected value="${current}">${e(statusLabel(current))}</option>` : '';
  const tone = Object.hasOwn(statuses, current) || legacy ? current : 'custom';
  const attrs = branch ? `class="pill branch-status ${tone}" data-branch-status="${e(branch.id)}" aria-label="${e(branch.name)} 的状态" title="${e(statusLabel(current))}"` : 'name="status"';
  return `<select ${attrs}>${legacy}${options.map(([key,label]) => `<option value="${e(key)}"${current === key ? ' selected' : ''}>${e(label)}</option>`).join('')}</select>`;
}

function releaseBranches(release, project, state) {
  if (!release.branches.length) return '<p class="board-empty">此版本暂无分支记录</p>';
  return `<div class="table-scroll"><table aria-label="${e(`${project} ${release.version} 的分支`)}"><thead><tr><th>分支名</th><th>备注</th><th>状态</th><th>操作</th></tr></thead><tbody>${release.branches.map(branch => `<tr><td><button type="button" class="table-link mono" data-action="branch-detail" data-id="${branch.id}">${e(branch.name)}</button></td><td>${e(branch.summary || '—')}</td><td>${statusSelect(state, branch.status, branch)}</td><td>${iconButton('编辑分支', 'edit-branch', 'edit', {key: branch.id, cls: 'subtle compact'})}${iconButton('删除分支', 'delete-branch', 'trash', {key: branch.id, cls: 'subtle compact'})}</td></tr>`).join('')}</tbody></table></div>`;
}

const inCompletedScope = (task, scope) => task.doneAt && (!scope || scope.has(task.boardId));

function completedForWeek(state, {completedWeek = weekStart(dateKey()), completedScope} = {}) {
  const [start, end] = bounds(completedWeek, 'week');
  return state.tasks.filter(task => {
    if (!inCompletedScope(task, completedScope)) return false;
    const day = dateKey(new Date(task.doneAt));
    return day >= start && day <= end;
  });
}

export const formatPersonDays = value => Number.isFinite(value) ? `${value} 人天` : '—';

export function completedRows(state, ui) {
  const {completedWeek, completedFilter} = ui;
  const [monday, sunday] = bounds(completedWeek, 'week');
  const friday = shiftDate(monday, 4);
  const names = new Map(state.boards.map(board => [board.id, board.name]));
  const search = completedFilter.trim().toLowerCase();
  const weekdays = [];
  const weekend = [];
  const done = completedForWeek(state, ui).sort((a, b) => Date.parse(b.doneAt) - Date.parse(a.doneAt));
  for (const task of done) {
    const day = dateKey(new Date(task.doneAt));
    if (search && ![task.title, task.notes, names.get(task.boardId)].some(value => value?.toLowerCase().includes(search))) continue;
    (day <= friday ? weekdays : weekend).push(task);
  }
  const rows = tasks => tasks.map(task => `<tr><td><button class="table-link" type="button" data-action="task-detail" data-id="${task.id}">${e(task.title)}</button></td><td>${e(names.get(task.boardId) || '已删除的面板')}</td><td><span class="pill ${task.priority}">${priorities[task.priority].label}</span></td><td class="task-effort">${formatPersonDays(task.personDays)}</td><td>${e(formatDone(task.doneAt))}</td><td>${iconButton('恢复待办', 'restore-task', 'refresh', {key: task.id, cls: 'subtle compact'})}</td></tr>`).join('');
  const count = weekdays.length + weekend.length;
  const content = count ? `<div class="table-scroll"><table aria-labelledby="completed-week-title"><thead><tr><th>任务</th><th>面板</th><th>优先级</th><th>花费人天</th><th>完成时间</th><th>操作</th></tr></thead><tbody>${rows(weekdays)}</tbody>${weekend.length ? `<tbody><tr class="completed-weekend"><th scope="rowgroup" colspan="6">周末完成 <span>${shortDay(shiftDate(monday, 5))} – ${shortDay(sunday)}</span></th></tr>${rows(weekend)}</tbody>` : ''}</table></div>` : empty('done', search ? '没有匹配的任务' : '这一周还没有完成记录', search ? '试试其他关键词，或切换到另一周。' : '可以切换周次查看之前完成的任务。');
  return `<section class="table-shell completed-week"><header><h2 id="completed-week-title">${workweekLabel(monday)}</h2><span class="count-badge">${count} 项任务</span></header>${content}</section>`;
}
export function completedPage(state, ui) {
  const current = weekStart(dateKey());
  const weeks = new Set([current, ui.completedWeek]);
  for (const task of state.tasks) {
    if (inCompletedScope(task, ui.completedScope)) weeks.add(weekStart(dateKey(new Date(task.doneAt))));
  }
  const options = [...weeks].sort().reverse().map(week => `<option value="${week}"${week === ui.completedWeek ? ' selected' : ''}>${week === current ? '本周 · ' : ''}${workweekLabel(week)}</option>`).join('');
  const picker = `<div class="completed-week-picker" role="group" aria-label="选择周次">${iconButton('上一周', 'step-completed-week', 'left', {key: '-1', cls: 'subtle compact'})}<select id="completed-week" aria-label="完成任务周次">${options}</select>${iconButton('下一周', 'step-completed-week', 'right', {key: '1', cls: 'subtle compact'})}</div>`;
  return `${heading('已完成的任务', '按完成时间归档，每周一到周五为工作周。', picker)}
    <div class="completed-controls"><label>${icon('search')}<input type="search" id="completed-filter" aria-label="搜索本周已完成任务" placeholder="搜索本周任务、备注或面板" value="${e(ui.completedFilter)}"></label>${ui.completedScope ? action('查看本周全部面板', 'clear-scope', 'layers') : ''}</div><div id="completed-rows">${completedRows(state, ui)}</div>`;
}
