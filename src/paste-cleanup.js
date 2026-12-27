// ==> Section 1 - Where Pasted HTML Comes From <==
// Rich text copied from other apps carries their wrappers, default colors and fonts, and lists that are not real lists.
// This turns it into plain semantic HTML before the editor parses it. The HTML is parsed into an inert document: nothing
// runs and nothing loads. Node-safe to import; the cleanup itself needs a DOM.
import { parseCssColor } from './colors.js';
import { normalizeFontStack } from './fonts.js';

const SOURCES = [
  ['google-docs', /id="?docs-internal-guid-/i],
  ['google-sheets', /<google-sheets-html-origin|data-sheets-(?:value|root)/i],
  ['word', /urn:schemas-microsoft-com:office|class="?Mso|mso-list:|data-aria-level=|<meta[^>]+content="?(?:Word|Excel)\./i],
  ['notion', /<!--\s*notionvc:/i],
  ['slack', /data-stringify-type=|class="[^"]*\b(?:c-mrkdwn|p-rich_text)/i],
  ['github', /data-hovercard-type=|class="[^"]*\b(?:markdown-heading|markdown-alert|octicon|js-comment|task-list-item|highlight-source-)/i],
  ['gmail', /class="?[^">]*\bgmail_|data-smartmail=/i],
  ['apple-notes', /content="Cocoa HTML Writer"|class="Apple-converted-space"/i],
  ['vscode', /<div style="[^"]*font-family:[^"]*(?:monospace|Consolas|Courier|Menlo)[^"]*white-space:\s*pre;/i],
];

// The app the HTML was copied from, or null for any other page or program (and for this editor's own clipboard).
export function detectPasteSource(html) {
  const source = String(html || '');
  if (!source || /data-pm-slice=/i.test(source)) return null;
  return SOURCES.find(([, pattern]) => pattern.test(source))?.[0] || null;
}

// The language of code copied from VS Code, or null for its prose and for everything else.
export function vscodeCodeLanguage(clipboardData) {
  let mode;
  try { mode = JSON.parse(clipboardData?.getData('vscode-editor-data') || '{}').mode; } catch { return null; }
  return typeof mode === 'string' && /^[\w+#-]+$/.test(mode) && !['markdown', 'plaintext', 'bbcode', 'log', 'scminput'].includes(mode) ? mode : null;
}

// ==> Section 2 - Shared Cleanup <==
const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, ul, ol, li, table, blockquote, pre, hr, details, aside';
const KEPT_WHEN_EMPTY = 'img, hr, table, pre, input, br + br';
const DROPPED = 'script, style, meta, link, title, xml, colgroup, svg, button, clipboard-copy, o\\:p:empty';

function unwrap(element) {
  element.replaceWith(...element.childNodes);
}

function removeComments(root) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  const comments = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  for (const comment of comments) comment.remove();
}

function styleOf(element) {
  const style = new Map();
  for (const declaration of (element.getAttribute('style') || '').split(';')) {
    const colon = declaration.indexOf(':');
    if (colon > 0) style.set(declaration.slice(0, colon).trim().toLowerCase(), declaration.slice(colon + 1).trim());
  }
  return style;
}

// Black, white and near-grays are an app's own text color, not a choice made for these words.
function isDefaultTextColor(color) {
  const hex = parseCssColor(color);
  if (!hex) return true;
  const channels = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const high = Math.max(...channels);
  const low = Math.min(...channels);
  return high - low <= 24 && (high < 0x60 || low > 0xe0);
}

// The font most of the text is in: the document's own body font.
function bodyFont(root) {
  const lengths = new Map();
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue.trim();
    if (!text) continue;
    let element = walker.currentNode.parentElement;
    while (element && !styleOf(element).has('font-family')) element = element.parentElement;
    const font = element ? normalizeFontStack(styleOf(element).get('font-family')) : null;
    lengths.set(font, (lengths.get(font) || 0) + text.length);
  }
  return [...lengths].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function cleanStyles(root) {
  const mainFont = bodyFont(root);
  for (const element of root.querySelectorAll('[style]')) {
    const style = styleOf(element);
    const inLink = Boolean(element.closest('a'));
    const inHeading = Boolean(element.closest('h1, h2, h3, h4, h5, h6'));
    const kept = [];
    if (!inLink && !isDefaultTextColor(style.get('color'))) kept.push(`color: ${parseCssColor(style.get('color'))}`);
    const font = normalizeFontStack(style.get('font-family'));
    if (font && font !== mainFont) kept.push(`font-family: ${font}`);
    if (!inHeading && /^(?:bold|bolder|[6-9]00)$/i.test(style.get('font-weight') || '')) kept.push('font-weight: bold');
    if (/^italic/i.test(style.get('font-style') || '')) kept.push('font-style: italic');
    const decoration = style.get('text-decoration') || style.get('text-decoration-line') || '';
    if (/line-through/i.test(decoration)) kept.push('text-decoration: line-through');
    else if (/underline/i.test(decoration) && !inLink) kept.push('text-decoration: underline');
    if (kept.length) element.setAttribute('style', kept.join('; '));
    else element.removeAttribute('style');
  }
  for (const element of root.querySelectorAll(':is(h1, h2, h3, h4, h5, h6) :is(b, strong), a u')) unwrap(element);
}

function cleanWhitespace(root) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (!walker.currentNode.parentElement.closest('pre')) walker.currentNode.nodeValue = walker.currentNode.nodeValue.replaceAll('\u00a0', ' ');
  }
  // Line breaks between blocks are spacing; so are blocks with nothing in them.
  for (const lineBreak of [...root.querySelectorAll('br')]) {
    if ([...lineBreak.parentElement.children].some(sibling => sibling.matches(BLOCKS))) lineBreak.remove();
  }
  for (const element of [...root.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li')].reverse()) {
    if (!element.textContent.trim() && !element.querySelector(KEPT_WHEN_EMPTY)) element.remove();
  }
}

// ==> Section 3 - Lists And Tables <==
// Rebuilds nested lists from a flat run of { level, ordered, start, item }.
function nestedLists(doc, entries) {
  const roots = [];
  const stack = [];
  const open = (entry, parent) => {
    const list = doc.createElement(entry.ordered ? 'ol' : 'ul');
    if (entry.ordered && entry.start > 1) list.setAttribute('start', String(entry.start));
    if (parent) parent.append(list); else roots.push(list);
    stack.push({ level: entry.level, ordered: entry.ordered, list });
  };
  for (const entry of entries) {
    while (stack.length > 1 && stack.at(-1).level > entry.level) stack.pop();
    const top = stack.at(-1);
    if (!top) open(entry, null);
    else if (entry.level > top.level) open(entry, top.list.lastElementChild);
    else if (entry.ordered !== top.ordered) {
      stack.pop();
      open(entry, stack.at(-1)?.list.lastElementChild || null);
    }
    stack.at(-1).list.append(entry.item);
  }
  return roots;
}

// Replaces each run of neighbouring elements that `read` recognizes with real lists.
function rebuildLists(root, selector, read) {
  const doc = root.ownerDocument;
  const seen = new Set();
  for (const first of [...root.querySelectorAll(selector)]) {
    if (seen.has(first)) continue;
    const run = [];
    for (let element = first; element && element.matches(selector); element = element.nextElementSibling) {
      seen.add(element);
      run.push(element);
    }
    const marker = doc.createElement('div');
    first.before(marker);
    marker.replaceWith(...nestedLists(doc, run.flatMap(read)));
    for (const element of run) element.remove();
  }
}

// A list placed beside its parent item instead of inside it (Google Docs, Word Online).
function nestStrayLists(root) {
  for (const list of [...root.querySelectorAll(':is(ul, ol) > :is(ul, ol)')]) {
    const previous = list.previousElementSibling;
    if (previous?.matches('li')) previous.append(list);
    else unwrap(list);
  }
}

function markTaskLists(root) {
  for (const item of root.querySelectorAll('li')) {
    const box = item.matches('[role="checkbox"]') ? item : item.querySelector(':scope > input[type="checkbox"], :scope > :is(p, label, div, span):first-child input[type="checkbox"]');
    let checked = null;
    if (box) checked = box === item ? item.getAttribute('aria-checked') === 'true' : box.hasAttribute('checked');
    else {
      const text = root.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      let node = text.nextNode();
      while (node && !node.nodeValue.trim()) node = text.nextNode();
      const written = node?.nodeValue.match(/^\s*\[([ xX])\]\s+/);
      if (written) {
        checked = written[1] !== ' ';
        node.nodeValue = node.nodeValue.slice(written[0].length);
      }
    }
    if (checked === null) continue;
    if (box === item) item.querySelector('img')?.remove();
    else box?.remove();
    item.dataset.type = 'taskItem';
    item.dataset.checked = String(checked);
  }
  for (const list of root.querySelectorAll('ul')) {
    if (list.children.length && [...list.children].every(item => item.dataset.type === 'taskItem')) list.dataset.type = 'taskList';
    else for (const item of list.children) delete item.dataset.type;
  }
}

// Markdown tables start with a header row; spreadsheets and documents mostly paste none.
function cleanTables(root) {
  for (const table of [...root.querySelectorAll('table')]) {
    const cells = table.querySelectorAll('td, th');
    if (cells.length === 1) {
      const paragraph = root.ownerDocument.createElement('div');
      paragraph.append(...cells[0].childNodes);
      table.replaceWith(paragraph);
      continue;
    }
    if (table.querySelector('th')) continue;
    for (const cell of [...(table.querySelector('tr')?.children || [])]) {
      const header = root.ownerDocument.createElement('th');
      for (const name of ['colspan', 'rowspan']) if (cell.hasAttribute(name)) header.setAttribute(name, cell.getAttribute(name));
      header.append(...cell.childNodes);
      cell.replaceWith(header);
    }
  }
}

// ==> Section 4 - One App's Own Markup <==
function asCallout(element, type, title = '') {
  const doc = element.ownerDocument;
  const callout = doc.createElement('div');
  const body = doc.createElement('div');
  callout.dataset.callout = type;
  callout.dataset.calloutTitle = title;
  body.dataset.calloutBody = '';
  body.append(...element.childNodes);
  callout.append(body);
  element.replaceWith(callout);
}

const cleaners = {
  'google-docs': root => {
    for (const wrapper of root.querySelectorAll('[id^="docs-internal-guid-"]')) unwrap(wrapper);
  },
  'google-sheets': root => {
    for (const wrapper of root.querySelectorAll('google-sheets-html-origin')) unwrap(wrapper);
  },
  word: root => {
    for (const element of root.querySelectorAll('p.MsoTitle')) {
      const title = root.ownerDocument.createElement('h1');
      title.append(...element.childNodes);
      element.replaceWith(title);
    }
    // Word writes list items as paragraphs with the bullet or number as text.
    rebuildLists(root, 'p[style*="mso-list:"]:not([style*="mso-list:none"])', paragraph => {
      const label = paragraph.querySelector('[style*="mso-list:Ignore" i]');
      const text = (label?.textContent || '').replaceAll('\u00a0', ' ').trim();
      label?.remove();
      const item = paragraph.ownerDocument.createElement('li');
      item.append(...paragraph.childNodes);
      return [{
        level: Number(paragraph.getAttribute('style').match(/level(\d+)/)?.[1] || 1),
        ordered: /^\(?(?:\d+|[a-z]|[ivxlc]+)[.)]/i.test(text),
        start: Number(text.match(/^\(?(\d+)[.)]/)?.[1] || 1),
        item,
      }];
    });
    // Word on the web wraps every item in a list of its own and gives the depth as an attribute.
    rebuildLists(root, 'div.ListContainerWrapper', wrapper => [...wrapper.querySelectorAll('li')].map(item => ({
      level: Number(item.dataset.ariaLevel || 1),
      ordered: item.parentElement.matches('ol'),
      start: Number(item.parentElement.getAttribute('start') || 1),
      item,
    })));
    for (const element of [...root.querySelectorAll('*')]) if (element.tagName.includes(':')) unwrap(element);
  },
  notion: root => {
    for (const callout of root.querySelectorAll('aside')) asCallout(callout, 'note');
  },
  slack: root => {
    for (const emoji of root.querySelectorAll('img[data-stringify-emoji], img.c-emoji')) emoji.replaceWith(emoji.dataset.stringifyEmoji || emoji.alt || '');
    for (const gap of root.querySelectorAll('.c-mrkdwn__br')) gap.replaceWith(root.ownerDocument.createElement('br'));
    // Nested items are separate lists that only carry their depth.
    rebuildLists(root, ':is(ul, ol)[data-indent]', list => [...list.children].map(item => ({
      level: Number(list.dataset.indent), ordered: list.matches('ol'), start: 1, item,
    })));
  },
  github: root => {
    for (const anchor of root.querySelectorAll('a.anchor, .zeroclipboard-container')) anchor.remove();
    for (const wrapper of root.querySelectorAll('.markdown-heading, g-emoji')) unwrap(wrapper);
    for (const image of root.querySelectorAll('img[data-canonical-src]')) image.src = image.dataset.canonicalSrc;
    for (const block of root.querySelectorAll('[class*="highlight-source-"] pre, pre[lang]')) {
      const language = block.closest('[class*="highlight-source-"]')?.className.match(/highlight-source-([\w-]+)/)?.[1] || block.getAttribute('lang');
      const code = root.ownerDocument.createElement('code');
      code.className = `language-${language}`;
      code.textContent = block.textContent;
      block.replaceChildren(code);
    }
    for (const alert of root.querySelectorAll('.markdown-alert')) {
      alert.querySelector('.markdown-alert-title')?.remove();
      asCallout(alert, alert.className.match(/markdown-alert-(\w+)/)?.[1] || 'note');
    }
  },
};

function cleanLinks(root) {
  for (const link of root.querySelectorAll('a[href]')) {
    // Links copied from Google's apps go through a redirect page.
    const target = link.href.match(/^https?:\/\/www\.google\.com\/url\?(?:.*&)?q=([^&]+)/)?.[1];
    if (target) {
      try { link.setAttribute('href', decodeURIComponent(target)); } catch { /* Keep the address as it is. */ }
    }
  }
}

// ==> Section 5 - Entry Point <==
export function cleanPastedHtml(html) {
  const source = String(html || '');
  if (!source || /data-pm-slice=/i.test(source) || typeof DOMParser === 'undefined') return source;
  const app = detectPasteSource(source);
  const root = new DOMParser().parseFromString(source, 'text/html').body;
  if (!app) {
    // Other pages keep their markup; only misplaced nested lists are repaired, which the editor would flatten.
    if (!root.querySelector(':is(ul, ol) > :is(ul, ol)')) return source;
    nestStrayLists(root);
    return root.innerHTML;
  }
  removeComments(root);
  cleaners[app]?.(root);
  for (const element of root.querySelectorAll(DROPPED)) element.remove();
  for (const image of root.querySelectorAll('img:not([src^="http://"], [src^="https://"])')) if (!image.closest('[role="checkbox"]')) image.remove();
  nestStrayLists(root);
  markTaskLists(root);
  cleanTables(root);
  cleanLinks(root);
  cleanStyles(root);
  cleanWhitespace(root);
  return root.innerHTML;
}
