import {formatLogJson} from './json-format.js';
import {action, heading, icon, iconButton} from './views.js';

const SAMPLE = `[INFO] onMessage <= ${JSON.stringify({ok: true, body: JSON.stringify({device: 'demo-sensor', path: 'C:\\Logs\\gateway', note: '设备说："上线了"', values: [22.4, 51]})})}`;
const indentations = {'2': '  ', '4': '    ', tab: '\t'};
const paneMinimum = {width: 264, height: 242};
const gutter = 10;
const twoColumnWidth = 2 * paneMinimum.width + gutter + 24;

const command = (label, name, glyph, options) => action(label, name, glyph, options).replace('data-action', 'data-json-action');
const iconCommand = (label, name, glyph, options) => iconButton(label, name, glyph, options).replace('data-action', 'data-json-action');

function count(value) {
  return `${value ? value.split('\n').length.toLocaleString('zh-CN') : 0} 行 · ${value.length.toLocaleString('zh-CN')} 字符`;
}

function formatMessage(result) {
  const details = [result.mode === 'log' ? `从日志提取 ${result.records} 段 JSON` : result.mode === 'lines' ? `将 ${result.records} 条 JSON 合并为数组` : '格式化成功'];
  if (result.layers) details.push(`解开 ${result.layers} 层转义或引号`);
  if (result.expanded) details.push(`展开 ${result.expanded} 个内嵌 JSON`);
  if (result.removedCommas) details.push(`移除 ${result.removedCommas} 个末尾逗号`);
  return `${details.join('，')}。`;
}

export class WorkbenchJson extends HTMLElement {
  #nextNumber = 1;
  #drag = null;
  #defaultSplit;
  #resizeObserver = new ResizeObserver(() => this.#adaptDefaultSplit());

  constructor() {
    super();
    this.addEventListener('click', event => this.#command(event));
    this.addEventListener('input', event => {
      if (event.target.matches('.json-edit-area')) this.#feedback(event.target.closest('.json-pane'));
    });
    this.addEventListener('keydown', event => this.#keyboard(event));
    this.addEventListener('pointerdown', event => this.#startResize(event));
    this.addEventListener('pointermove', event => this.#moveDivider(event));
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.addEventListener(name, event => {
        if (event.pointerId === this.#drag?.pointer) this.#stopResize();
      });
    }
  }

  connectedCallback() {
    if (!this.firstElementChild) {
      this.innerHTML = `${heading('JSON 格式化', '在各窗格粘贴 JSON 或日志。用「左右」或「上下」拆分，拖动分隔条调整大小。')}
        <section class="json-workbench" aria-label="JSON 窗格">
          <div class="json-workspace"><div class="json-layout"></div></div>
          <p class="json-private">${icon('terminal')}内容在当前页面处理，刷新后会清空。</p>
        </section>`;
      const first = this.#newPane();
      this.querySelector('.json-layout').append(first);
      this.#defaultSplit = this.#split(first, this.#defaultAxis(), false);
    }
    if (this.#defaultSplit) this.#resizeObserver.observe(this);
  }

  disconnectedCallback() {
    this.#resizeObserver.disconnect();
    this.#stopResize();
  }

  #defaultAxis() {
    return this.clientWidth >= twoColumnWidth ? 'columns' : 'rows';
  }

  #setAxis(split, axis) {
    split.dataset.axis = axis;
    const divider = split.children[1];
    divider.setAttribute('aria-label', axis === 'columns' ? '调整左右窗格宽度' : '调整上下窗格高度');
    divider.setAttribute('aria-orientation', axis === 'columns' ? 'vertical' : 'horizontal');
  }

  #adaptDefaultSplit() {
    const axis = this.#defaultAxis();
    if (!this.#defaultSplit || this.#defaultSplit.dataset.axis === axis) return;
    this.#stopResize();
    this.#setAxis(this.#defaultSplit, axis);
    this.#updateLayout();
  }

  #keepSplitDirection() {
    this.#defaultSplit = null;
    this.#resizeObserver.disconnect();
  }

  #newPane() {
    const number = this.#nextNumber++;
    const pane = document.createElement('section');
    pane.className = 'json-pane';
    pane.setAttribute('aria-labelledby', `json-title-${number}`);
    pane.innerHTML = `<header class="json-titlebar">
        <h2 id="json-title-${number}">${icon('braces')} JSON ${number}</h2>
        <div class="json-window-controls">
          ${command('左右', 'split-columns', '', {attrs: 'aria-label="左右拆分" title="在右侧新建窗格"'})}
          ${command('上下', 'split-rows', '', {attrs: 'aria-label="上下拆分" title="在下方新建窗格"'})}
          ${iconCommand('关闭窗格', 'close', 'close', {cls: 'subtle compact'})}
        </div>
      </header>
      <div class="json-tools">
        ${command('格式化', 'format', '', {cls: 'primary json-format', attrs: 'title="格式化当前窗格（Ctrl / Cmd + Enter）"'})}
        <label class="json-setting"><span>缩进</span><select data-json-indent><option value="2">2 空格</option><option value="4">4 空格</option><option value="tab">Tab</option></select></label>
        <label class="json-toggle"><input type="checkbox" data-json-expand checked>展开内嵌 JSON</label>
        <details class="json-more"><summary class="icon-button subtle compact" aria-label="更多操作" title="更多操作">${icon('more')}</summary><div class="json-more-menu">
          ${command('复制内容', 'copy', 'copy', {attrs: 'disabled'})}
          ${command('加载示例', 'example', 'terminal')}
          ${command('清空', 'clear', 'trash', {attrs: 'disabled'})}
        </div></details>
      </div>
      <textarea class="mono json-edit-area" aria-labelledby="json-title-${number}" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" placeholder="粘贴 JSON、转义字符串或日志…"></textarea>
      <footer class="json-editor-foot"><span data-json-count>${count('')}</span><p class="json-status" role="status"></p></footer>`;
    return pane;
  }

  #split(pane, axis, focus = true) {
    const split = document.createElement('div');
    split.className = 'json-split';
    const divider = document.createElement('div');
    divider.className = 'json-divider';
    divider.tabIndex = 0;
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-valuemin', '0');
    divider.setAttribute('aria-valuemax', '100');
    divider.setAttribute('aria-valuenow', '50');
    const added = this.#newPane();
    pane.replaceWith(split);
    split.append(pane, divider, added);
    this.#setAxis(split, axis);
    this.#updateLayout();
    if (focus) {
      this.#keepSplitDirection();
      added.querySelector('textarea').focus();
    }
    return split;
  }

  #close(pane) {
    const parent = pane.parentElement;
    if (!parent.matches('.json-split')) return;
    if (pane.querySelector('textarea').value && !window.confirm('关闭后会清空此窗格的内容。确定关闭吗？')) return;
    this.#keepSplitDirection();
    const sibling = parent.firstElementChild === pane ? parent.lastElementChild : parent.firstElementChild;
    parent.replaceWith(sibling);
    this.#updateLayout();
    sibling.querySelector('textarea').focus({preventScroll: true});
  }

  #minSize(node) {
    const axis = node.dataset.axis;
    if (!axis) return paneMinimum;
    const first = this.#minSize(node.firstElementChild);
    const second = this.#minSize(node.lastElementChild);
    const size = axis === 'columns' ? 'width' : 'height';
    node.style.setProperty('--first-min', `${first[size]}px`);
    node.style.setProperty('--second-min', `${second[size]}px`);
    return axis === 'columns'
      ? {width: first.width + second.width + gutter, height: Math.max(first.height, second.height)}
      : {width: Math.max(first.width, second.width), height: first.height + second.height + gutter};
  }

  #updateLayout() {
    const layout = this.querySelector('.json-layout');
    const {width, height} = this.#minSize(layout.firstElementChild);
    layout.style.minWidth = `${width}px`;
    layout.style.minHeight = `${height}px`;
    for (const close of this.querySelectorAll('[data-json-action=close]')) close.hidden = !layout.firstElementChild.matches('.json-split');
  }

  #feedback(pane, message = '', kind = '') {
    const value = pane.querySelector('textarea').value;
    pane.querySelector('[data-json-count]').textContent = count(value);
    pane.querySelector('[data-json-action=copy]').disabled = !value;
    pane.querySelector('[data-json-action=clear]').disabled = !value;
    const status = pane.querySelector('.json-status');
    status.textContent = message;
    status.className = `json-status ${kind}`;
    pane.querySelector('textarea').setAttribute('aria-invalid', String(kind === 'error'));
  }

  #format(pane) {
    const editor = pane.querySelector('textarea');
    try {
      const result = formatLogJson(editor.value, {
        indent: indentations[pane.querySelector('[data-json-indent]').value],
        expand: pane.querySelector('[data-json-expand]').checked,
      });
      const from = editor.selectionStart;
      const to = editor.selectionEnd;
      editor.value = result.output;
      editor.setSelectionRange(from, to);
      this.#feedback(pane, formatMessage(result), 'success');
    } catch (error) {
      this.#feedback(pane, error.message, 'error');
    }
  }

  async #copy(pane) {
    const editor = pane.querySelector('textarea');
    try {
      await navigator.clipboard.writeText(editor.value);
      this.#feedback(pane, '已复制此窗格的内容。', 'success');
    } catch {
      editor.focus();
      editor.select();
      this.#feedback(pane, '内容已选中，可用复制快捷键。');
    }
  }

  #command(event) {
    const target = event.target.closest('[data-json-action]');
    const menu = event.target.closest('.json-more');
    for (const opened of this.querySelectorAll('.json-more[open]')) {
      if (opened !== menu || target) opened.open = false;
    }
    if (!target || target.disabled) return;
    const pane = target.closest('.json-pane');
    switch (target.dataset.jsonAction) {
      case 'split-columns': this.#split(pane, 'columns'); break;
      case 'split-rows': this.#split(pane, 'rows'); break;
      case 'close': this.#close(pane); break;
      case 'format': this.#format(pane); break;
      case 'copy': void this.#copy(pane); break;
      case 'example':
        pane.querySelector('textarea').value = SAMPLE;
        this.#format(pane);
        pane.querySelector('textarea').focus();
        break;
      case 'clear':
        pane.querySelector('textarea').value = '';
        this.#feedback(pane);
        pane.querySelector('textarea').focus();
        break;
    }
  }

  #resize(divider, pixels) {
    const split = divider.parentElement;
    const size = split.dataset.axis === 'columns' ? 'width' : 'height';
    const available = split.getBoundingClientRect()[size] - gutter;
    const min = parseFloat(split.style.getPropertyValue('--first-min'));
    const max = available - parseFloat(split.style.getPropertyValue('--second-min'));
    if (max <= min) return;
    const ratio = Math.min(max, Math.max(min, pixels)) / available;
    split.style.setProperty('--first-share', `${ratio}fr`);
    split.style.setProperty('--second-share', `${1 - ratio}fr`);
    divider.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  }

  #startResize(event) {
    const divider = event.target.closest('.json-divider');
    if (!divider || event.button !== 0 || this.#drag) return;
    const columns = divider.parentElement.dataset.axis === 'columns';
    const axis = columns ? 'clientX' : 'clientY';
    const edge = columns ? 'left' : 'top';
    this.#drag = {divider, axis, edge, pointer: event.pointerId, offset: event[axis] - divider.getBoundingClientRect()[edge]};
    divider.focus({preventScroll: true});
    divider.setPointerCapture(event.pointerId);
    divider.classList.add('resizing');
    event.preventDefault();
  }

  #moveDivider(event) {
    if (!this.#drag || event.pointerId !== this.#drag.pointer) return;
    const {divider, axis, edge, offset} = this.#drag;
    this.#resize(divider, event[axis] - divider.parentElement.getBoundingClientRect()[edge] - offset);
  }

  #stopResize() {
    if (!this.#drag) return;
    const {divider, pointer} = this.#drag;
    this.#drag = null;
    divider.classList.remove('resizing');
    if (divider.hasPointerCapture(pointer)) divider.releasePointerCapture(pointer);
  }

  #keyboard(event) {
    const target = event.target;
    if (target.matches('.json-edit-area') && (event.ctrlKey || event.metaKey) && !event.isComposing && event.key === 'Enter') {
      this.#format(target.closest('.json-pane'));
      event.preventDefault();
      return;
    }
    if (!target.matches('.json-divider')) return;
    const split = target.parentElement;
    const columns = split.dataset.axis === 'columns';
    const size = columns ? 'width' : 'height';
    const current = split.firstElementChild.getBoundingClientRect()[size];
    const step = event.shiftKey ? 48 : 16;
    if (event.key === 'Home') this.#resize(target, 0);
    else if (event.key === 'End') this.#resize(target, split.getBoundingClientRect()[size]);
    else if (event.key === (columns ? 'ArrowLeft' : 'ArrowUp')) this.#resize(target, current - step);
    else if (event.key === (columns ? 'ArrowRight' : 'ArrowDown')) this.#resize(target, current + step);
    else return;
    event.preventDefault();
  }
}

customElements.define('workbench-json', WorkbenchJson);
