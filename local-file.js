import {readBackup, writeBackup} from './backup.js';

const mode = {mode:'readwrite'};
const filename = 'workbench.json';

async function connection(value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('workbench-local-file', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('settings', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('settings');
      const request = value === undefined ? store.get('file') : value ? store.put(value, 'file') : store.delete('file');
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export function createLocalFile({snapshot, hasCache, loadData, notify, display}) {
  let link;
  let ready = false;
  let queued = false;
  let writing;
  let message = '浏览器存储';
  const status = text => { message = text; display(text); };
  const pause = text => {
    ready = false;
    status(text);
    notify(text + '，请打开「备份与导入」处理。');
  };
  async function write() {
    while (queued && ready) {
      queued = false;
      const state = snapshot();
      const text = writeBackup(JSON.parse(state));
      readBackup(text);
      const operation = async () => {
        const actual = await (await link.handle.getFile()).text();
        if (actual !== link.text) {
          if (JSON.stringify(readBackup(actual)) === JSON.stringify(readBackup(text))) {
            link.text = actual;
            return;
          }
          throw new Error('文件已在外部修改');
        }
        const stream = await link.handle.createWritable();
        try {
          await stream.write(text);
          await stream.close();
        } catch (error) {
          await stream.abort().catch(() => {});
          throw error;
        }
        link.text = text;
      };
      if (navigator.locks) await navigator.locks.request('workbench-json-write', operation);
      else await operation();
      link.cache = state;
      await connection(link);
    }
    if (ready) status('本地文件已同步');
  }
  function schedule() {
    if (!ready) return;
    queued = true;
    status('正在写入文件…');
    if (!writing) writing = write().catch(error => pause(error.message === '文件已在外部修改' ? error.message : '文件同步暂停')).finally(() => {
      writing = null;
      if (queued && ready) schedule();
    });
    return writing;
  }
  async function connect(pick = false, automatic = false) {
    if (writing) await writing;
    const initial = snapshot();
    try {
      let target = link;
      if (pick) {
        const folder = await window.showDirectoryPicker({id:'workbench-data', ...mode});
        const handle = await folder.getFileHandle(filename, {create:true});
        target = {handle, folder:folder.name};
      }
      if (!target) return;
      const permission = automatic ? await target.handle.queryPermission(mode) : await target.handle.requestPermission(mode);
      if (permission !== 'granted') { pause('需授权本地文件'); return; }
      const text = await (await target.handle.getFile()).text();
      if (initial !== snapshot()) { pause('数据已更新，请重新连接'); return; }
      const first = target.text === undefined;
      const localChanged = hasCache() && target.cache !== initial;
      const fileChanged = target.text !== text;
      const data = text ? readBackup(text) : null;
      if (automatic && localChanged && fileChanged) { pause('本地文件与浏览器记录有差异'); return; }
      if (!automatic && data && (first || fileChanged)) {
        if (!confirm(`读取 ${target.folder}/${filename} 中的 ${data.memos.length} 条备忘、${data.tasks.length} 项任务和 ${data.releases.length} 个版本？文件内容将替换当前浏览器记录，可先取消并下载备份。`)) return;
      }
      if (!data && !first && !confirm('文件已被清空。将当前浏览器记录写入此文件？')) { pause('文件同步暂停'); return; }
      if (data && (fileChanged || !localChanged)) loadData(data);
      if (!data && !hasCache()) loadData(JSON.parse(initial));
      const pending = !data || (!fileChanged && localChanged);
      link = {...target, text, cache:pending ? target.cache : snapshot()};
      ready = true;
      await connection(link);
      if (pending) await schedule();
      else status('本地文件已同步');
    } catch (error) {
      if (error.name === 'AbortError') return;
      pause(error.name === 'NotFoundError' ? '找不到本地文件' : '无法连接，请检查文件格式和权限');
    }
  }
  return {
    schedule, connect,
    get message() { return message; },
    get path() { return link ? link.folder + '/' + filename : ''; },
    get busy() { return !!writing; },
    async start() {
      if (!window.showDirectoryPicker) return;
      try {
        link = await connection();
        if (link) await connect(false, true);
      } catch { pause('无法读取本地文件设置'); }
    },
    async disconnect() {
      if (writing) await writing;
      await connection(null);
      ready = false;
      link = null;
      status('浏览器存储');
    },
  };
}
