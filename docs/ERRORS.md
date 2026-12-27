# Error Codes

> [!abstract]
> Stable codes the app shows when it cannot do something with a document. Codes are never renumbered or reused; add new ones at the end of their table. `src/editor-errors.js` owns the editor fallback codes.

## Editor Fallback (MBB-VISUAL / MBB-HYBRID)

When a document cannot open in Visual (`MBB-VISUAL-…`) or Hybrid (`MBB-HYBRID-…`), the editor shows it in Source instead, with an error notice such as:

> [!quote]
> Visual mode can't open this document (MBB-VISUAL-004: invalid YAML front matter). Source view keeps it unchanged.

The source is untouched and saving keeps working. Line numbers count from the top of the file, front matter included, and are shown when the parser can place the problem.

| Number | Reason | Typical cause |
| --- | --- | --- |
| 001 | Incompatible inline formatting | Two inline marks the schema cannot combine on the same text (the notice names them, e.g. `bold + code`). Bold, italic, strike, link, spoiler and color now combine with inline code, so this should not occur for ordinary Markdown, and a block with such marks opens as an editable raw block. |
| 002 | Unsupported or unfinished HTML | No longer raised: block HTML opens as a rendered, sanitized HTML block and `<!-- comments -->` as comment chips, and inline tags such as `Started <name>` or `<kbd>` open as literal text. Kept so the number is never reused |
| 003 | Reference link definitions | No longer raised: `[label]: https://…` definitions open as an editable raw block. Kept so the number is never reused |
| 004 | Invalid YAML front matter | A front matter block that is not valid YAML or not a mapping |
| 005 | Unsupported document structure | No longer raised for a single block, which opens as an editable raw block instead. Kept so the number is never reused |
| 099 | Unexpected parse error | Anything unclassified; please report it with the document |
