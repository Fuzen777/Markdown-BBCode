// ==> Section 1 - Reference Links <==
// `[text][label]` with a `[label]: url` definition elsewhere. The link or image keeps how it was written in its `reference`
// attribute, and its definitions stay in the document as raw blocks (src/html-block.js), so saving writes both back. Node-safe.
import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Lexer } from 'marked';

const DEFINITION = /^ {0,3}\[(?!\^[^\][\s]+\]:)(?:\\.|[^\][\\])+\]:/;
const normalizeLabel = label => label.toLowerCase().replace(/\s+/g, ' ');

// The label and written ending of a reference link's or image's Markdown, or null for `[text](url)`.
export function referenceOf({ raw = '', href }) {
  if (!/^!?\[/.test(raw) || !raw.endsWith(']')) return null;
  const full = /\]\[((?:\\.|[^\][\\])*)\]$/.exec(raw);
  return { label: full?.[1] || raw.slice(raw.indexOf('[') + 1, full ? full.index : -1), ending: full ? `]${raw.slice(full.index + 1)}` : ']', href };
}

export function linkDefinitions(raw) {
  return DEFINITION.test(raw) ? new Lexer({ gfm: true }).lex(raw).links : {};
}

// A raw block that holds only definitions, which a reader of the document never sees.
export function isLinkDefinitions(raw) {
  return DEFINITION.test(raw) && new Lexer({ gfm: true }).lex(raw).every(token => token.type === 'def' || token.type === 'space');
}

// Consecutive definitions are one block. Blank lines after them are separate, as after a paragraph.
export function groupDefinitions(tokens) {
  if (!tokens.some(token => token?.type === 'def')) return tokens;
  const result = [];
  for (const token of tokens) {
    if (token?.type !== 'def') { result.push(token); continue; }
    const [, text, blank] = /^([\s\S]*?)(\n*)$/.exec(token.raw);
    const previous = result.at(-1);
    const raw = blank.length > 1 ? text : token.raw;
    if (previous?.type === 'def') previous.raw += raw;
    else result.push({ ...token, raw });
    if (blank.length > 1) result.push({ type: 'space', raw: blank });
  }
  return result;
}

// Text that a shortcut reference (`[label]`) can't be written with any more names its label instead.
export function withReferenceLabels(nodes, escapeText) {
  const linkOf = node => node?.marks?.find(mark => mark.type === 'link' && mark.attrs?.reference);
  if (!nodes.some(linkOf)) return nodes;
  const result = [...nodes];
  for (let start = 0; start < result.length;) {
    const { reference } = linkOf(result[start])?.attrs || {};
    let end = start + 1;
    if (!reference) { start = end; continue; }
    const same = node => { const other = linkOf(node)?.attrs.reference; return other && other.label === reference.label && other.href === reference.href && other.ending === reference.ending; };
    while (end < result.length && same(result[end])) end++;
    const run = result.slice(start, end);
    const text = run.map(node => node.text || '').join('');
    if (/^\](?:\[\])?$/.test(reference.ending) && (run.length > 1 || run[0].marks.length > 1 || normalizeLabel(text) !== normalizeLabel(reference.label) || escapeText(text) !== text)) {
      const ending = `][${reference.label}]`;
      for (let index = start; index < end; index++) {
        result[index] = { ...result[index], marks: result[index].marks.map(mark => (mark.type === 'link' ? { ...mark, attrs: { ...mark.attrs, reference: { ...reference, ending } } } : mark)) };
      }
    }
    start = end;
  }
  return result;
}

// ==> Section 2 - Links Follow Their Definitions <==
const definitionsIn = new WeakMap();
function definitionText(doc) {
  if (!definitionsIn.has(doc)) {
    const found = [];
    const walk = node => {
      if (node.type.name === 'rawBlock') found.push(node.attrs.raw);
      else if (!node.isTextblock) node.forEach(walk);
    };
    walk(doc);
    definitionsIn.set(doc, found.join('\n\n'));
  }
  return definitionsIn.get(doc);
}

// A changed definition updates its links. Without one, they are written as ordinary links instead of being lost.
export const LinkReferences = Extension.create({
  name: 'linkReferences',
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, before, after) {
        if (!transactions.some(transaction => transaction.docChanged)) return null;
        const text = definitionText(after.doc);
        if (text === definitionText(before.doc)) return null;
        const links = new Lexer({ gfm: true }).lex(text).links;
        const tr = after.tr;
        const relink = reference => {
          const definition = links[normalizeLabel(reference.label)];
          return definition ? { href: definition.href, reference: { ...reference, href: definition.href } } : { href: reference.href, reference: null };
        };
        after.doc.descendants((node, position) => {
          if (node.type.name === 'image' && node.attrs.reference?.href === node.attrs.src) {
            const { href, reference } = relink(node.attrs.reference);
            if (!reference || href !== node.attrs.src) tr.setNodeMarkup(position, undefined, { ...node.attrs, src: href, reference }, node.marks);
          }
          const link = node.marks.find(mark => mark.type.name === 'link');
          if (!link?.attrs.reference || link.attrs.reference.href !== link.attrs.href) return;
          const { href, reference } = relink(link.attrs.reference);
          if (reference && href === link.attrs.href) return;
          tr.removeMark(position, position + node.nodeSize, link).addMark(position, position + node.nodeSize, link.type.create({ ...link.attrs, href, reference }));
        });
        return tr.docChanged ? tr : null;
      },
    })];
  },
});
