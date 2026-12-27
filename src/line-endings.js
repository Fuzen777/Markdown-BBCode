// ==> Section 1 - Line Endings Kept Through Source Mode (Node-safe) <==

// Source edits text with \n only. This gives edited text back the line endings of `original`: untouched
// lines at the start and end keep their own, changed lines take the ending the file mostly uses.
export function keepLineEndings(original, text) {
  if (!original?.includes('\r') || text.includes('\r')) return text;
  const before = original.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
  const after = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const same = (left, right) => left === right || (left.endsWith('\r\n') ? `${left.slice(0, -2)}\n` : left.endsWith('\r') ? `${left.slice(0, -1)}\n` : left) === right;
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && same(before[start], after[start])) start++;
  let end = 0;
  while (end < shortest - start && same(before[before.length - 1 - end], after[after.length - 1 - end])) end++;
  const windows = before.filter(line => line.endsWith('\r\n')).length;
  const newline = windows * 2 >= before.length - 1 ? '\r\n' : '\n';
  return [
    ...before.slice(0, start),
    ...after.slice(start, after.length - end).map(line => line.replace('\n', newline)),
    ...before.slice(before.length - end),
  ].join('');
}
