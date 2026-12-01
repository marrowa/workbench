const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3001-\u303F\uFF01-\uFF60]/u;
const ocrPackage = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist';

function joinLines(left, right) {
  return left + (cjk.test(left.at(-1)) || cjk.test(right[0]) || left.endsWith('-') ? '' : ' ') + right;
}

function mergeRows(rows) {
  const paragraphs = [];
  let previous;
  for (const row of rows) {
    const height = Math.max(row.height, previous?.height || 0, 1);
    const step = previous ? previous.y - row.y : 0;
    const split = !previous || row.breakBefore || (row.direction === 'ttb' || previous.direction === 'ttb') ||
      (Number.isFinite(step) && (step > height * 1.75 || step < -height * .5)) ||
      Math.abs(previous.x - row.x) > height * .8 || Math.abs(previous.height - row.height) > height * .2;
    if (split) paragraphs.push(row.text);
    else paragraphs[paragraphs.length - 1] = joinLines(paragraphs.at(-1), row.text);
    previous = row;
  }
  return paragraphs.join('\n\n');
}

export function reflowPdfText(items) {
  const rows = [];
  let line;
  let emptyLine = false;
  function finish() {
    if (line?.text.trim()) {
      rows.push({...line, text: line.text.trim()});
      emptyLine = false;
    }
    line = null;
  }
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const value = item.str.replace(/\u00ad/g, '');
    const x = item.transform?.[4];
    const y = item.transform?.[5];
    const height = Math.max(Math.abs(item.height || item.transform?.[3] || 0), 1);
    if (line && item.dir !== 'ttb' && line.direction !== 'ttb' && Math.abs(y - line.y) > Math.max(height, line.height) * .38) finish();
    if (value.trim() || line) {
      if (!line) line = {text: '', x, y, height, edge: NaN, direction: item.dir, breakBefore: emptyLine};
      const gap = item.dir === 'rtl' ? line.edge - (x + (item.width || 0)) : x - line.edge;
      if (line.text && !/\s$/.test(line.text) && !/^\s/.test(value) && gap > height * .22 && !cjk.test(line.text.at(-1)) && !cjk.test(value[0])) line.text += ' ';
      line.text += value;
      if (value.trim()) line.edge = item.dir === 'rtl' ? x : x + (item.width || 0);
    }
    if (item.hasEOL) {
      if (!line?.text.trim()) emptyLine = true;
      finish();
    }
  }
  finish();
  return mergeRows(rows);
}

export function reflowOcrText(value) {
  return value.replace(/\r\n?/g, '\n').trim().split(/\n[\t ]*\n+/).map(block => {
    const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
    return lines.reduce((paragraph, line) => paragraph ? joinLines(paragraph, line) : line, '');
  }).filter(Boolean).join('\n\n');
}

async function deadline(promise, duration) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('OCR 超时。')), duration);
    })]);
  } finally { clearTimeout(timer); }
}

export function createPageOcr(signal) {
  let worker;
  let queue = Promise.resolve();
  let onProgress;
  let closed = false;
  function getWorker() {
    if (!worker) {
      worker = import(`${ocrPackage}/tesseract.esm.min.js`).then(api => {
        if (closed || signal.aborted) return null;
        const createWorker = api.createWorker || api.default?.createWorker;
        return createWorker(['chi_sim', 'eng'], 1, {
          workerPath: `${ocrPackage}/worker.min.js`,
          corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',
          logger: message => onProgress?.(message),
          errorHandler: () => {},
        });
      });
    }
    return worker;
  }

  return {
    recognize(page, active, report) {
      const job = queue.then(async () => {
        if (closed || signal.aborted || !active()) return null;
        let lastStep = '';
        onProgress = message => {
          if (!active()) return;
          const step = message.status === 'recognizing text' ? `正在识别文字 ${Math.floor((message.progress || 0) * 10) * 10}%…` : '正在准备中文和英文识别模型…';
          if (step !== lastStep) report(step);
          lastStep = step;
        };
        let canvas;
        try {
          report('正在准备 OCR…');
          const engine = await deadline(getWorker(), 45_000);
          if (!engine || !active()) return null;
          const unit = page.getViewport({scale: 1});
          const viewport = page.getViewport({scale: Math.min(2.7, 3000 / Math.max(unit.width, unit.height))});
          canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({canvasContext: canvas.getContext('2d'), viewport, background: 'white'}).promise;
          if (!active()) return null;
          const result = await deadline(engine.recognize(canvas), 60_000);
          return reflowOcrText(result.data.text || '');
        } catch (error) {
          const failed = worker;
          worker = null;
          void failed?.then(engine => engine?.terminate()).catch(() => {});
          throw error;
        } finally {
          onProgress = null;
          if (canvas) { canvas.width = 0; canvas.height = 0; }
        }
      });
      queue = job.catch(() => {});
      return job;
    },
    close() {
      closed = true;
      void worker?.then(engine => engine?.terminate()).catch(() => {});
    },
  };
}
