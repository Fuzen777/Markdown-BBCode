// ==> Section 1 - Markdown Details For Source Mode (Node-safe) <==
import { tags, styleTags } from '@lezer/highlight';

const YAML_KEY = /^(\s*(?:- )*)([^\s#'"-][^:#]*|"[^"]*"|'[^']*')(:)(?=\s|$)/;

// Reads YAML front matter as one block, which Markdown alone takes for a rule and a heading.
export const frontMatterSyntax = {
  defineNodes: [{ name: 'FrontMatter', block: true }, 'FrontMatterMark', 'FrontMatterKey', 'FrontMatterComment'],
  props: [styleTags({ FrontMatterMark: tags.processingInstruction, FrontMatterKey: tags.propertyName, FrontMatterComment: tags.comment })],
  parseBlock: [{
    name: 'FrontMatter',
    before: 'IndentedCode',
    parse(context, line) {
      if (context.lineStart !== 0 || !/^---[ \t]*$/.test(line.text)) return false;
      const children = [context.elt('FrontMatterMark', 0, 3)];
      let closed = false;
      while (!closed && context.nextLine()) {
        const start = context.lineStart;
        if (/^(?:---|\.\.\.)[ \t]*$/.test(line.text)) {
          children.push(context.elt('FrontMatterMark', start, start + 3));
          closed = true;
          break;
        }
        const key = YAML_KEY.exec(line.text);
        const comment = /^\s*#/.test(line.text);
        if (comment) children.push(context.elt('FrontMatterComment', start, start + line.text.length));
        else {
          if (key) children.push(context.elt('FrontMatterKey', start + key[1].length, start + key[1].length + key[2].length));
          const note = /["']/.test(line.text) ? -1 : line.text.search(/\s#/);
          if (note >= 0) children.push(context.elt('FrontMatterComment', start + note + 1, start + line.text.length));
        }
      }
      const end = closed ? context.lineStart + line.text.length : context.prevLineEnd();
      if (closed) context.nextLine();
      context.addElement(context.elt('FrontMatter', 0, end, children));
      return true;
    },
  }],
};

const HANGING_PREFIX = /^[ \t]*(?:>[ \t]?)*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/;

// How far the wrapped rows of a line are indented, in characters; 0 for a plain line.
export function hangingIndentWidth(text, tabSize = 4) {
  if (/^[ \t]*\|/.test(text)) return text.indexOf('|') + 2;
  const prefix = HANGING_PREFIX.exec(text)[0];
  let width = 0;
  for (const character of prefix) width += character === '\t' ? tabSize - width % tabSize : 1;
  if (prefix.length === text.length) return 0;
  // Browsers count tab stops from the wrapped rows' edge, so with tabs only whole stops keep the first row in place.
  if (prefix.includes('\t')) width -= width % tabSize;
  return Math.min(width, 40);
}
