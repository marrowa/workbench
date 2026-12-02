import {action, e, icon, iconButton} from './views.js';
import {addBook, deleteBook, getBookFile, listBooks, updateBook} from './book-store.js';
import {bookAccept, bookFormats, bookStates, checkBookFile, displayPercent, formatSize, newBook, sortBooks} from './book-formats.js';
import {createReader} from './book-reader.js';

const readerSettings = 'dev-workbench.reader-settings';
const themes = {paper: '米白', light: '纯白', dark: '深色'};
const encodings = {auto: '自动识别', 'utf-8': 'UTF-8', gb18030: 'GB18030 / GBK', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE'};

const options = (values, selected) => Object.entries(values).map(([key, label]) => `<option value="${e(key)}"${String(selected) === key ? ' selected' : ''}>${e(label)}</option>`).join('');
const button = (text, name, glyph, attrs = {}) => action(text, `shelf-${name}`, glyph, attrs).replace('data-action', 'data-shelf-action');
const iconAction = (text, name, glyph, attrs = {}) => iconButton(text, `shelf-${name}`, glyph, attrs).replace('data-action', 'data-shelf-action');

function loadSettings() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(readerSettings)); } catch { /* Use defaults in a fresh session. */ }
  return {
    theme: Object.hasOwn(themes, saved?.theme) ? saved.theme : 'paper',
    size: [16, 18, 20, 22, 24, 28, 32].includes(saved?.size) ? saved.size : 18,
    zoom: [0.75, 1, 1.25, 1.5, 2].includes(saved?.zoom) ? saved.zoom : 1,
    encoding: Object.hasOwn(encodings, saved?.encoding) ? saved.encoding : 'auto',
    pdfMode: saved?.pdfMode === 'layout' ? 'layout' : 'text',
  };
}

function loadError(error) {
  if (error?.name === 'QuotaExceededError') return '浏览器剩余存储不足。';
  if (/drm|encrypt|kindle.*protected/i.test(error?.message)) return '文件有加密保护。请使用可直接阅读的无 DRM 版本。';
  if (/fetch|module|network|load failed/i.test(error?.message)) return '阅读组件加载失败，请检查网络连接后重试。';
  return error?.message || '文件无法读取。';
}

function setupDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

class WorkbenchBooks extends HTMLElement {
  #books = [];
  #covers = new Map();
  #query = '';
  #sort = 'recent';
  #filter = '';
  #loading = true;
  #importing = false;
  #settings = loadSettings();
  #abort = null;
  #session = null;
  #current = null;
  #position = 0;
  #pending = null;
  #timer = null;
  #readerStatus = '';
  #pane = null;
  #mini = null;
  #readerSize = null;

  connectedCallback() {
    this.renderShelf();
    this.addEventListener('click', this.#click);
    this.addEventListener('input', this.#input);
    this.addEventListener('change', this.#change);
    this.addEventListener('submit', this.#submit);
    this.addEventListener('keydown', this.#keyboard);
    window.addEventListener('pagehide', this.#flushProgress);
    void this.refresh();
  }

  disconnectedCallback() {
    this.removeEventListener('click', this.#click);
    this.removeEventListener('input', this.#input);
    this.removeEventListener('change', this.#change);
    this.removeEventListener('submit', this.#submit);
    this.removeEventListener('keydown', this.#keyboard);
    window.removeEventListener('pagehide', this.#flushProgress);
    this.closeReader();
    this.revokeCovers();
  }

  async refresh(message = '') {
    try {
      const books = await listBooks();
      if (!this.isConnected) return;
      this.#books = books;
      this.#loading = false;
      if (!this.#current) this.renderShelf(message);
    } catch (error) {
      this.#loading = false;
      if (this.isConnected && !this.#current) this.renderShelf(`书库无法读取。${loadError(error)}`);
    }
  }

  renderShelf(message = '') {
    this.revokeCovers();
    const recent = [...this.#books].sort((a, b) => b.lastRead - a.lastRead).find(book => book.lastRead && (book.format !== 'kfx' || book.readingFormat));
    const resume = recent ? `<section class="shelf-resume" aria-label="上次阅读"><div><span>上次阅读 · ${displayPercent(recent.progress)}%</span><h2>${e(recent.title)}</h2></div>${button('继续阅读', 'open', null, {key: recent.id})}</section>` : '';
    this.innerHTML = `<section class="shelf-page"><div class="shelf-heading"><h1>书库</h1>${button('导入电子书', 'pick', 'plus', {cls: 'shelf-primary'})}</div>
      ${resume}
      <div class="shelf-collection-heading"><h2>我的藏书</h2><span id="shelf-count">${this.#books.length} 本</span></div>
      <div class="shelf-toolbar"><label class="shelf-search">${icon('search')}<input id="shelf-search" value="${e(this.#query)}" type="search" placeholder="搜索书名、作者或格式" aria-label="搜索书库"></label>
      <label class="shelf-select"><span>状态</span><select id="shelf-status">${options({'': '全部', ...bookStates}, this.#filter)}</select></label><label class="shelf-select"><span>排序</span><select id="shelf-sort">${options({recent: '最近阅读', added: '最近导入', title: '书名'}, this.#sort)}</select></label></div>
      <p class="shelf-message" role="status">${e(message)}</p><div class="shelf-cards"></div>
      <input type="file" data-shelf-files multiple accept="${bookAccept}" hidden><dialog class="shelf-dialog" aria-labelledby="shelf-dialog-title"></dialog></section>`;
    this.renderCards();
  }

  renderCards() {
    const list = this.querySelector('.shelf-cards');
    if (!list) return;
    const filtered = sortBooks(this.#books, this.#sort, this.#query, this.#filter);
    this.querySelector('#shelf-count').textContent = `${filtered.length} 本`;
    list.innerHTML = filtered.map(book => `<article class="shelf-card"><button type="button" class="shelf-open" data-shelf-action="shelf-open" data-id="${book.id}" aria-label="${e(`打开 ${book.title}`)}">${this.cover(book)}<span class="shelf-card-title">${e(book.title)}</span><span class="shelf-card-author">${e(book.author || bookFormats[book.format])}</span></button>
      <div class="shelf-card-extra"><span>${book.format === 'kfx' && !book.readingFormat ? '待添加阅读版' : `${bookStates[book.state]}${book.progress ? ` · ${displayPercent(book.progress)}%` : ''}`}</span><div class="shelf-card-actions">${iconAction(`管理 ${book.title}`, 'detail', 'more', {key: book.id, cls: 'subtle compact'})}${iconAction(`删除 ${book.title}`, 'confirm-delete', 'trash', {key: book.id, cls: 'subtle compact shelf-delete'})}</div></div></article>`).join('');
    if (!filtered.length) list.innerHTML = `<div class="shelf-empty"><strong>${this.#loading ? '正在加载书库' : this.#books.length ? '没有匹配的书籍' : '还没有导入书籍'}</strong>${!this.#loading && !this.#books.length ? '<p>支持导入 EPUB、PDF、MOBI、AZW3、KFX 和 TXT。</p>' : ''}</div>`;
  }

  cover(book) {
    let url = this.#covers.get(book.id);
    if (book.cover && !url) {
      url = URL.createObjectURL(book.cover);
      this.#covers.set(book.id, url);
    }
    return `<span class="shelf-cover" aria-hidden="true">${url ? `<img src="${e(url)}" alt="" loading="lazy">` : `<span class="shelf-cover-label">${bookFormats[book.format]}</span><span class="shelf-cover-title">${e(book.title)}</span>`}</span>`;
  }

  revokeCovers() {
    this.#covers.forEach(url => URL.revokeObjectURL(url));
    this.#covers.clear();
  }

  message(text) {
    const node = this.querySelector('.shelf-message');
    if (node) node.textContent = text;
  }

  async importBooks(files) {
    if (!files.length || this.#importing) return;
    this.#importing = true;
    this.message(`正在导入 ${files.length} 个文件…`);
    const issues = [];
    let added = 0;
    let duplicates = 0;
    try {
      const signatures = new Set((await listBooks()).map(book => `${book.filename}\0${book.size}\0${book.modified}`));
      for (const file of files) {
        try {
          if (file.size > 300 * 1024 ** 2) throw new Error('单个文件最多 300 MB。');
          const format = await checkBookFile(file);
          const signature = `${file.name}\0${file.size}\0${file.lastModified}`;
          if (signatures.has(signature)) { duplicates += 1; continue; }
          await addBook(newBook(file, format, crypto.randomUUID()), file);
          signatures.add(signature);
          added += 1;
        } catch (error) { issues.push(`${file.name}：${loadError(error)}`); }
      }
      await this.refresh([`已导入 ${added} 本。`, duplicates ? `跳过 ${duplicates} 本重复书籍。` : '', ...issues.slice(0, 3), issues.length > 3 ? `另有 ${issues.length - 3} 个文件导入失败。` : ''].filter(Boolean).join(' '));
    } catch (error) { this.message(loadError(error)); }
    finally { this.#importing = false; }
  }

  dialog(title, content) {
    const modal = this.querySelector('.shelf-dialog');
    modal.innerHTML = `<header class="dialog-head"><h2 id="shelf-dialog-title">${e(title)}</h2>${iconAction('关闭', 'dismiss', 'close', {cls: 'subtle'})}</header><div class="dialog-body">${content}</div>`;
    if (!modal.open) modal.showModal();
  }

  detail(book) {
    const readingVersion = book.readingFormat ? ` · 阅读版 ${bookFormats[book.readingFormat]}` : '';
    const kfx = book.format === 'kfx' ? `<p class="shelf-kfx-help">KFX 原件已保存。为这条书目添加同一本书的 EPUB 或 PDF，即可在工作台中阅读。</p><form class="dialog-form shelf-convert-form" data-form="converted" data-id="${book.id}"><label class="field"><span>添加可阅读的 EPUB 或 PDF</span><input type="file" name="file" accept=".epub,.pdf" required></label><div><button type="submit" class="button">保存阅读版</button></div><p class="form-error" role="alert" hidden></p></form>` : '';
    this.dialog('书籍详情', `<p>${e(bookFormats[book.format] + readingVersion)} · ${formatSize(book.size)} · ${displayPercent(book.progress)}% 已读</p><form class="dialog-form shelf-edit-form" data-form="edit" data-id="${book.id}"><label class="field"><span>书名</span><input name="title" required maxlength="300" value="${e(book.title)}"></label><div class="field-grid"><label class="field"><span>作者</span><input name="author" maxlength="300" value="${e(book.author)}"></label><label class="field"><span>阅读状态</span><select name="state">${options(bookStates, book.state)}</select></label></div><p class="form-error" role="alert" hidden></p><div class="dialog-actions">${button('下载原件', 'download', 'folder', {key: book.id, cls: 'left'})}${button('删除', 'confirm-delete', 'trash', {key: book.id, cls: 'plain-danger'})}<button type="submit" class="button primary">保存修改</button></div></form>${kfx}`);
  }

  receive(form, text) {
    const feedback = form.querySelector('.form-error');
    if (feedback) { feedback.hidden = !text; feedback.textContent = text; }
  }

  #submit = async event => {
    const form = event.target;
    if (!form.dataset.form) return;
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    const values = new FormData(form);
    const key = form.dataset.id;
    this.receive(form, '');
    try {
      if (form.dataset.form === 'edit') {
        const title = values.get('title').trim();
        if (!title) throw new Error('请输入书名。');
        const state = values.get('state');
        const changes = {title, author: values.get('author').trim(), state, edited: true};
        if (state === 'finished') changes.progress = 1;
        await updateBook(key, changes);
        this.querySelector('.shelf-dialog')?.close();
        await this.refresh('已保存书籍信息。');
      } else if (form.dataset.form === 'converted') {
        const file = values.get('file');
        if (!file?.size || file.size > 300 * 1024 ** 2) throw new Error('请选择不超过 300 MB 的阅读版本。');
        const format = await checkBookFile(file);
        if (format !== 'epub' && format !== 'pdf') throw new Error('请选择 EPUB 或 PDF。');
        await updateBook(key, {readingFormat: format, readingFilename: file.name, location: null, progress: 0, state: 'unread', lastRead: 0}, file);
        this.querySelector('.shelf-dialog')?.close();
        await this.refresh('已添加可阅读版本。');
      } else if (form.dataset.form === 'delete') {
        await deleteBook(key);
        this.querySelector('.shelf-dialog')?.close();
        await this.refresh('已删除书籍。');
      }
    } catch (error) { this.receive(form, loadError(error)); }
    finally { submit.disabled = false; }
  };

  #click = async event => {
    const clicked = event.target.closest('[data-shelf-action]');
    if (!clicked || (!this.contains(clicked) && !this.#pane?.contains(clicked))) return;
    const name = clicked.dataset.shelfAction;
    const book = this.#books.find(item => item.id === clicked.dataset.id);
    try {
      if (name === 'shelf-pick') this.querySelector('[data-shelf-files]').click();
      if (name === 'shelf-open' && book) await this.open(book);
      if (name === 'shelf-detail' && book) this.detail(book);
      if (name === 'shelf-dismiss') this.querySelector('.shelf-dialog')?.close();
      if (name === 'shelf-download' && book) {
        const blob = await getBookFile(book.id);
        if (!blob) throw new Error('原文件已不可用。');
        setupDownload(blob, book.filename);
      }
      if (name === 'shelf-confirm-delete' && book) this.dialog('删除书籍', `<p>从当前书库删除《${e(book.title)}》和这本书的阅读进度？</p><form class="dialog-form" data-form="delete" data-id="${book.id}"><p class="form-error" role="alert" hidden></p><div class="dialog-actions">${button('取消', 'dismiss', null, {attrs: 'autofocus'})}<button type="submit" class="button danger">删除书籍</button></div></form>`);
      if (name === 'shelf-back') { this.closeReader(); await this.refresh(); }
      if (name === 'shelf-mini') await this.openMini();
      if (name === 'shelf-dock') this.#mini?.close();
      if (name === 'shelf-prev') await this.turn(-1);
      if (name === 'shelf-next') await this.turn(1);
      if (name === 'shelf-page-prev') await this.turnPage(-1);
      if (name === 'shelf-page-next') await this.turnPage(1);
      if (name === 'shelf-recognize') await this.#session?.recognize?.();
      if (name === 'shelf-toc') {
        const item = this.#session?.toc[Number(clicked.dataset.id)];
        if (item) await this.#session.follow(item.href);
        const outline = this.#pane?.querySelector('.reader-outline');
        if (outline) outline.open = false;
      }
    } catch (error) { this.reportError(error); }
  };

  #input = event => {
    if (event.target.id !== 'shelf-search') return;
    this.#query = event.target.value;
    this.renderCards();
  };

  #change = async event => {
    const input = event.target;
    try {
      if (input.matches('[data-shelf-files]')) {
        const files = [...input.files];
        input.value = '';
        await this.importBooks(files);
      }
      if (input.id === 'shelf-status') { this.#filter = input.value; this.renderCards(); }
      if (input.id === 'shelf-sort') { this.#sort = input.value; this.renderCards(); }
      if (input.id === 'reader-goto') await this.jump(Number(input.value) - 1);
      if (input.dataset.readerSetting) {
        const key = input.dataset.readerSetting;
        this.#settings = {...this.#settings, [key]: ['size', 'zoom'].includes(key) ? Number(input.value) : input.value};
        const pane = this.#pane;
        pane.dataset.theme = this.#settings.theme;
        if (key === 'pdfMode') pane.dataset.pdfMode = this.#settings.pdfMode;
        try { localStorage.setItem(readerSettings, JSON.stringify(this.#settings)); } catch { /* The settings still apply in this session. */ }
        await this.#session?.style(this.#settings);
      }
    } catch (error) { this.reportError(error); }
  };

  renderReader(book, format) {
    const pdf = format === 'pdf';
    const pref = `<label class="reader-select"><span>主题</span><select data-reader-setting="theme">${options(themes, this.#settings.theme)}</select></label>`;
    const font = `<label class="reader-select${pdf ? ' pdf-control pdf-text-only' : ''}"><span>字号</span><select data-reader-setting="size">${options({16: '16 px', 18: '18 px', 20: '20 px', 22: '22 px', 24: '24 px', 28: '28 px', 32: '32 px'}, this.#settings.size)}</select></label>`;
    const pdfView = pdf ? `<label class="reader-select pdf-control"><span>视图</span><select data-reader-setting="pdfMode">${options({text: '文本', layout: '原页'}, this.#settings.pdfMode)}</select></label><label class="reader-select pdf-control pdf-layout-only"><span>缩放</span><select data-reader-setting="zoom">${options({0.75: '75%', 1: '100%', 1.25: '125%', 1.5: '150%', 2: '200%'}, this.#settings.zoom)}</select></label>` : '';
    const encoding = format === 'txt' ? `<label class="reader-select"><span>编码</span><select data-reader-setting="encoding">${options(encodings, this.#settings.encoding)}</select></label>` : '';
    const recognize = pdf ? button('识别本页', 'recognize', null, {cls: 'pdf-control pdf-text-only', attrs: 'disabled'}) : '';
    this.innerHTML = `<article class="reading-pane" data-theme="${e(this.#settings.theme)}"${pdf ? ` data-pdf-mode="${e(this.#settings.pdfMode)}"` : ''}><header class="reader-header">${button('返回书库', 'back', 'left', {cls: 'reader-back'})}<div class="reader-heading"><h1>${e(book.title)}</h1><p>${e(book.author || bookFormats[format])}</p></div>${button('阅读小窗', 'mini', null, {cls: 'reader-mini-open', attrs: 'disabled'})}${button('返回网页', 'dock', null, {cls: 'reader-mini-dock', attrs: 'hidden'})}<details class="reader-outline" hidden><summary>${icon('list')}目录</summary><div class="reader-toc-list"></div></details><div class="reader-preferences">${pref}${pdfView}${font}${encoding}${recognize}</div></header>
      <div class="reader-body">${iconAction('左侧翻页：上一页', 'page-prev', 'left', {cls: 'reader-edge', attrs: 'disabled'})}<div class="reader-stage" aria-label="书籍正文"><p class="reader-loading" role="status">正在打开书籍…</p></div>${iconAction('右侧翻页：下一页', 'page-next', 'right', {cls: 'reader-edge', attrs: 'disabled'})}</div>
      <footer class="reader-footer"><div class="reader-paging">${button('上一节', 'prev', 'left', {attrs: 'disabled'})}${button('下一节', 'next', 'right', {attrs: 'disabled'})}</div><div class="reader-tracker"><progress value="0" max="1" aria-label="阅读进度"></progress><span class="reader-fraction">0%</span></div><label class="reader-jump"><span>${pdf ? '页' : '节'}</span><input type="number" id="reader-goto" min="1" aria-label="跳到页或章节" disabled><span class="reader-total"></span></label></footer><p class="reader-message" role="status" hidden></p></article>`;
  }

  async open(book) {
    if (book.format === 'kfx' && !book.readingFormat) { this.detail(book); return; }
    this.closeReader();
    this.revokeCovers();
    const abort = new AbortController();
    this.#abort = abort;
    this.#current = book;
    this.#position = book.location?.index || 0;
    const format = book.readingFormat || book.format;
    this.renderReader(book, format);
    const pane = this.#pane = this.querySelector('.reading-pane');
    const stage = pane.querySelector('.reader-stage');
    this.#readerSize = new ResizeObserver(() => this.readerControls());
    this.#readerSize.observe(stage);
    pane.querySelector('button').focus({preventScroll: true});
    try {
      const blob = await getBookFile(book.id, Boolean(book.readingFormat));
      if (abort.signal.aborted) return;
      if (!blob) throw new Error('文件已不可用，请重新导入。');
      const file = blob instanceof File ? blob : new File([blob], book.readingFilename || book.filename);
      this.#session = createReader(file, format, stage, {
        settings: this.#settings,
        position: values => { if (!abort.signal.aborted) this.track(values); },
        metadata: meta => { if (!abort.signal.aborted) void this.applyMetadata(meta, book); },
        keyboard: this.#keyboard,
        error: error => { if (!abort.signal.aborted) this.reportError(error); },
        layout: status => {
          if (abort.signal.aborted) return;
          if (status !== undefined) this.readerMessage(status);
          this.readerControls(true);
        },
        status: message => { if (!abort.signal.aborted) this.readerMessage(message); },
      }, abort.signal);
      await this.#session.start(book.location);
      if (!abort.signal.aborted) {
        this.readerControls(true);
        if (this.#session.kind === 'native-pdf') {
          this.track({index: book.location?.index || 0, fraction: 0, progress: book.progress});
        }
        pane.querySelector('.reader-mini-open').disabled = false;
      }
    } catch (error) {
      if (!abort.signal.aborted) {
        const placeholder = document.createElement('p');
        placeholder.className = 'reader-loading';
        placeholder.textContent = `这本书无法打开。${loadError(error)}`;
        stage.replaceChildren(placeholder);
      }
    }
  }

  async applyMetadata({title, author, cover}, book) {
    const changes = {};
    if (title && !book.edited) changes.title = title.slice(0, 300);
    if (author && !book.edited) changes.author = author.slice(0, 300);
    if (cover && !book.cover) changes.cover = cover;
    if (!Object.keys(changes).length) return;
    try {
      await updateBook(book.id, changes);
      if (this.#current?.id === book.id) {
        Object.assign(this.#current, changes);
        this.#pane.querySelector('.reader-heading h1').textContent = this.#current.title;
        this.#pane.querySelector('.reader-heading p').textContent = this.#current.author || bookFormats[book.readingFormat || book.format];
      }
    } catch { /* Keep the reading session usable when cover storage is full. */ }
  }

  track(values) {
    this.#position = values.index;
    const book = this.#current;
    const changes = {location: {index: values.index, fraction: values.fraction}, progress: book.state === 'finished' ? 1 : values.progress, lastRead: Date.now(), state: book.state === 'unread' ? 'reading' : book.state};
    Object.assign(book, changes);
    this.#pending = {id: book.id, changes};
    this.readerControls();
    clearTimeout(this.#timer);
    this.#timer = setTimeout(this.#flushProgress, 320);
  }

  #flushProgress = () => {
    clearTimeout(this.#timer);
    if (!this.#pending) return;
    const {id, changes} = this.#pending;
    this.#pending = null;
    void updateBook(id, changes).catch(error => this.reportError(error));
  };

  readerControls(build = false) {
    if (!this.#session || !this.#current) return;
    const pane = this.#pane;
    const count = this.#session.count;
    const page = this.#session.kind === 'pdf';
    const previous = pane.querySelector('[data-shelf-action=shelf-prev]');
    const next = pane.querySelector('[data-shelf-action=shelf-next]');
    previous.disabled = !count || this.#position <= 0;
    next.disabled = !count || this.#position >= count - 1;
    const scroll = this.chapterScroll();
    pane.querySelector('[data-shelf-action=shelf-page-prev]').disabled = previous.disabled && !this.canScrollPage(scroll, -1);
    pane.querySelector('[data-shelf-action=shelf-page-next]').disabled = next.disabled && !this.canScrollPage(scroll, 1);
    const ocr = pane.querySelector('[data-shelf-action=shelf-recognize]');
    if (ocr) {
      ocr.disabled = !page || !count || this.#session.recognizing === true;
      pane.dataset.pdfMode = page ? this.#settings.pdfMode : 'native';
    }
    if (build) {
      previous.innerHTML = `${icon('left')}${page ? '上一页' : '上一节'}`;
      next.innerHTML = `${icon('right')}${page ? '下一页' : '下一节'}`;
      const toc = this.#session.toc;
      pane.querySelector('.reader-outline').hidden = !toc.length;
      pane.querySelector('.reader-toc-list').innerHTML = toc.map(({label, level}, index) => `<button type="button" data-shelf-action="shelf-toc" data-id="${index}" style="--depth:${level}">${e(label)}</button>`).join('');
      this.readerMessage(this.#readerStatus);
    }
    const jump = pane.querySelector('#reader-goto');
    jump.disabled = !count;
    jump.max = count;
    if (pane.ownerDocument.activeElement !== jump) jump.value = count ? this.#position + 1 : '';
    pane.querySelector('.reader-total').textContent = count ? `/ ${count}` : '';
    pane.querySelector('progress').value = this.#current.progress;
    pane.querySelector('.reader-fraction').textContent = `${displayPercent(this.#current.progress)}%`;
  }

  readerMessage(text) {
    this.#readerStatus = text;
    const message = this.#pane?.querySelector('.reader-message');
    if (message) {
      message.hidden = !text;
      if (message.textContent !== text) message.textContent = text;
    }
  }

  async jump(index) {
    if (!this.#session?.count || !Number.isInteger(index)) return;
    await this.#session.jump(Math.max(0, Math.min(this.#session.count - 1, index)));
  }

  async turn(step) {
    const destination = this.#position + step;
    if (destination >= 0 && destination < (this.#session?.count || 0)) await this.jump(destination);
  }

  chapterScroll() {
    if (!this.#session?.count) return null;
    if (this.#session.kind === 'txt') return this.#pane.querySelector('.reader-scroll');
    if (this.#session.kind === 'chapter') return this.#pane.querySelector('.reader-book-frame')?.contentDocument?.scrollingElement;
    return null;
  }

  canScrollPage(scroll, step) {
    if (!scroll || !scroll.clientHeight) return false;
    return step < 0 ? scroll.scrollTop > 1 : scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > 1;
  }

  async turnPage(step) {
    if (!this.#session?.count) return;
    const scroll = this.chapterScroll();
    if (this.canScrollPage(scroll, step)) {
      scroll.scrollTop += step * Math.max(1, scroll.clientHeight - 32);
      return;
    }
    const destination = this.#position + step;
    if (destination >= 0 && destination < this.#session.count) {
      const reflow = this.#session.kind === 'txt' || this.#session.kind === 'chapter';
      await this.#session.jump(destination, reflow && step < 0 ? 1 : 0);
    }
  }

  async openMini() {
    const pane = this.#pane;
    const toggle = pane.querySelector('.reader-mini-open');
    if (this.#mini || toggle.disabled) return;
    toggle.disabled = true;
    let mini;
    try {
      mini = window.documentPictureInPicture
        ? await window.documentPictureInPicture.requestWindow({width: 460, height: 620})
        : window.open('', '_blank', 'popup,width=460,height=620');
      if (!mini) throw new Error('浏览器拦截了阅读小窗，请允许此站点打开弹窗后重试。');
      if (pane !== this.#pane || !this.isConnected) { mini.close(); return; }

      const doc = mini.document;
      doc.documentElement.lang = 'zh-CN';
      doc.title = '阅读小窗';
      doc.body.classList.add('reader-mini-window');
      for (const sheet of document.styleSheets) {
        const style = doc.createElement('style');
        style.textContent = Array.from(sheet.cssRules, rule => rule.cssText).join('\n');
        doc.head.append(style);
      }
      this.#mini = mini;
      mini.addEventListener('pagehide', () => this.dockReader(mini), {once: true});
      pane.addEventListener('click', this.#click);
      pane.addEventListener('change', this.#change);
      pane.addEventListener('keydown', this.#keyboard);
      pane.querySelector('.reader-outline').open = false;
      this.moveReader(doc.body);
      this.innerHTML = `<section class="shelf-page reader-mini-placeholder"><h1>正在小窗阅读</h1>${button('返回网页', 'dock')}</section>`;
      pane.querySelector('.reader-mini-dock').focus({preventScroll: true});
    } catch (error) {
      mini?.close();
      throw error;
    } finally {
      toggle.disabled = false;
    }
  }

  dockReader(mini) {
    if (mini !== this.#mini) return;
    this.#mini = null;
    const pane = this.#pane;
    pane.removeEventListener('click', this.#click);
    pane.removeEventListener('change', this.#change);
    pane.removeEventListener('keydown', this.#keyboard);
    if (!this.isConnected) return;
    this.moveReader(this);
    pane.querySelector('.reader-mini-open').focus({preventScroll: true});
  }

  moveReader(destination) {
    const pane = this.#pane;
    const scroll = pane.querySelector('.reader-scroll, .reader-pdf-scroll');
    const fraction = this.#current.location?.fraction || 0;
    destination.replaceChildren(pane);
    pane.querySelector('.reader-mini-dock').hidden = !this.#mini;
    if (scroll?.matches('.reader-pdf-scroll')) {
      void this.#session.jump(this.#position, fraction).catch(error => this.reportError(error));
    } else if (scroll) {
      scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) * fraction;
    }
    this.readerControls();
  }

  #keyboard = event => {
    if (!this.#session?.count || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target.closest?.('input,select,textarea,[contenteditable]')) return;
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    void this.turn(step).catch(error => this.reportError(error));
  };

  closeReader() {
    this.#flushProgress();
    this.#abort?.abort();
    this.#session?.close();
    const mini = this.#mini;
    this.#mini = null;
    this.#pane?.remove();
    mini?.close();
    this.#readerSize?.disconnect();
    this.#readerSize = null;
    this.#pane = null;
    this.#abort = null;
    this.#session = null;
    this.#current = null;
    this.#readerStatus = '';
  }

  reportError(error) {
    if (!this.isConnected) return;
    const reader = this.#pane?.querySelector('.reader-message');
    const dialog = this.querySelector('.shelf-dialog[open] .dialog-body');
    if (reader) { reader.hidden = false; reader.textContent = loadError(error); }
    else if (dialog) {
      const message = document.createElement('p');
      message.className = 'form-error';
      message.textContent = loadError(error);
      dialog.append(message);
    } else this.message(loadError(error));
  }
}

customElements.define('workbench-books', WorkbenchBooks);
