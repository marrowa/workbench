import {normalizeRefs, parseRefText} from './model.js';

async function optional(get) {
  try {
    return await get();
  } catch (error) {
    if (error.name === 'NotFoundError' || error.name === 'TypeMismatchError') return null;
    throw error;
  }
}

async function readLoose(directory, refs, prefix = '') {
  if (!directory) return;
  for await (const entry of directory.values()) {
    const key = `${prefix}${entry.name}`;
    if (entry.kind === 'directory') await readLoose(entry, refs, `${key}/`);
    else if (!key.endsWith('.lock')) refs.add(key);
  }
}

export async function refsFromDirectory(directory) {
  const git = await optional(() => directory.getDirectoryHandle('.git')) || directory;
  const head = await optional(() => git.getFileHandle('HEAD'));
  if (!head) throw new Error('没有找到 Git 元数据，请选择仓库根目录或 .git 目录。');
  const common = await optional(() => git.getFileHandle('commondir'));
  const reftable = await optional(() => git.getDirectoryHandle('reftable'));
  if (common || reftable) throw new Error('此仓库使用工作树或 reftable。请通过命令粘贴导入。');
  const packed = await optional(() => git.getFileHandle('packed-refs'));
  const refs = parseRefText(packed ? await (await packed.getFile()).text() : '');
  const loose = await optional(() => git.getDirectoryHandle('refs'));
  if (loose) {
    const [heads, tags] = await Promise.all(['heads', 'tags'].map(name => optional(() => loose.getDirectoryHandle(name))));
    await Promise.all([readLoose(heads, refs.branches), readLoose(tags, refs.tags)]);
  }
  return {...normalizeRefs(refs), project: git === directory && git.name === '.git' ? '' : directory.name};
}

export async function refsFromFiles(files) {
  const paths = new Map([...files].map(file => [file.webkitRelativePath, file]));
  const first = paths.keys().next().value;
  if (!first) throw new Error('没有读到文件，请选择 .git 目录。');
  const root = first.split('/')[0];
  const direct = paths.has(`${root}/HEAD`);
  const git = direct ? root : `${root}/.git`;
  if (!paths.has(`${git}/HEAD`)) throw new Error('没有找到 Git 元数据，请直接选择 .git 目录，或通过命令粘贴导入。');
  if (paths.has(`${git}/commondir`) || [...paths.keys()].some(path => path.startsWith(`${git}/reftable/`))) {
    throw new Error('此仓库使用工作树或 reftable。请通过命令粘贴导入。');
  }
  const packed = paths.get(`${git}/packed-refs`);
  const refs = parseRefText(packed ? await packed.text() : '');
  for (const path of paths.keys()) {
    if (!path.startsWith(`${git}/refs/`) || path.endsWith('.lock')) continue;
    const relative = path.slice(git.length + 1);
    const loose = parseRefText(relative);
    loose.branches.forEach(name => refs.branches.add(name));
    loose.tags.forEach(name => refs.tags.add(name));
  }
  return {...normalizeRefs(refs), project: direct && root === '.git' ? '' : root};
}
