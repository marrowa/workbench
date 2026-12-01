import {decodeBookText, splitBookText} from './book-formats.js';
import {createPageOcr, reflowPdfText} from './pdf-text.js';

const foliate = 'https://cdn.jsdelivr.net/npm/foliate-js@1.0.1';
const pdfjs = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.5.207';
const policy = "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:; media-src blob: data:; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'";
const themes = {
  paper: {background: '#faf8f2', text: '#292b28', accent: '#4c6054', muted: '#5c5d56', line: '#ddd9cf', code: '#eeebe2'},
  light: {background: '#ffffff', text: '#27292c', accent: '#4c6054', muted: '#585c62', line: '#e0e2e5', code: '#f3f4f5'},
  dark: {background: '#202321', text: '#e4e6e3', accent: '#b8cabb', muted: '#b7beb8', line: '#424943', code: '#2d322e'},
};

const normalizeIndex = (index, length) => Math.min(length - 1, Math.max(0, Number.isInteger(index) ? index : 0));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

function scrollState(element) {
  const distance = element.scrollHeight - element.clientHeight;
  return distance > 2 ? Math.min(1, Math.max(0, element.scrollTop / distance)) : 0;
}

function restoreScroll(element, fraction) {
  if (fraction > 0) element.scrollTop = (element.scrollHeight - element.clientHeight) * Math.min(1, fraction);
}

function chapterPosition(index, count, element) {
  const fraction = scrollState(element);
  const fits = element.scrollHeight - element.clientHeight <= 2;
  return {index, count, fraction, progress: Math.min(1, (index + (fits ? 1 : fraction)) / count)};
}

function textReader(file, stage, callbacks, signal) {
  let sections = [];
  let buffer;
  let position = 0;
  const scroll = document.createElement('div');
  const content = document.createElement('article');
  scroll.className = 'reader-scroll';
  scroll.tabIndex = 0;
  content.className = 'reader-text';
  scroll.append(content);
  stage.replaceChildren(scroll);
  let restoreVersion = 0;
  let restoring = false;
  scroll.addEventListener('scroll', () => { if (!restoring && sections.length) callbacks.position(chapterPosition(position, sections.length, scroll)); });
  const controller = {
    kind: 'txt',
    toc: [],
    count: 0,
    async jump(index, fraction = 0) {
      if (signal.aborted) return;
      resolveSections();
      position = normalizeIndex(index, sections.length);
      const version = ++restoreVersion;
      restoring = true;
      content.textContent = sections[position];
      scroll.scrollTop = 0;
      await nextFrame();
      if (signal.aborted || version !== restoreVersion) return;
      restoreScroll(scroll, fraction);
      restoring = false;
      callbacks.position(chapterPosition(position, sections.length, scroll));
    },
    async style(settings) {
      const fraction = scrollState(scroll);
      content.style.fontSize = `${settings.size}px`;
      const encodingChanged = settings.encoding !== callbacks.settings.encoding;
      callbacks.settings = settings;
      if (encodingChanged && buffer) {
        sections = [];
        await controller.jump(position, fraction);
      }
    },
    async start(location) {
      buffer = await file.arrayBuffer();
      content.style.fontSize = `${callbacks.settings.size}px`;
      await controller.jump(location?.index, location?.fraction);
    },
    close() { buffer = null; sections = []; },
  };
  function resolveSections() {
    if (sections.length) return;
    sections = splitBookText(decodeBookText(buffer, callbacks.settings.encoding));
    controller.count = sections.length;
  }
  return controller;
}

function clearActiveContent(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('script, frame, iframe, object, embed, meta, base, form').forEach(element => element.remove());
  return template.innerHTML;
}

function bookStyle(settings) {
  const palette = themes[settings.theme] || themes.paper;
  return `
:root { background: ${palette.background} !important; color-scheme: ${settings.theme === 'dark' ? 'dark' : 'light'}; }
body { max-width: 51rem !important; margin: 0 auto !important; padding: 32px clamp(20px, 5vw, 36px) 68px !important; box-sizing: border-box !important; background: transparent !important; color: ${palette.text} !important; font: 400 ${settings.size}px/1.72 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif !important; overflow-wrap: anywhere; }
p, li { line-height: inherit !important; font-family: inherit !important; }
p { margin: 0 0 .85em; }
h1, h2, h3, h4 { font-family: inherit !important; line-height: 1.35 !important; margin: 1.4em 0 .55em; }
h1 { font-size: 1.55em; } h2 { font-size: 1.3em; } h3 { font-size: 1.12em; }
body > :first-child { margin-top: 0; }
img, svg, video { max-width: 100% !important; height: auto; }
a { color: ${palette.accent} !important; text-underline-offset: .15em; }
hr { border: 0; border-top: 1px solid ${palette.line}; }
blockquote { border-inline-start: 2px solid ${palette.line}; color: ${palette.muted}; margin-inline: 0; padding-inline-start: 1em; }
pre, code, kbd, samp { font-family: ui-monospace, Consolas, monospace; font-size: .88em; }
pre { background: ${palette.code}; border: 1px solid ${palette.line}; border-radius: 5px; padding: .8em 1em; overflow: auto; white-space: pre; }
pre code { font-size: inherit; }
td, th { border-color: ${palette.line}; }
`;
}

function titleText(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(titleText).filter(Boolean).join('、');
  if (!value || typeof value !== 'object') return '';
  if (value.name) return titleText(value.name);
  return titleText(value['zh-CN'] || value.zh || value.en || Object.values(value).find(item => typeof item === 'string'));
}

function flatContents(items, level = 0) {
  if (!Array.isArray(items) || level > 15) return [];
  return items.flatMap(item => [
    ...(typeof item.href === 'string' && item.href ? [{label: titleText(item.label) || '章节', href: item.href, level}] : []),
    ...flatContents(item.subitems, level + 1),
  ]);
}

async function openPackagedBook(file, format) {
  if (format !== 'epub') {
    const [{MOBI}, {unzlibSync}] = await Promise.all([import(`${foliate}/mobi.js`), import(`${foliate}/vendor/fflate.js`)]);
    const book = await new MOBI({unzlib: unzlibSync}).open(file);
    return {book, close: () => book.destroy?.()};
  }
  const [{EPUB}, zip] = await Promise.all([import(`${foliate}/epub.js`), import(`${foliate}/vendor/zip.js`)]);
  zip.configure({useWebWorkers: false});
  const archive = new zip.ZipReader(new zip.BlobReader(file));
  try {
    const entries = new Map((await archive.getEntries()).map(entry => [entry.filename, entry]));
    if (entries.size > 25_000) throw new Error('EPUB 包含过多资源。');
    const get = (name, writer, max) => {
      const entry = entries.get(name);
      if (!entry) return null;
      if (entry.uncompressedSize > max) throw new Error('书籍中的单个资源过大。');
      return entry.getData(writer);
    };
    const loader = {
      loadText: name => get(name, new zip.TextWriter(), 25 * 1024 ** 2),
      loadBlob: (name, type) => get(name, new zip.BlobWriter(type), 64 * 1024 ** 2),
      getSize: name => entries.get(name)?.uncompressedSize || 0,
    };
    const book = await new EPUB(loader).init();
    return {book, close: () => { book.destroy?.(); return archive.close(); }};
  } catch (error) {
    await archive.close();
    throw error;
  }
}

function packagedReader(file, format, stage, callbacks, signal) {
  let source;
  let current;
  let frame;
  let ticket = 0;
  const controller = {
    kind: 'chapter',
    count: 0,
    toc: [],
    async start(location) {
      source = await openPackagedBook(file, format);
      if (signal.aborted) { await source.close(); return; }
      if (!source.book.sections?.length) throw new Error('这本书没有可阅读的章节。');
      controller.count = source.book.sections.length;
      controller.toc = flatContents(source.book.toc);
      void loadMetadata();
      await controller.jump(location?.index, location?.fraction);
    },
    async jump(index, fraction = 0, anchor = null) {
      const sequence = ++ticket;
      const book = source.book;
      const destination = normalizeIndex(index, controller.count);
      const section = book.sections[destination];
      const resolvable = await section.load();
      if (signal.aborted || sequence !== ticket) return;
      if (typeof resolvable !== 'string' || !resolvable.startsWith('blob:')) throw new Error('书籍章节没有可读取的本地内容。');
      const chapter = await (await fetch(resolvable, {signal})).text();
      if (signal.aborted || sequence !== ticket) return;
      const next = document.createElement('iframe');
      next.className = 'reader-book-frame';
      next.title = '电子书正文';
      next.setAttribute('sandbox', 'allow-same-origin');
      next.referrerPolicy = 'no-referrer';
      next.srcdoc = `<!doctype html><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style id="workbench-reader-style">${bookStyle(callbacks.settings)}</style><body>${clearActiveContent(chapter)}</body>`;
      next.addEventListener('load', () => {
        if (signal.aborted || sequence !== ticket) return;
        const doc = next.contentDocument;
        const scroll = doc?.scrollingElement || doc?.documentElement;
        if (!scroll) return;
        if (anchor) {
          try {
            const target = typeof anchor === 'function' ? anchor(doc) : doc.getElementById(anchor);
            target?.scrollIntoView?.();
          } catch { /* A chapter can still be read when an anchor is unavailable. */ }
        } else restoreScroll(scroll, fraction);
        const report = () => {
          if (!signal.aborted && sequence === ticket) callbacks.position(chapterPosition(destination, controller.count, scroll));
        };
        doc.addEventListener('click', event => {
          const href = event.target.closest?.('a, area')?.getAttribute('href');
          if (href === undefined) return;
          event.preventDefault();
          if (href && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) {
            void controller.follow(href, destination).catch(callbacks.error);
          }
        });
        doc.addEventListener('keydown', callbacks.keyboard);
        next.contentWindow.addEventListener('scroll', report, {passive: true});
        report();
      }, {once: true});
      stage.replaceChildren(next);
      const old = current;
      current = destination;
      frame = next;
      if (old !== undefined && old !== destination) book.sections[old].unload?.();
    },
    async follow(href, from = null) {
      const book = source.book;
      const relative = from === null ? href : book.sections[from].resolveHref?.(href) ?? href;
      if (href.startsWith('#') && from !== null && relative === href) {
        await controller.jump(from, 0, decodeURIComponent(href.slice(1)));
        return;
      }
      const result = await book.resolveHref(relative);
      if (Number.isInteger(result?.index) && result.index >= 0) await controller.jump(result.index, 0, result.anchor);
    },
    style(settings) {
      callbacks.settings = settings;
      const style = frame?.contentDocument?.getElementById('workbench-reader-style');
      if (style) style.textContent = bookStyle(settings);
    },
    close() {
      ticket += 1;
      void Promise.resolve(source?.close()).catch(() => {});
    },
  };
  async function loadMetadata() {
    try {
      const {book} = source;
      const cover = await book.getCover?.();
      if (!signal.aborted) callbacks.metadata({
        title: titleText(book.metadata?.title), author: titleText(book.metadata?.author),
        cover: cover instanceof Blob && cover.size <= 3 * 1024 ** 2 ? cover : undefined,
      });
    } catch { /* A missing cover does not prevent reading. */ }
  }
  return controller;
}

function pdfReader(file, stage, callbacks, signal) {
  let documentTask;
  let book;
  let rendering;
  let imageOperators;
  let ticket = 0;
  let activePage = 0;
  let url;
  const textCache = new Map();
  const ocr = createPageOcr(signal);
  const report = message => callbacks.status?.(message);
  const controller = {
    kind: 'pdf', count: 0, toc: [],
    async start(location) {
      url = URL.createObjectURL(new Blob([file], {type: 'application/pdf'}));
      try {
        const api = await import(`${pdfjs}/build/pdf.mjs`);
        if (signal.aborted) return;
        api.GlobalWorkerOptions.workerSrc = `${pdfjs}/build/pdf.worker.mjs`;
        imageOperators = new Set(Object.entries(api.OPS).filter(([name]) => /^paint.*(?:Image|Inline)/.test(name)).map(([, code]) => code));
        documentTask = api.getDocument({url, isEvalSupported: false, enableXfa: false, useSystemFonts: true, cMapUrl: `${pdfjs}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${pdfjs}/standard_fonts/`, wasmUrl: `${pdfjs}/wasm/`});
        book = await documentTask.promise;
        if (signal.aborted) return;
      } catch {
        if (signal.aborted) return;
        controller.kind = 'native-pdf';
        controller.count = 0;
        const frame = document.createElement('iframe');
        frame.className = 'reader-book-frame';
        frame.title = '浏览器 PDF 阅读器';
        frame.src = `${url}#page=${Math.max(1, (location?.index || 0) + 1)}`;
        stage.replaceChildren(frame);
        callbacks.layout('PDF 文本组件未能加载，已打开浏览器自带的 PDF 阅读器。');
        return;
      }
      controller.count = book.numPages;
      void book.getMetadata().then(({info}) => {
        if (!signal.aborted) callbacks.metadata({title: titleText(info.Title), author: titleText(info.Author)});
      }).catch(() => {});
      void loadOutline();
      await controller.jump(location?.index, location?.fraction);
    },
    async jump(index, fraction = 0, forceOcr = false) {
      if (!book || signal.aborted) return;
      const version = ++ticket;
      activePage = normalizeIndex(index, book.numPages);
      const current = activePage;
      const pageNumber = current + 1;
      const isCurrent = () => !signal.aborted && version === ticket;
      const textMode = callbacks.settings.pdfMode !== 'layout';
      rendering?.cancel();
      stage.setAttribute('aria-busy', 'true');
      showMessage(`正在读取第 ${pageNumber} 页…`);
      report('');
      controller.recognizing = false;
      position(current, fraction);
      callbacks.layout();
      try {
        const page = await book.getPage(pageNumber);
        if (!isCurrent()) return;
        if (textMode) await showText(page, current, fraction, isCurrent, forceOcr);
        else await showLayout(page, pageNumber, fraction, isCurrent);
      } catch (error) {
        if (!isCurrent() || error.name === 'RenderingCancelledException') return;
        showMessage('本页无法打开。');
        callbacks.error(error);
      } finally {
        if (isCurrent()) {
          stage.removeAttribute('aria-busy');
          controller.recognizing = false;
          callbacks.layout();
        }
      }
    },
    recognize() {
      if (callbacks.settings.pdfMode !== 'layout') return controller.jump(activePage, 0, true);
    },
    async follow(target) {
      let reference = target;
      if (typeof target === 'string') reference = await book.getDestination(target);
      if (Array.isArray(reference)) {
        const index = Number.isInteger(reference[0]) ? reference[0] : await book.getPageIndex(reference[0]);
        await controller.jump(index);
      }
    },
    async style(settings) {
      const old = callbacks.settings;
      const layout = settings.pdfMode === 'layout';
      callbacks.settings = settings;
      if (!book || controller.kind !== 'pdf') return;
      const scroll = stage.querySelector('.reader-scroll, .reader-pdf-scroll');
      const fraction = scroll ? scrollState(scroll) : 0;
      if (old.pdfMode !== settings.pdfMode || (layout && old.zoom !== settings.zoom)) {
        await controller.jump(activePage, fraction);
      } else if (!layout && old.size !== settings.size && scroll) {
        scroll.firstElementChild.style.fontSize = `${settings.size}px`;
        restoreScroll(scroll, fraction);
      }
    },
    close() {
      ticket += 1;
      rendering?.cancel();
      ocr.close();
      textCache.clear();
      void documentTask?.destroy().catch(() => {});
      if (url) URL.revokeObjectURL(url);
    },
  };
  function showMessage(message) {
    const paragraph = document.createElement('p');
    paragraph.className = 'reader-loading';
    paragraph.textContent = message;
    stage.replaceChildren(paragraph);
  }
  function position(index, fraction) {
    callbacks.position({index, count: book.numPages, fraction, progress: (index + 1) / book.numPages});
  }
  function mountPage(scroll, fraction, isCurrent) {
    stage.replaceChildren(scroll);
    restoreScroll(scroll, fraction);
    scroll.addEventListener('scroll', () => {
      if (isCurrent()) position(activePage, scrollState(scroll));
    }, {passive: true});
  }
  async function pageText(page, index) {
    if (textCache.has(index)) return textCache.get(index);
    let extracted = '';
    try {
      const content = await page.getTextContent();
      extracted = reflowPdfText(content.items);
    } catch { /* OCR can still read a page whose text layer cannot be decoded. */ }
    const significant = extracted.match(/[\p{L}\p{N}]/gu)?.length || 0;
    let needsOcr = !extracted;
    if (extracted && significant < 24) {
      try {
        const ops = await page.getOperatorList();
        needsOcr = ops.fnArray.some(code => imageOperators.has(code));
      } catch { /* Preserve any available text. */ }
    }
    const result = {extracted, needsOcr, recognized: null};
    textCache.set(index, result);
    if (textCache.size > 72) textCache.delete(textCache.keys().next().value);
    return result;
  }
  async function showText(page, index, fraction, isCurrent, forceOcr) {
    const content = await pageText(page, index);
    if (!isCurrent()) return;
    let failed = false;
    if (forceOcr || (content.needsOcr && content.recognized === null)) {
      controller.recognizing = true;
      callbacks.layout();
      try {
        const recognized = await ocr.recognize(page, isCurrent, report);
        if (recognized !== null && (recognized || content.recognized === null)) content.recognized = recognized;
      } catch {
        failed = true;
        if (isCurrent()) report('OCR 识别失败。请检查网络后重试，或切换到原页。');
      }
    }
    if (!isCurrent()) return;
    const text = content.recognized || content.extracted;
    if (!failed) report(content.recognized ? '本页文字由 OCR 识别。' : '');
    if (!text) {
      showMessage(failed ? '本页暂时无法提取文字。' : '本页没有识别到文字。');
      return;
    }
    const scroll = document.createElement('div');
    scroll.className = 'reader-scroll';
    scroll.tabIndex = 0;
    const body = document.createElement('article');
    body.className = 'reader-text reader-pdf-text';
    body.style.fontSize = `${callbacks.settings.size}px`;
    for (const paragraph of text.split('\n\n')) {
      const node = document.createElement('p');
      node.textContent = paragraph;
      body.append(node);
    }
    scroll.append(body);
    mountPage(scroll, fraction, isCurrent);
  }
  async function showLayout(page, pageNumber, fraction, isCurrent) {
    const raw = page.getViewport({scale: 1});
    const width = Math.min(1040, Math.max(240, stage.clientWidth - 30));
    const scale = width / raw.width * callbacks.settings.zoom;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const viewport = page.getViewport({scale});
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `PDF 第 ${pageNumber} 页`);
    canvas.width = Math.ceil(viewport.width * ratio);
    canvas.height = Math.ceil(viewport.height * ratio);
    canvas.style.width = `${Math.ceil(viewport.width)}px`;
    canvas.style.height = `${Math.ceil(viewport.height)}px`;
    const scroll = document.createElement('div');
    scroll.className = 'reader-pdf-scroll';
    scroll.tabIndex = 0;
    scroll.append(canvas);
    rendering = page.render({canvasContext: canvas.getContext('2d'), viewport, transform: [ratio, 0, 0, ratio, 0, 0]});
    await rendering.promise;
    if (isCurrent()) mountPage(scroll, fraction, isCurrent);
  }
  async function loadOutline() {
    const flatten = (items, level = 0) => level > 15 ? [] : (items || []).flatMap(item => [
      ...(item.dest ? [{href: item.dest, label: item.title || '章节', level}] : []),
      ...flatten(item.items, level + 1),
    ]);
    try {
      controller.toc = flatten(await book.getOutline());
      if (!signal.aborted) callbacks.layout();
    } catch { /* Page navigation also works for PDFs without an outline. */ }
  }
  return controller;
}

export function createReader(file, format, stage, callbacks, signal) {
  if (format === 'txt') return textReader(file, stage, callbacks, signal);
  if (format === 'pdf') return pdfReader(file, stage, callbacks, signal);
  return packagedReader(file, format, stage, callbacks, signal);
}
