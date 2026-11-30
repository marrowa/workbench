const MAX_INPUT = 1_000_000;
const MAX_DEPTH = 180;
const MAX_LAYERS = 7;

class JsonSyntaxError extends Error {
  constructor(message, offset) {
    super(message);
    this.offset = offset;
  }
}

function parseJson(source, allowTrailingComma = false) {
  const whitespace = /[\t\n\r ]*/y;
  const quoted = /"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const literal = /(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?)/y;
  let position = 0;
  let removedCommas = 0;

  function read(pattern) {
    pattern.lastIndex = position;
    const match = pattern.exec(source);
    if (!match) return null;
    position = pattern.lastIndex;
    return match[0];
  }

  function requireCharacter(character, message) {
    if (source[position] !== character) throw new JsonSyntaxError(message, position);
    position += 1;
  }

  function readCollection(depth, object) {
    const closing = object ? '}' : ']';
    const children = [];
    position += 1;
    read(whitespace);
    while (source[position] !== closing) {
      if (object) {
        const key = read(quoted);
        if (!key) throw new JsonSyntaxError('对象属性名需要使用双引号', position);
        read(whitespace);
        requireCharacter(':', '属性名后缺少冒号');
        children.push({key, value: readValue(depth + 1)});
      } else {
        children.push(readValue(depth + 1));
      }
      read(whitespace);
      if (source[position] === closing) break;
      requireCharacter(',', `缺少逗号或 ${closing}`);
      read(whitespace);
      if (source[position] === closing) {
        if (!allowTrailingComma) throw new JsonSyntaxError('末尾逗号后缺少值', position);
        removedCommas += 1;
      }
    }
    position += 1;
    return {type: object ? 'object' : 'array', children};
  }

  function readValue(depth) {
    read(whitespace);
    if (depth > MAX_DEPTH) throw new JsonSyntaxError('JSON 嵌套层数过多', position);
    const character = source[position];
    if (character === '[' || character === '{') return readCollection(depth, character === '{');
    if (character === '"') {
      const raw = read(quoted);
      if (!raw) throw new JsonSyntaxError('字符串缺少结束引号或包含无效转义', position);
      return {type: 'string', raw};
    }
    const raw = read(literal);
    if (raw === null) throw new JsonSyntaxError('此处需要有效的 JSON 值', position);
    return {type: 'primitive', raw};
  }

  const node = readValue(0);
  read(whitespace);
  if (position !== source.length) throw new JsonSyntaxError('JSON 值后还有内容', position);
  return {node, removedCommas, layers: 0};
}

const compound = node => node.type === 'object' || node.type === 'array';

function unwrapEscapes(input) {
  if (!input.includes('\\"')) return null;
  try {
    const escaped = input.replace(/[\u0000-\u001f]/g, character => JSON.stringify(character).slice(1, -1));
    const decoded = JSON.parse(`"${escaped}"`);
    return decoded !== input ? decoded : null;
  } catch {
    return null;
  }
}

function decodeDocument(source) {
  let current = source.trim();
  let original = null;
  let firstError = null;
  for (let layer = 0; layer <= MAX_LAYERS; layer += 1) {
    let result;
    try {
      result = parseJson(current);
    } catch (error) {
      firstError ||= error;
      try { result = parseJson(current, true); } catch { /* Try the next transport layer. */ }
    }
    if (result) {
      result.layers = layer;
      if (compound(result.node)) return {...result, firstError};
      if (!original && layer === 0) original = result;
      if (result.node.type !== 'string') break;
      current = JSON.parse(result.node.raw).trim();
    } else if (current.startsWith("'") && current.endsWith("'")) {
      current = current.slice(1, -1).trim();
    } else {
      const unescaped = unwrapEscapes(current);
      if (unescaped === null) break;
      current = unescaped.trim();
    }
  }
  return original ? {...original, firstError} : {firstError};
}

function scanCollection(source, start) {
  const stack = [];
  let quote = null;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (quote === 'raw') {
      if (char === '\\') i += 1;
      else if (char === '"') quote = null;
      continue;
    }
    if (quote === 'escaped') {
      if (char === '\\') {
        const beginning = i;
        while (source[i + 1] === '\\') i += 1;
        if (source[i + 1] === '"') {
          if ((i - beginning) % 4 === 0) quote = null;
          i += 1;
        }
      }
      continue;
    }
    if (char === '\\' && source[i + 1] === '"') {
      quote = 'escaped';
      i += 1;
    } else if (char === '"') {
      quote = 'raw';
    } else if (char === '{' || char === '[') {
      stack.push(char === '{' ? '}' : ']');
    } else if (char === '}' || char === ']') {
      if (stack[stack.length - 1] !== char) return {next: i + 1};
      stack.pop();
      if (!stack.length) return {end: i + 1, next: i + 1};
    }
  }
  return {next: source.length};
}

function extractCollections(source) {
  const documents = [];
  for (let index = 0; index < source.length;) {
    const opener = source[index];
    if (opener !== '{' && opener !== '[') {
      index += 1;
      continue;
    }
    const nextToken = source.slice(index + 1, index + 2);
    if (nextToken && !/[\s"\\{\[\]}\-\dftn]/.test(nextToken)) {
      index += 1;
      continue;
    }
    const {end, next} = scanCollection(source, index);
    if (end) {
      const result = decodeDocument(source.slice(index, end));
      if (result.node && compound(result.node)) documents.push(result);
    }
    index = next;
  }
  return documents;
}

function extractDocuments(source) {
  const lines = source.split(/\r?\n/).filter(line => line.trim());
  if (lines.length > 1) {
    const values = lines.map(line => decodeDocument(line));
    if (values.every(result => result.node)) return {documents: values, mode: 'lines'};
  }
  let documents = extractCollections(source);
  if (!documents.length) {
    const decoded = unwrapEscapes(source);
    if (decoded !== null) {
      documents = extractCollections(decoded);
      documents.forEach(result => { result.layers += 1; });
    }
  }
  if (!documents.length && lines.length > 1) {
    documents = lines.flatMap(line => {
      const exact = decodeDocument(line);
      if (exact.node && compound(exact.node)) return [exact];
      const decoded = unwrapEscapes(line);
      return extractCollections(decoded || line);
    });
  }
  return {documents, mode: 'log'};
}

function expandStrings(node, stats, depth = 0) {
  if (depth >= MAX_DEPTH) return node;
  if (node.type === 'object') {
    return {...node, children: node.children.map(({key, value}) => ({key, value: expandStrings(value, stats, depth + 1)}))};
  }
  if (node.type === 'array') {
    return {...node, children: node.children.map(value => expandStrings(value, stats, depth + 1))};
  }
  if (node.type === 'string' && node.raw.length > 3) {
    const decoded = JSON.parse(node.raw).trim();
    if (!/^[{["'\\]/.test(decoded)) return node;
    const result = decodeDocument(decoded);
    if (result.node && compound(result.node)) {
      stats.expanded += 1;
      stats.removedCommas += result.removedCommas;
      return expandStrings(result.node, stats, depth + 1);
    }
  }
  return node;
}

function renderJson(node, indent, depth = 0) {
  if (!compound(node)) return node.raw;
  const object = node.type === 'object';
  const [open, close] = object ? ['{', '}'] : ['[', ']'];
  if (!node.children.length) return open + close;
  const pad = indent.repeat(depth + 1);
  const items = node.children.map(item => `${pad}${object ? `${item.key}: ${renderJson(item.value, indent, depth + 1)}` : renderJson(item, indent, depth + 1)}`);
  return `${open}\n${items.join(',\n')}\n${indent.repeat(depth)}${close}`;
}

export function formatLogJson(input, {indent = '  ', expand = true} = {}) {
  if (input.length > MAX_INPUT) throw new Error('单次最多处理 100 万字符，请分批粘贴。');
  let source = input.trim();
  const fenced = /^```(?:json|jsonl|ndjson|text|log)?[\t ]*\r?\n([\s\S]*?)\r?\n```$/i.exec(source);
  if (fenced) source = fenced[1].trim();
  if (!source) throw new Error('请先粘贴 JSON 或日志。');

  const direct = decodeDocument(source);
  const {documents, mode} = direct.node ? {documents: [direct], mode: 'json'} : extractDocuments(source);
  if (!documents.length) {
    const offset = direct.firstError?.offset ?? 0;
    const parts = source.slice(0, offset).split('\n');
    const position = `第 ${parts.length} 行，第 ${parts[parts.length - 1].length + 1} 列`;
    throw new Error(`未找到完整的 JSON。${position}附近${direct.firstError?.message || '无法识别'}。`);
  }
  const stats = {
    mode, records: documents.length, expanded: 0,
    layers: documents.reduce((maximum, result) => Math.max(maximum, result.layers), 0),
    removedCommas: documents.reduce((sum, result) => sum + result.removedCommas, 0),
  };
  const root = mode === 'lines' || documents.length > 1 ? {type: 'array', children: documents.map(result => result.node)} : documents[0].node;
  const node = expand ? expandStrings(root, stats) : root;
  return {output: renderJson(node, indent), ...stats};
}
