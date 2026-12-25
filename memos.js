import {action, icon, iconButton, e, empty} from './views.js';
import {id, dateKey, shortDay, shiftDate} from './model.js';
import {markdown, variable} from './memo-markdown.js';

const filters = {all:'全部', command:'命令', note:'笔记', trash:'回收站'};
const languages = {shell:'Shell', powershell:'PowerShell', js:'JavaScript', ts:'TypeScript', json:'JSON', sql:'SQL'};
const tagsOf = text => [...new Set(text.split(/[,，\s]+/).filter(Boolean))];
const newMemo = () => ({id:id(), title:'', body:'', kind:'note', language:'shell', tags:[], pinned:false, deleted:false, updated:Date.now()});
const titleOf = memo => memo.title.trim() || memo.body.trim().split('\n')[0].slice(0, 48) || '无标题备忘';
const matches = (memo, query) => [memo.title, memo.body, ...memo.tags].some(value => value.toLowerCase().includes(query));
const tool = (label, name, glyph) => iconButton(label, 'memo-' + name, glyph, {cls:'subtle compact'});

function timestamp(value) {
  const date = new Date(value);
  const day = dateKey(date);
  const today = dateKey();
  const time = date.toTimeString().slice(0, 5);
  if (day === today) return '今天 ' + time;
  if (day === shiftDate(today, -1)) return '昨天 ' + time;
  return day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : day;
}

function fields(memo) {
  const choices = Object.entries(languages).map(([value, label]) =>
    `<option value="${value}" ${memo.language === value ? 'selected' : ''}>${label}</option>`).join('');
  return `<input name="title" aria-label="备忘标题" maxlength="200" placeholder="标题（可选）" value="${e(memo.title)}">
    <div class="memo-fields"><select name="kind" aria-label="类型"><option value="note">笔记</option><option value="command" ${memo.kind === 'command' ? 'selected' : ''}>命令</option></select>
    <select name="language" aria-label="代码语言" ${memo.kind === 'command' ? '' : 'hidden'}>${choices}</select>
    <input name="tags" maxlength="500" aria-label="标签" placeholder="标签，用逗号分隔" value="${e(memo.tags.join(', '))}"></div>
    <textarea name="body" aria-label="备忘正文" spellcheck="false" placeholder="输入 Markdown 笔记，或切换到命令直接粘贴代码。可用 {{参数名}} 作为占位符。">${e(memo.body)}</textarea>`;
}

function readFields(form) {
  const values = new FormData(form);
  return {title:values.get('title'), body:values.get('body'), tags:tagsOf(values.get('tags')), kind:values.get('kind'), language:values.get('language')};
}

export function createMemos({main, dialog, storage, getState, save, toast, navigate, openDialog, confirmDialog}) {
  const all = () => getState().memos ??= [];
  const get = selector => main.querySelector(selector);
  let selected, draft, timer;
  let editing = false;
  let filter = 'all';
  let query = '';
  let hidden = false;
  let width = 35;
  let saved = true;
  const current = () => draft || all().find(item => item.id === selected);
  const sorted = () => all().slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);
  const visible = () => sorted().filter(item => item.deleted === (filter === 'trash') &&
    (filter === 'all' || filter === 'trash' || item.kind === filter) && matches(item, query.trim().toLowerCase()));

  function status() {
    const node = get('.memo-status');
    if (node) node.textContent = draft ? '输入后自动保存' : timer ? '保存中…' : saved ? (storage() === '浏览器存储' ? '已保存到浏览器' : storage()) : '浏览器缓存写入失败，请检查文件同步状态';
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    saved = save();
    status();
    return saved;
  }
  function list() {
    const rows = visible();
    if (draft) rows.unshift(draft);
    get('.memo-list').innerHTML = rows.map(item => {
      const summary = item.body.replace(/^```.*$/gm, '').replace(/^[#>\s]+/, '').slice(0, 90);
      return `<button type="button" class="memo-row" data-action="memo-open" data-id="${item.id}" aria-current="${item.id === selected}">
        ${icon(item.kind === 'command' ? 'terminal' : 'memo')}
        <strong>${e(titleOf(item))}</strong>${item.pinned ? icon('pin', 16) : '<span></span>'}
        <span>${e(summary || item.tags.join(' · ') || '暂无正文')}</span><time>${timestamp(item.updated)}</time></button>`;
    }).join('') || `<p class="memo-none">${query ? '没有匹配的备忘' : filter === 'trash' ? '回收站为空' : '暂无记录'}</p>`;
  }

  function detail() {
    const memo = current();
    const pane = get('.memo-detail');
    pane.scrollTop = 0;
    if (!memo) {
      pane.innerHTML = empty('memo', query ? '未找到匹配的备忘' : filter === 'trash' ? '回收站为空' : '记下常用命令和开发笔记',
        query ? '换个关键词试试。' : filter === 'trash' ? '删除的备忘可以在这里恢复。' : '在工作台按 Alt + N，随时快速记录。',
        filter === 'trash' ? '' : action('新建备忘', 'memo-new', 'plus'));
      return;
    }
    const focus = tool(hidden ? '显示列表' : '隐藏列表', 'focus', 'layout');
    if (editing) {
      pane.innerHTML = `<div class="memo-tools">${focus}<span class="memo-status" role="status"></span>
        ${action('插入代码块', 'memo-fence', 'terminal')}${action('完成', 'memo-toggle', 'check', {cls:'primary'})}</div>
        <form class="memo-editor">${fields(memo)}</form><section class="memo-live"><small>实时预览</small><div class="memo-markdown">${markdown(memo)}</div></section>`;
      status();
      get('.memo-editor textarea').focus({preventScroll:true});
      return;
    }
    const controls = memo.deleted
      ? action('恢复', 'memo-restore', 'refresh') + tool('永久删除', 'purge', 'trash')
      : tool(memo.pinned ? '取消置顶' : '置顶', 'pin', 'pin') + tool('编辑', 'toggle', 'edit') + tool('移入回收站', 'delete', 'trash');
    pane.innerHTML = `<div class="memo-tools ${memo.pinned ? 'pinned' : ''}"><h2>${e(titleOf(memo))}</h2>${controls}${focus}</div>
      <div class="memo-meta">${memo.tags.map(tag => `<button data-action="memo-tag" data-id="${e(tag)}">${e(tag)}</button>`).join('')}<time>${timestamp(memo.updated)} 更新</time></div>
      <div class="memo-markdown">${markdown(memo)}</div><p class="memo-status" role="status"></p>`;
    status();
  }

  function refresh() {
    const root = get('.memo-workspace');
    if (!root) return;
    const rows = visible();
    if (!draft && !rows.some(item => item.id === selected)) {
      selected = rows[0]?.id;
      editing = false;
    }
    root.classList.toggle('list-hidden', hidden && !!current());
    root.querySelectorAll('[data-action=memo-filter]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.id === filter));
    get('#memo-search').value = query;
    list();
    detail();
  }

  function render() {
    const tabs = Object.entries(filters).map(([key,label]) => `<button data-action="memo-filter" data-id="${key}">${label}</button>`).join('');
    return `<section class="memo-workspace" style="--list-width:${width}%">
      <div class="page-heading"><h1>备忘录</h1>${action('新建备忘', 'memo-new', 'plus', {cls:'primary'})}</div>
      <div class="memo-panel"><aside class="memo-browser"><label>${icon('search', 17)}<input id="memo-search" type="search" aria-label="搜索备忘" placeholder="搜索标题、正文或标签" value="${e(query)}"></label>
      <div class="memo-tabs">${tabs}</div><div class="memo-list"></div></aside>
      <div class="memo-divider" role="separator" aria-label="调整列表宽度" aria-orientation="vertical" tabindex="0" aria-valuemin="25" aria-valuemax="55" aria-valuenow="${width}"></div>
      <article class="memo-detail"></article></div></section>`;
  }

  function select(key) {
    if (timer) flush();
    draft = null;
    selected = key;
    editing = false;
    refresh();
  }

  function quick() {
    if (dialog.open) return;
    openDialog('快速记录', `<form class="memo-quick">${fields(newMemo())}<p class="form-error" role="alert" hidden></p>
      <div class="dialog-actions">${action('取消','close-dialog')}<button class="button primary" type="submit">保存</button></div></form>`, {
      input(event) {
        const form = event.target.form;
        form.elements.language.hidden = form.elements.kind.value !== 'command';
      },
      submit() {
        const data = readFields(dialog.querySelector('form'));
        const error = dialog.querySelector('.form-error');
        error.hidden = false;
        if (!data.title.trim() && !data.body.trim()) { error.textContent = '请输入标题或正文。'; return; }
        all().push({...newMemo(), ...data});
        if (!flush()) { all().pop(); error.textContent = '保存失败，请检查浏览器可用空间。'; return; }
        dialog.close();
        if (get('.memo-workspace')) {
          if (current()) list();
          else refresh();
        }
        toast('已保存到备忘录');
      },
    });
    dialog.querySelector('textarea').focus();
  }

  function updateEditor(form) {
    const memo = current();
    Object.assign(memo, readFields(form), {updated:Date.now()});
    form.elements.language.hidden = memo.kind !== 'command';
    if (draft && (memo.title.trim() || memo.body.trim() || memo.tags.length)) {
      all().push(memo);
      draft = null;
    }
    list();
    get('.memo-markdown').innerHTML = markdown(memo);
    if (!draft) {
      clearTimeout(timer);
      timer = setTimeout(flush, 280);
    }
    status();
  }

  function updateParams(section) {
    const code = section.querySelector('code');
    const values = new Map([...section.querySelectorAll('[data-param]')].map(input => [input.dataset.param, input.value]));
    code.dataset.template ??= code.textContent;
    code.textContent = code.dataset.template.replace(variable, (raw, name) => values.get(name) || raw);
  }

  async function copy(button) {
    const section = button.closest('.memo-code');
    const missing = [...section.querySelectorAll('[data-param]')].find(input => !input.value);
    if (missing) { missing.focus(); toast('请先填写命令参数'); return; }
    const code = section.querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      toast('已复制代码');
    } catch {
      window.getSelection().selectAllChildren(code);
      toast('已选中代码，请按 Ctrl + C 复制');
    }
  }

  const actions = {
    'quick-memo': quick,
    'memo-new': () => {
      if (timer) flush();
      draft = newMemo();
      if (filter === 'command') draft.kind = 'command';
      query = '';
      filter = 'all';
      selected = draft.id;
      editing = true;
      refresh();
    },
    'memo-open': key => { if (key !== selected) select(key); },
    'memo-result': key => {
      dialog.close();
      query = '';
      filter = 'all';
      hidden = false;
      select(key);
      navigate('memos');
    },
    'memo-filter': key => { filter = key; select(); },
    'memo-tag': tag => { query = tag; select(); },
    'memo-focus': () => {
      hidden = !hidden;
      get('.memo-workspace').classList.toggle('list-hidden', hidden);
      const button = get('[data-action=memo-focus]');
      button.title = hidden ? '显示列表' : '隐藏列表';
      button.setAttribute('aria-label', button.title);
    },
    'memo-pin': () => { current().pinned = !current().pinned; flush(); refresh(); },
    'memo-toggle': () => {
      if (!current() || current().deleted) return;
      if (editing && !flush()) return;
      if (draft) { select(); return; }
      editing = !editing;
      if (!editing && !visible().includes(current())) { filter = 'all'; query = ''; }
      refresh();
    },
    'memo-delete': () => {
      current().deleted = true;
      flush();
      select();
      toast('已移入回收站');
    },
    'memo-restore': () => {
      current().deleted = false;
      filter = 'all';
      query = '';
      flush();
      refresh();
    },
    'memo-purge': () => {
      const memo = current();
      confirmDialog('永久删除', `将永久删除「${titleOf(memo)}」，删除后无法恢复。`, () => {
        getState().memos = all().filter(item => item !== memo);
        flush();
        dialog.close();
        select();
      });
    },
    'memo-copy': (_, button) => void copy(button),
    'memo-fence': () => {
      const area = get('.memo-editor textarea');
      const start = area.selectionStart;
      const prefix = (start && area.value[start - 1] !== '\n' ? '\n' : '') + '```' + current().language + '\n';
      const snippet = area.value.slice(start, area.selectionEnd);
      area.setRangeText(prefix + snippet + '\n```\n', start, area.selectionEnd, 'end');
      area.focus();
      area.setSelectionRange(start + prefix.length, start + prefix.length + snippet.length);
      updateEditor(area.form);
    },
  };

  main.addEventListener('input', event => {
    const input = event.target;
    if (input.id === 'memo-search') { query = input.value; select(); }
    if (input.matches('[data-param]')) updateParams(input.closest('.memo-code'));
    if (input.form?.matches('.memo-editor')) updateEditor(input.form);
  });
  main.addEventListener('submit', event => {
    if (event.target.matches('.memo-editor')) { event.preventDefault(); actions['memo-toggle'](); }
  });
  function resize(divider, percent) {
    width = Math.min(55, Math.max(25, Math.round(percent)));
    get('.memo-workspace').style.setProperty('--list-width', width + '%');
    divider.setAttribute('aria-valuenow', width);
  }
  main.addEventListener('pointerdown', event => {
    if (!event.target.matches('.memo-divider') || event.button !== 0) return;
    const divider = event.target;
    const rect = divider.parentElement.getBoundingClientRect();
    divider.setPointerCapture(event.pointerId);
    divider.onpointermove = move => resize(divider, (move.clientX - rect.left) * 100 / rect.width);
    divider.onlostpointercapture = () => { divider.onpointermove = null; };
  });
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    const ctrl = event.ctrlKey || event.metaKey;
    if (dialog.open) {
      const form = dialog.querySelector('.memo-quick');
      if (form && ctrl && (key === 's' || key === 'enter')) { event.preventDefault(); form.requestSubmit(); }
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (event.altKey && !ctrl && key === 'n') { event.preventDefault(); quick(); return; }
    if (!get('.memo-workspace')) return;
    if (event.target.matches('.memo-divider') && ['arrowleft','arrowright'].includes(key)) {
      event.preventDefault();
      resize(event.target, width + (key === 'arrowleft' ? -2 : 2));
    }
    if (ctrl && key === 's') { event.preventDefault(); flush(); }
    if ((ctrl && key === 'enter') || (key === 'escape' && editing)) {
      event.preventDefault();
      actions['memo-toggle']();
    }
  });
  window.addEventListener('pagehide', () => { if (timer) flush(); });
  return {status, render, refresh, actions, flushPending: () => { if (timer) flush(); },
    search: (query, result) => sorted().filter(item => !item.deleted && matches(item, query))
      .map(item => result(titleOf(item), ['备忘录', ...item.tags].join(' · '), 'memo-result', item.id))};
}
