// ==> Section 1 - Raw HTML Sanitizing <==
// Block HTML in a document (src/html-block.js) is shown rendered in Visual and Hybrid, never executed.
// The source is parsed in an inert <template> (no scripts run, no images load) and rebuilt as a
// ProseMirror DOM output spec from an allowlist: anything not listed is dropped (with its content
// for dangerous tags, unwrapped otherwise). Node-safe: without a DOM it returns null and callers
// show the raw source instead.

const DROPPED_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button',
  'select', 'option', 'optgroup', 'textarea', 'link', 'meta', 'base', 'title', 'head', 'svg', 'math',
  'template', 'noscript', 'audio', 'video', 'source', 'track', 'canvas', 'dialog', 'slot', 'portal', 'xmp',
  'plaintext', 'noembed', 'noframes',
]);

const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 'rp', 'rt', 'ruby', 's',
  'samp', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot',
  'th', 'thead', 'time', 'tr', 'tt', 'u', 'ul', 'var', 'wbr',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img', 'wbr', 'col']);

// Attributes kept on any allowed tag, plus the ones specific to a tag.
const GLOBAL_ATTRIBUTES = new Set(['title', 'align', 'dir', 'lang']);
const TAG_ATTRIBUTES = {
  a: ['href'],
  img: ['src', 'alt', 'width', 'height'],
  ol: ['start', 'type', 'reversed'],
  li: ['value'],
  td: ['colspan', 'rowspan', 'width', 'valign'],
  th: ['colspan', 'rowspan', 'width', 'valign', 'scope'],
  col: ['span', 'width'],
  colgroup: ['span', 'width'],
  table: ['width'],
  details: ['open'],
  time: ['datetime'],
  abbr: ['title'],
};

// Only presentational properties survive in a style attribute; layout and positioning could cover
// the app's own interface.
const STYLE_PROPERTIES = ['text-align', 'color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'vertical-align'];

const SCHEME_PATTERN = /^[a-z][a-z\d+.-]*:/i;

function safeHref(value) {
  const href = String(value || '').trim();
  if (!href) return null;
  if (/^(?:https?:|mailto:)/i.test(href) || href.startsWith('#')) return href;
  // Browsers ignore whitespace and control characters inside a scheme (`java\tscript:`).
  const compact = [...href].filter(character => character.charCodeAt(0) > 32).join('');
  return SCHEME_PATTERN.test(compact) ? null : href;
}

function safeImageSource(value) {
  const src = String(value || '').trim();
  return /^https?:\/\//i.test(src) ? src : null;
}

function filteredStyle(element) {
  const declarations = [];
  for (const property of STYLE_PROPERTIES) {
    const value = element.style?.getPropertyValue(property);
    if (value && !/url\s*\(|expression\s*\(/i.test(value)) declarations.push(`${property}: ${value}`);
  }
  return declarations.length ? declarations.join('; ') : null;
}

function elementAttributes(element, tag) {
  const attributes = {};
  const allowed = new Set([...GLOBAL_ATTRIBUTES, ...(TAG_ATTRIBUTES[tag] || [])]);
  for (const { name, value } of [...element.attributes]) {
    const lower = name.toLowerCase();
    if (!allowed.has(lower)) continue;
    if (lower === 'href') {
      const href = safeHref(value);
      if (href) attributes.href = href;
    } else if (lower === 'src') {
      const src = safeImageSource(value);
      if (src) attributes.src = src;
    } else {
      attributes[lower] = value;
    }
  }
  const style = element.hasAttribute('style') ? filteredStyle(element) : null;
  if (style) attributes.style = style;
  if (tag === 'img') {
    attributes.referrerpolicy = 'no-referrer';
  }
  return attributes;
}

// Returns a list of specs: an element becomes one spec, an unknown tag is unwrapped into its children.
function nodeSpecs(node) {
  if (node.nodeType === 3) return node.nodeValue ? [node.nodeValue] : [];
  if (node.nodeType !== 1) return [];
  const tag = node.localName;
  if (DROPPED_WITH_CONTENT.has(tag)) return [];
  const children = VOID_TAGS.has(tag) ? [] : [...node.childNodes].flatMap(nodeSpecs);
  if (!ALLOWED_TAGS.has(tag)) return children;
  const attributes = elementAttributes(node, tag);
  if (tag === 'img' && !attributes.src) return attributes.alt ? [attributes.alt] : [];
  return [[tag, attributes, ...children]];
}

function hasVisibleContent(specs) {
  return specs.some(spec => (typeof spec === 'string'
    ? spec.trim().length > 0
    : ['img', 'hr', 'br'].includes(spec[0]) || hasVisibleContent(spec.slice(2))));
}

// The sanitized children of an HTML block as DOM output specs, or null when there is no DOM to
// parse with or nothing visible survives (the caller then shows the source).
export function sanitizedHtmlSpecs(raw) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const template = document.createElement('template');
  template.innerHTML = String(raw || '');
  const specs = [...template.content.childNodes].flatMap(nodeSpecs);
  return hasVisibleContent(specs) ? specs : null;
}

// A block that is one HTML comment and nothing else, such as `<!-- koma:start -->`.
export function isStandaloneHtmlComment(raw) {
  return /^[ \t]*<!--(?:(?!-->)[\s\S])*-->[ \t]*$/.test(String(raw || '').replace(/\n+$/, ''));
}

// The comment's inner text, without the `<!--` and `-->` delimiters.
export function htmlCommentText(raw) {
  const match = /<!--([\s\S]*?)-->/.exec(String(raw || ''));
  return match ? match[1].trim() : '';
}
