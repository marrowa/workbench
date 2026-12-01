export const bookFormats = {epub: 'EPUB', pdf: 'PDF', mobi: 'MOBI', azw3: 'AZW3', kfx: 'KFX', txt: 'TXT'};
export const bookAccept = '.epub,.pdf,.mobi,.azw,.azw3,.kfx,.kfx-zip,.txt';
export const bookStates = {unread: '未读', reading: '在读', finished: '已读完'};

export function bookFormat(name) {
  const extension = name.toLowerCase().split('.').pop();
  if (extension === 'azw') return 'mobi';
  if (extension === 'kfx-zip') return 'kfx';
  return Object.hasOwn(bookFormats, extension) ? extension : null;
}

export async function checkBookFile(file) {
  const format = bookFormat(file.name);
  if (!format) throw new Error('请选择 EPUB、PDF、MOBI、AZW3、KFX 或 TXT 文件。');
  if (!file.size) throw new Error('文件为空。');
  if (format === 'txt') return format;
  const header = new TextDecoder('windows-1252').decode(await file.slice(0, 1024).arrayBuffer());
  const zip = header.startsWith('PK\u0003\u0004');
  if (format === 'pdf' && !header.includes('%PDF-')) throw new Error('未找到 PDF 文件头。');
  if (format === 'epub' && !zip) throw new Error('未找到 EPUB 压缩容器。');
  if (['mobi', 'azw3'].includes(format) && header.slice(60, 68) !== 'BOOKMOBI') throw new Error('未找到 MOBI/KF8 文件头。');
  if (format === 'kfx' && !zip && !header.startsWith('CONT') && !header.startsWith('à\u0001\u0000ê') && !/^(?:ê)?DRMION/.test(header)) throw new Error('未找到 KFX 容器。');
  return format;
}

export function newBook(file, format, id, now = Date.now()) {
  return {id, format, filename: file.name, title: file.name.replace(/\.[^.]+$/, '').trim() || file.name, author: '', state: 'unread', addedAt: now, lastRead: 0, size: file.size, modified: file.lastModified, progress: 0, location: null};
}

export function sortBooks(books, mode, query = '', filter = '') {
  const term = query.trim().toLowerCase();
  return books.filter(book => (!filter || book.state === filter) && [book.title, book.author, book.filename, bookFormats[book.format]].some(value => value.toLowerCase().includes(term)))
    .sort((a, b) => {
      if (mode === 'title') return a.title.localeCompare(b.title, 'zh-CN', {numeric: true});
      if (mode === 'added') return b.addedAt - a.addedAt;
      return b.lastRead - a.lastRead || b.addedAt - a.addedAt;
    });
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
}

export function displayPercent(progress) {
  return Math.round(Math.min(1, Math.max(0, progress || 0)) * 100);
}

export function decodeBookText(bytes, requested = 'auto') {
  const data = new Uint8Array(bytes);
  if (requested !== 'auto') return new TextDecoder(requested).decode(data);
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try { return new TextDecoder('utf-8', {fatal: true}).decode(data); }
  catch { return new TextDecoder('gb18030').decode(data); }
}

export function splitBookText(input) {
  const source = input.replace(/\r\n?/g, '\n');
  const sections = [];
  const size = 4200;
  let from = 0;
  while (from < source.length) {
    let to = Math.min(from + size, source.length);
    if (to < source.length) {
      const lineBreak = source.lastIndexOf('\n', to);
      if (lineBreak > from + size / 2) to = lineBreak + 1;
      const point = source.charCodeAt(to - 1);
      if (point >= 0xd800 && point <= 0xdbff) to += 1;
    }
    sections.push(source.slice(from, to));
    from = to;
  }
  return sections.length ? sections : [''];
}
