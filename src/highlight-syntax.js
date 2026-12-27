// ==> Section 1 - ==Highlight== Syntax (Node-safe) <==
// One highlight on one line; group 1 is its text. Spaces next to the inner side of the markers (`a == b`) and longer
// runs of `=` are plain text.
export const HIGHLIGHT_SPAN = /(?<![=\\])==(?![=\s])((?:[^=\n]|=(?!=))*?[^\s=\\])==(?!=)/;

export const HIGHLIGHT_WARNING = 'Highlights have no BBCode tag; highlighting was removed.';
