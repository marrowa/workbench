import {formatLogJson} from './json-format.js';
import {action, e, heading, icon} from './views.js';

export function createJsonState() {
  return {input: '', output: '', indent: '2', expand: true, status: '', kind: ''};
}

const SAMPLE = `[INFO] onMessage <= ${JSON.stringify({ok: true, body: JSON.stringify({device: 'demo-sensor', path: 'C:\\Logs\\gateway', note: '设备说："上线了"', values: [22.4, 51]})})}`;
const indentations = {'2': '  ', '4': '    ', tab: '\t'};

export function jsonPage(_state, {json}) {
  return `${heading('JSON 格式化', '格式化原始 JSON、转义字符串，或从日志中提取 JSON。', action('格式化', 'json-format', 'braces', {cls: 'primary'}))}
    <section class="json-workbench" aria-label="JSON 编辑器">
      <div class="json-settings"><div class="toolbar-group"><label class="json-setting">缩进 <select id="json-indent">${Object.entries({'2': '2 个空格', '4': '4 个空格', tab: 'Tab'}).map(([key, label]) => `<option value="${key}" ${json.indent === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="json-toggle"><input type="checkbox" id="json-expand" ${json.expand ? 'checked' : ''}>展开内嵌 JSON</label></div>
      <div class="toolbar-group">${action('加载示例', 'json-example', 'terminal')}${action('清空', 'json-clear', 'close')}</div></div>
      <div class="json-editors">
        <div class="json-editor"><div class="json-editor-head"><label for="json-input">输入</label><kbd>Ctrl + Enter</kbd></div><textarea class="mono json-edit-area" id="json-input" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="粘贴 JSON、转义字符串或应用日志…">${e(json.input)}</textarea><div class="json-editor-foot" id="json-input-count">${count(json.input)}</div></div>
        <div class="json-editor output"><div class="json-editor-head"><label for="json-output">结果</label>${action('复制结果', 'json-copy', 'copy', {attrs: json.output ? '' : 'disabled'})}</div><textarea class="mono json-edit-area" id="json-output" spellcheck="false" readonly placeholder="格式化结果将显示在这里">${e(json.output)}</textarea><div class="json-editor-foot" id="json-output-count">${count(json.output)}</div></div>
      </div>
      <p id="json-status" class="json-status ${e(json.kind)}" role="status">${e(json.status)}</p>
      <p class="json-private">${icon('terminal')}输入和结果在当前页面处理，刷新页面会清空内容。</p>
    </section>`;
}

function count(value) {
  return `${value ? value.split('\n').length.toLocaleString('zh-CN') : 0} 行 · ${value.length.toLocaleString('zh-CN')} 字符`;
}

function syncResult(json) {
  const output = document.querySelector('#json-output');
  output.value = json.output;
  document.querySelector('#json-output-count').textContent = count(json.output);
  document.querySelector('[data-action=json-copy]').disabled = !json.output;
  syncStatus(json);
}

function syncStatus(json) {
  const status = document.querySelector('#json-status');
  status.textContent = json.status;
  status.className = `json-status ${json.kind}`;
}

export function formatJsonInput(json) {
  try {
    const result = formatLogJson(json.input, {indent: indentations[json.indent], expand: json.expand});
    const details = [result.mode === 'log' ? `从日志中提取 ${result.records} 段 JSON，已省略前后缀` : result.mode === 'lines' ? `已将 ${result.records} 条 JSON 记录合并为数组` : '格式化成功'];
    if (result.layers) details.push(`解开 ${result.layers} 层外部转义或引号`);
    if (result.expanded) details.push(`展开 ${result.expanded} 个内嵌 JSON 字符串`);
    if (result.removedCommas) details.push(`移除 ${result.removedCommas} 个末尾逗号`);
    Object.assign(json, {output: result.output, status: `${details.join('，')}。`, kind: 'success'});
  } catch (error) {
    Object.assign(json, {output: '', status: error.message, kind: 'error'});
  }
  syncResult(json);
}

export function onJsonInput(json, input) {
  json.input = input.value;
  document.querySelector('#json-input-count').textContent = count(json.input);
  if (json.status) {
    json.status = json.output ? '输入已更改，重新格式化以更新结果。' : '';
    json.kind = '';
    syncStatus(json);
  }
}

export function fillJson(json, example = false) {
  const input = document.querySelector('#json-input');
  input.value = example ? SAMPLE : '';
  onJsonInput(json, input);
  if (example) formatJsonInput(json);
  else {
    Object.assign(json, {output: '', status: '', kind: ''});
    syncResult(json);
  }
  input.focus();
}

export async function copyJson(json, toast) {
  if (!json.output) return;
  try {
    await navigator.clipboard.writeText(json.output);
    toast('已复制格式化结果');
  } catch {
    const output = document.querySelector('#json-output');
    if (!output) return;
    output.focus();
    output.select();
    toast('已选中结果，按 Ctrl + C 复制。');
  }
}
