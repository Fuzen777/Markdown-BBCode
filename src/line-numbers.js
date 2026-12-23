// ==> Section 1 - Source Line Number Helpers <==
import { segmentMarkdown } from './markdown.js';
import { splitMixedTaskListBlocks } from './lint/lint-locate.js';

export function countPrefixLines(prefix) {
  if (!prefix) return 0;
  const matches = String(prefix).match(/\n/g);
  return matches ? matches.length : 0;
}

export function computeBlockStartLines(blocks, prefixLines = 0) {
  const startOffset = Math.max(0, Number(prefixLines) || 0);
  const result = [];
  let line = startOffset + 1;
  for (const block of blocks || []) {
    result.push(line);
    const raw = block?.raw || '';
    for (let idx = raw.indexOf('\n'); idx >= 0; idx = raw.indexOf('\n', idx + 1)) {
      line++;
    }
  }
  return result;
}

export function computeVisualBlockStartLines(body, prefixLines = 0) {
  const startOffset = Math.max(0, Number(prefixLines) || 0);
  const blocks = splitMixedTaskListBlocks(segmentMarkdown(body || ''));
  const allStarts = computeBlockStartLines(blocks, startOffset);
  const result = [];
  for (let index = 0; index < blocks.length; index++) {
    if (blocks[index].type !== 'space') result.push(allStarts[index]);
  }
  return result.length ? result : [startOffset + 1];
}

export function gutterDigits(maxLine) {
  return Math.max(2, String(Math.max(1, Number(maxLine) || 1)).length);
}
