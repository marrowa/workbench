import {dateKey, parseDay, periods, priorities, reminderKey, statuses, legacyStatuses} from './model.js';

const KIND = 'dev-workbench-backup';
const ID = /^(?:sample-[a-z0-9-]+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const validText = (value, maximum, required = false) => typeof value === 'string' && value.length <= maximum && (!required || Boolean(value.trim()));
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(parseDay(value)) === value;
const validDue = value => value === '' || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && Number.isFinite(Date.parse(value)));
const point = value => value && [value.x, value.y].every(coord => Number.isInteger(coord) && coord >= 0 && coord <= 10000);

function unique(items, validate) {
  const seen = new Set();
  return Array.isArray(items) && items.every(item => {
    if (!item || typeof item.id !== 'string' || !ID.test(item.id) || seen.has(item.id) || !validate(item)) return false;
    seen.add(item.id);
    return true;
  });
}

export function writeBackup(state) {
  return JSON.stringify({format: KIND, version: 1, exportedAt: new Date().toISOString(), data: state}, null, 2);
}

export function readBackup(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('备份文件不是有效的 JSON。'); }
  if (parsed?.format && (parsed.format !== KIND || parsed.version !== 1)) throw new Error('当前版本无法读取这种备份格式。');
  const data = parsed?.format === KIND ? parsed.data : parsed;
  if (!data || typeof data !== 'object') throw new Error('备份中没有工作台数据。');
  const {boards, tasks, releases, memos = [], customStatuses = []} = data;
  if (!Array.isArray(customStatuses) || !customStatuses.every(label => validText(label, 24, true))) throw new Error('备份包含无效的分支状态。');
  const validStatuses = new Set([...Object.keys(statuses), ...Object.keys(legacyStatuses), ...customStatuses.map(label => 'custom:' + label)]);
  if (!unique(memos, memo => validText(memo.title, 200) && typeof memo.body === 'string' &&
    ['note', 'command'].includes(memo.kind) && ['shell','powershell','js','ts','json','sql'].includes(memo.language) &&
    Array.isArray(memo.tags) && memo.tags.every(tag => validText(tag, 500)) &&
    typeof memo.pinned === 'boolean' && typeof memo.deleted === 'boolean' &&
    Number.isFinite(memo.updated) && Number.isFinite(new Date(memo.updated).getTime()))) throw new Error('备份中包含无效的备忘录。');
  if (!unique(boards, board => validText(board.name, 80, true) && own(periods, board.period) && validDay(board.date) && ['indigo', 'teal', 'amber'].includes(board.color) && ['auto', 'manual'].includes(board.sort) && Array.isArray(board.order))) throw new Error('备份中包含无效的待办面板。');
  const boardIds = new Set(boards.map(board => board.id));
  if (!unique(tasks, task => boardIds.has(task.boardId) && validText(task.title, 140, true) && validDue(task.due) && (task.personDays == null || (Number.isFinite(task.personDays) && task.personDays >= 0)) && own(priorities, task.priority) && validText(task.notes, 5000) && (task.doneAt === null || (typeof task.doneAt === 'string' && Number.isFinite(Date.parse(task.doneAt)))))) throw new Error('备份中包含无效的任务。');
  if (!unique(releases, release => validText(release.project, 100, true) && validText(release.version, 250, true) && validText(release.notes, 5000) && unique(release.branches, branch => validText(branch.name, 1024, true) && validText(branch.summary, 5000) && validStatuses.has(branch.status)))) throw new Error('备份中包含无效的项目版本或分支。');
  const branchIds = releases.flatMap(release => release.branches.map(branch => branch.id));
  if (new Set(branchIds).size !== branchIds.length) throw new Error('备份中包含重复的分支记录。');

  const taskById = new Map(tasks.map(task => [task.id, task]));
  return {
    customStatuses: [...new Set(customStatuses)],
    memos: memos.map(({id, title, body, tags, kind, language, pinned, deleted, updated}) =>
      ({id, title, body, tags, kind, language, pinned, deleted, updated})),
    boards: boards.map(({id, name, period, date, color, sort, order, sample}) => ({id, name, period, date, color, sort, order: [...new Set(order)].filter(key => taskById.get(key)?.boardId === id), sample: sample === true})),
    tasks: tasks.map(({id, boardId, title, due, personDays, priority, notes, doneAt, sample}) => ({id, boardId, title, due, personDays, priority, notes, doneAt, sample: sample === true})),
    releases: releases.map(({id, project, version, notes, branches, sample}) => ({id, project, version, notes, branches: branches.map(branch => ({id: branch.id, name: branch.name, summary: branch.summary, status: branch.status, sample: branch.sample === true})), sample: sample === true})),
    positions: Object.fromEntries(boards.flatMap(board => {
      const value = data.positions?.[board.id];
      return point(value) ? [[board.id, {x: value.x, y: value.y}]] : [];
    })),
    notified: Object.fromEntries(tasks.filter(task => task.due && data.notified?.[reminderKey(task)] === true).map(task => [reminderKey(task), true])),
    settings: {layout: data.settings?.layout === 'free' ? 'free' : 'grid', panelOrder: data.settings?.panelOrder === 'desc' ? 'desc' : 'asc'},
    showDemo: data.showDemo === true,
  };
}

function combine(current, imported) {
  const records = new Map(current.map(record => [record.id, record]));
  for (const item of imported) {
    const existing = records.get(item.id);
    if (!existing || (existing.sample && !item.sample)) records.set(item.id, item);
  }
  return [...records.values()];
}

export function mergeBackup(current, imported) {
  const boards = combine(current.boards, imported.boards);
  const tasks = combine(current.tasks, imported.tasks);
  const releases = [...current.releases];
  for (const release of imported.releases) {
    const index = releases.findIndex(item => item.id === release.id || (item.project.toLowerCase() === release.project.toLowerCase() && item.version.toLowerCase() === release.version.toLowerCase()));
    if (index < 0) {
      releases.push(release);
      continue;
    }
    const existing = releases[index];
    const meta = existing.sample && !release.sample ? release : existing;
    const existingNames = new Set(existing.branches.map(branch => branch.name));
    const existingIds = new Set(existing.branches.map(branch => branch.id));
    const branches = combine(existing.branches, release.branches.filter(branch => existingIds.has(branch.id) || !existingNames.has(branch.name)));
    releases[index] = {...meta, id: existing.id, branches};
  }
  return {
    ...current, boards, tasks, releases,
    customStatuses: [...new Set([...(current.customStatuses || []), ...(imported.customStatuses || [])])],
    memos: combine(current.memos ?? [], imported.memos ?? []),
    positions: {...imported.positions, ...current.positions},
    notified: {...imported.notified, ...current.notified},
    showDemo: current.showDemo || imported.showDemo,
  };
}
