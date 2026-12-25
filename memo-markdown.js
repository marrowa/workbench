import {e, icon} from './views.js';

const languages = {sh:'Shell', bash:'Shell', shell:'Shell', powershell:'PowerShell', js:'JavaScript', javascript:'JavaScript', ts:'TypeScript', typescript:'TypeScript', json:'JSON', sql:'SQL'};
const tokens = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\{\{\s*[\w.\-\p{L}]+\s*\}\})|(--?[\w-]+|\b(?:select|from|where|and|or|insert|into|delete|update|set|group|by|order|limit|join|on|as|values|create|table|const|let|var|function|class|return|new|import|export|async|await|interface|type|string|boolean|number|if|else|for|of|true|false|null|undefined)\b)|(\b\d+(?:\.\d+)?\b)/giu;
export const variable = /\{\{\s*([\w.\-\p{L}]+)\s*\}\}/gu;

function highlight(code) {
  let html = '';
  let start = 0;
  for (const match of code.matchAll(tokens)) {
    const kind = match[1] ? 'str' : match[2] ? 'param' : match[3] ? 'keyword' : 'num';
    html += e(code.slice(start, match.index)) + `<span class="tok-${kind}">${e(match[0])}</span>`;
    start = match.index + match[0].length;
  }
  return html + e(code.slice(start));
}

function block(code, language) {
  const label = Object.hasOwn(languages, language) ? languages[language] : language || '代码';
  const names = [...new Set([...code.matchAll(variable)].map(match => match[1]))];
  const fields = names.map(name => `<label>${e(name)}<input data-param="${e(name)}" placeholder="输入参数" autocomplete="off"></label>`).join('');
  return `<section class="memo-code"><header>${icon('terminal', 16)}${e(label)}
    <button type="button" data-action="memo-copy">${icon('copy', 15)}复制</button></header>
    ${fields ? `<div class="memo-params">${fields}</div>` : ''}
    <pre><code>${highlight(code)}</code></pre></section>`;
}

function inline(value) {
  return value.split(/(`[^`]+`)/g).map((part, index) => index % 2
    ? `<code>${e(part.slice(1, -1))}</code>`
    : e(part).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')).join('');
}

export function markdown(note) {
  const source = note.body.replace(/\r\n?/g, '\n');
  if (!source.trim()) return '<p class="help">还没有正文</p>';
  if (note.kind === 'command' && !/^```/m.test(source)) return block(source, note.language);
  const lines = source.split('\n');
  const html = [];
  let list = '';
  function changeList(next) {
    if (list === next) return;
    if (list) html.push(`</${list}>`);
    if (next) html.push(`<${next}>`);
    list = next;
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const bullet = line.match(/^\s*([-+*]|\d+\.)\s+(.+)/);
    changeList(bullet ? (bullet[1].endsWith('.') ? 'ol' : 'ul') : '');
    if (!line.trim()) continue;
    const heading = line.match(/^(#{1,6})\s+(.+)/);
    if (line.startsWith('```')) {
      const language = line.slice(3).trim().toLowerCase();
      const start = ++i;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) i++;
      html.push(block(lines.slice(start, i).join('\n'), language));
    } else if (heading) {
      const tag = 'h' + Math.min(6, heading[1].length + 1);
      html.push(`<${tag}>${inline(heading[2])}</${tag}>`);
    } else if (bullet) html.push(`<li>${inline(bullet[2])}</li>`);
    else if (line.startsWith('>')) html.push(`<blockquote>${inline(line.slice(1).trim())}</blockquote>`);
    else html.push(`<p>${inline(line)}</p>`);
  }
  changeList('');
  return html.join('');
}
