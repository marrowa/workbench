export const DAY = 86_400_000;
export const priorities = {
  urgent: {label: '紧急', rank: 0}, high: {label: '重要', rank: 1}, normal: {label: '普通', rank: 2},
};
export const periods = {day: '日', week: '周', month: '月'};
export const statuses = {
  pendingTest:'待转测', testMerged:'已合入转测分支', testing:'已转测', mainMerged:'已合入主干',
  noTest:'无需转测', integration:'联调中', pendingPR:'待提PR', reviewing:'待PR合入', partial:'部分转测',
};
export const legacyStatuses = {doing: '开发中', review: '待合并', merged: '已合并'};

export function statusLabel(key) {
  if (Object.hasOwn(statuses, key)) return statuses[key];
  if (Object.hasOwn(legacyStatuses, key)) return legacyStatuses[key];
  return key.startsWith('custom:') ? key.slice(7) : '未知状态';
}

export const id = () => globalThis.crypto.randomUUID();
export const pad = value => String(value).padStart(2, '0');
export function dateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function parseDay(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}
export function shiftDate(key, amount) {
  const date = parseDay(key);
  date.setDate(date.getDate() + amount);
  return dateKey(date);
}
export function bounds(key, period) {
  const date = parseDay(key);
  if (period === 'day') return [key, key];
  if (period === 'week') {
    const monday = shiftDate(key, -((date.getDay() + 6) % 7));
    return [monday, shiftDate(monday, 6)];
  }
  return [dateKey(new Date(date.getFullYear(), date.getMonth(), 1)), dateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0))];
}
export function stepPeriod(key, period, amount) {
  const [start, end] = bounds(key, period);
  return amount < 0 ? shiftDate(start, -1) : shiftDate(end, 1);
}
export const weekStart = key => bounds(key, 'week')[0];

export function workweekLabel(monday, year = dateKey().slice(0, 4)) {
  const friday = shiftDate(monday, 4);
  const startYear = monday.slice(0, 4);
  const endYear = friday.slice(0, 4);
  const start = startYear === year && startYear === endYear ? shortDay(monday) : `${startYear}年${shortDay(monday)}`;
  const end = startYear === endYear ? shortDay(friday) : `${endYear}年${shortDay(friday)}`;
  return `${start} – ${end}`;
}
export const shortDay = key => `${Number(key.slice(5, 7))}月${Number(key.slice(8, 10))}日`;
export function periodLabel(key, period) {
  const [start, end] = bounds(key, period);
  if (period === 'month') return `${start.slice(0, 4)}年${Number(start.slice(5, 7))}月`;
  if (period === 'day') return `${start.slice(0, 4)}年${shortDay(start)}`;
  return `${shortDay(start)} – ${shortDay(end)}`;
}
export function inputTime(date) {
  return `${dateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function dueTime(task) {
  return task.due ? new Date(task.due).getTime() : Infinity;
}
export const reminderKey = task => `${task.id}:${task.due}`;
export function upcoming(task, now = Date.now()) {
  const remaining = dueTime(task) - now;
  return !task.doneAt && remaining > 0 && remaining <= DAY;
}
export function taskOrder(board, tasks) {
  const active = tasks.filter(task => task.boardId === board.id && !task.doneAt);
  if (board.sort === 'manual') {
    const positions = new Map((board.order || []).map((taskId, index) => [taskId, index]));
    return active.sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity));
  }
  return active.sort((a, b) => priorities[a.priority].rank - priorities[b.priority].rank || dueTime(a) - dueTime(b) || a.title.localeCompare(b.title, 'zh-CN'));
}
export function createSeed(now = new Date()) {
  const today = dateKey(now);
  const next = shiftDate(today, 1);
  const by = (days, time) => `${shiftDate(today, days)}T${time}`;
  const [monday, sunday] = bounds(today, 'week');
  const boards = [
    {id: 'sample-board-zigbee', name: '设备适配', period: 'week', date: monday, color: 'indigo'},
    {id: 'sample-board-release', name: '版本交付', period: 'week', date: today, color: 'teal'},
    {id: 'sample-board-research', name: '工程笔记', period: 'week', date: sunday, color: 'amber'},
    {id: 'sample-board-today', name: '今日安排', period: 'day', date: today, color: 'indigo'},
    {id: 'sample-board-month', name: '本月计划', period: 'month', date: today, color: 'teal'},
  ].map(board => ({...board, sort: 'auto', order: [], sample: true}));
  const rows = [
    ['zigbee', '复测传感器告警上报', 'urgent', inputTime(new Date(now.getTime() + 6 * 3_600_000)), '验证告警触发、解除和重复上报。'],
    ['zigbee', '整理按键双击与长按事件', 'high', by(2, '18:00'), '对照 converter 记录不同固件的事件数据。'],
    ['zigbee', '补充温湿度阈值测试用例', 'normal', by(4, '17:00'), '补全阈值边界和恢复默认值用例。'],
    ['release', '准备 v2.12.0 发布说明', 'urgent', inputTime(new Date(now.getTime() + 20 * 3_600_000)), '汇总设备适配变更、已知问题和固件兼容要求。'],
    ['release', '验证 OTA 回归场景', 'high', by(3, '16:30'), '检查升级前后属性值和设备上报。'],
    ['release', '更新版本分支清单', 'normal', by(5, '18:00'), '确认本次发布包含的需求和修复。'],
    ['research', '对照 Zigbee2MQTT 与 HA 设备映射', 'normal', by(3, '18:00'), '整理实体命名与能力映射差异。'],
    ['research', '复习 Node.js Stream 背压机制', 'normal', '', '记录 writable.write() 与 drain 的关系。'],
    ['zigbee', '确认外部温度源的能力定义', 'normal', by(0, '12:00'), '已核对数据格式与上报字段。', now.toISOString()],
    ['today', '检查网关回归日志', 'normal', by(0, '23:59'), '查看设备上报与重连。'],
    ['month', '梳理网关设备适配流程', 'high', `${next}T18:00`, '整理开发、测试、发版三个环节。'],
  ];
  const tasks = rows.map(([board, title, priority, due, notes, doneAt], index) => ({id: `sample-task-${index}`, boardId: `sample-board-${board}`, title, priority, due, notes, doneAt: doneAt || null, sample: true}));
  const releases = [{id: 'sample-release', project: 'demo-gateway', version: 'v2.12.0', notes: '设备适配与发布回归。', sample: true, branches: [
    {id: 'sample-branch-1', name: 'feature/sensor-alarm', summary: '补充传感器告警事件', status: 'integration', sample: true},
    {id: 'sample-branch-2', name: 'feature/button-multi-press', summary: '补充双击与长按事件上报', status: 'reviewing', sample: true},
    {id: 'sample-branch-3', name: 'bugfix/ota-reporting', summary: '修复 OTA 后属性上报', status: 'mainMerged', sample: true},
  ]}];
  return {boards, tasks, releases, notified: {}, positions: {}, settings: {layout: 'grid', panelOrder: 'asc'}, showDemo: true};
}

export function parseRefText(text) {
  const refs = {branches: new Set(), tags: new Set()};
  for (const line of text.split(/\r?\n/)) {
    const match = /^(?:[a-f\d]{40,64}\s+)?refs\/(heads|tags)\/([^\r\n]+)$/i.exec(line.trim());
    if (match) refs[match[1] === 'heads' ? 'branches' : 'tags'].add(match[2]);
  }
  return refs;
}
export function normalizeRefs(refs) {
  const sort = values => [...values].sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
  return {branches: sort(refs.branches), tags: sort(refs.tags).reverse()};
}
export const repositoryKey = project => project.trim().toLowerCase();

const versionOrder = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});
const versionParts = /^v?(\d+(?:\.\d+)*)(?:-([a-z\d.-]+))?(?:\+[a-z\d.-]+)?$/i;

export function compareVersions(a, b) {
  const left = versionParts.exec(a.trim());
  const right = versionParts.exec(b.trim());
  const core = versionOrder.compare(left?.[1] ?? a, right?.[1] ?? b);
  if (core || !left || !right || left[2] === right[2]) return core;
  if (!left[2] || !right[2]) return left[2] ? -1 : 1;
  const aParts = left[2].split('.');
  const bParts = right[2].split('.');
  for (let index = 0; index < Math.min(aParts.length, bParts.length); index++) {
    const an = /^\d+$/.test(aParts[index]);
    const bn = /^\d+$/.test(bParts[index]);
    const difference = an !== bn ? (an ? -1 : 1) : versionOrder.compare(aParts[index], bParts[index]);
    if (difference) return difference;
  }
  return aParts.length - bParts.length;
}
export function versionMatches(name, version) {
  const normalized = version.replace(/^v(?=\d)/i, '');
  if (!normalized) return false;
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\d.])v?${escaped}(?=$|[^\\d.])`, 'i').test(name);
}
