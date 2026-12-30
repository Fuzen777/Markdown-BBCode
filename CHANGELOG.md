# Changelog

## 0.4.0 - 2026-12-30

### Features

- **Split View** - Drag a tab to the right edge to work side by side. Open the same document in both panes to edit in different modes and optionally scroll them together.
- **Source Editor** - Source colors Markdown and YAML, folds sections, closes brackets and supports multiple cursors.
- **Copy As** - Copy and Cut in Visual give you Markdown in plain text apps and formatting in rich text apps. Right-click a selection to choose Markdown, Nexus BBCode, Steam BBCode, Rich Text or Unformatted.
- **Images** - Drag an image’s edges to resize it, change its alignment or open the gallery to zoom, pan and browse thumbnails.
- **Mermaid and Math** - Visual and Hybrid display Mermaid diagrams and LaTeX equations. Click either to edit it with a live preview.
- **Footnotes** - Jump from a footnote reference to its definition and back in Visual and Hybrid.
- **Highlights and Emoji** - Highlight text with `==text==` or `Ctrl+Shift+H`. Type `:` followed by a name to find an emoji.
- **Windows File Associations** - Choose which file types to register in Settings → General. Registration is off by default.

### Improved

- **Workspace** - Tabs share the title bar, and the left activity rail resizes its buttons as you drag its edge. Choose a custom editor width in View or Settings.
- **Preview Tabs** - Single-click files to browse them in one reusable tab. Folder names distinguish open files with the same name.
- **Document Navigation** - Switch modes without losing your place, hover over a local link to preview its destination or hover over a heading to copy its link.
- **Paths and Counts** - Click folders in the document path to navigate, and select text to see its word and character counts.
- **Code Blocks** - Search for a language, add a title, wrap long lines or collapse tall blocks.
- **Tables** - Headers stay visible as you scroll, and wide tables use the page margins before scrolling sideways.
- **Visual Editing** - Typed web addresses become links, Enter moves down a table column and unsupported blocks stay editable as source within the document.
- **Pasting** - Lists, tables and checkboxes keep their structure when you paste from other apps, without bringing along unwanted fonts and colors.
- **Large Documents** - Long documents open and save faster.
- **Appearance** - The theme switcher uses a circular transition that reverses on a second click and respects reduced motion.
- **Updates and Data** - Choose how the app checks for and installs updates, review what’s new and see where your data is stored.

### Fixed

- **Startup** - The window appears reliably when you launch the app.
- **Linked Images** - Visual preserves links and formatting around images when you edit a document.
- **Floating Outline** - The heading marks and popup sit together at the top right so you can move directly between them.
- **Source Selections** - Multiline highlighting stays inside the Page and Custom text columns.

## 0.3.0 - 2026-12-25

### Features

- **Settings Dialog** - Open Settings from the top bar or with `Ctrl+,` to configure theme, editor width, document outline, properties behavior, tab close buttons, ligatures, file linking depth, and Markdown linting in one place.
- **Markdown Linting & Folder Audit** - Enable optional Markdown linting in Settings to review issues in the right-side Lint tab, apply undoable fixes in one click, see BBCode export warnings by line, override read-only project configs or disable rules per file, and audit an entire folder at once.
- **Properties Panel** - Edit YAML front matter visually above Visual and Hybrid documents with typed fields (Text, Number, Checkbox, Date, Date & Time, List, and nested Objects), drag reordering, per-file BBCode Format (`Nexus`, `Steam`, or `Off`), Disabled Linting Rules, and Sync Output targets.
- **Auto-Sync Output Files** - Keep linked `.txt` or `.bbcode` files updated automatically on save in Exported BBCode, Plain Text, or Markdown format via the Properties panel or the opt-in Settings → General toggle for `.mdbbcode` files.
- **Custom Title Bar & Theme Switch** - The header now acts as the title bar with Windows 11 Snap Layouts over Maximize, an automatic More menu in narrow windows, and a theme button (left-click alternates Dark and Light; right-click returns to Auto) synced with Settings → General → Theme.
- **Table Sorting & Row Shortcut** - Click a column drag handle or right-click a column edge in Visual mode to sort rows ascending or descending by text or numeric value (negatives, decimals, decimal commas, currency, percentages, grouped thousands, and simple units, while keeping version columns in natural order), and press `Ctrl+Enter` in any cell to insert a row below.
- **Style Presets** - Save a heading or paragraph style (bold, italic, underline, color, font, quote, and centering) as a named preset from its block menu, apply it to one block, selected blocks, or every matching block in the document, and manage presets in Settings → Style Presets.
- **Nexus Fonts** - Pick any of Nexus Mods' 11 fonts from the formatting bar's Font menu, rendered in Visual and Hybrid and exported to or imported from Nexus `[font]` tags.
- **Format-Aware Toolbars** - Picking Nexus or Steam in a document's BBCode Format filters the formatting toolbar, selection bubble bar, and block menus to supported controls, with an ephemeral Show All button on the toolbar when you want everything back.
- **Quick Command Palette & Shortcuts Help** - Press `F1` to jump to headings (`#`), switch open tabs, or run commands (`>`), and open the searchable Keyboard Shortcuts dialog from the header `?` button or palette.
- **Workspace & Heading Links** - Type `@`, `[[`, or mid-line `#` to link workspace files, folders, wiki backlinks, and same-file or cross-file headings, then `Ctrl+Click` to open tabs, focus folders, or jump to headings (auto-expanding collapsed sections and prompting when duplicate headings share a name).
- **Collapsible Toggle Blocks** - Create Notion-style toggle blocks (including heading summaries) with `> ` or block menus, exporting cleanly as Nexus and Steam `[spoiler]` sections.
- **Underline & Typographic Ligatures** - Toggle underlined text with `Ctrl+U` or the toolbar (exporting as `[u]`), and configure automatic typographic ligatures (`->`, `!=`, `---`, and more) as Aesthetic, Replace, or Off in Settings → General.
- **Code Block Syntax Highlighting** - Labeled code blocks now display Dark and Light syntax highlighting across 24 languages (including BBCode, Diff, and Batch) in Visual and Hybrid modes.
- **Regular Expression Find & Replace** - Enable Regex mode (`Alt+R`) in Find & Replace with color-coded capture group highlights, substitution tokens (`$1`–`$9`), and a collapsible Regex Cheat Sheet (`?`).
- **Line Numbers** - Toggle 1-based source line numbers from the document bar, Settings → General, or the Command Palette (`F1`) across Source, Hybrid, and Visual modes.
- **Selection Formatting Menu & Color Swatches** - Press `Ctrl+/` with text selected in Visual or Hybrid to search formatting actions, 12 contrast-tuned named swatches (`Red`–`Gray`), up to 12 custom user-saved colors, and Nexus fonts; the same named and saved swatches appear in the toolbar Color dropdown, Bubble Bar, and Color Picker.
- **Drafts Panel & Undoable Discard** - Click Drafts to browse, reopen, or delete unsaved drafts individually or all at once, or right-click an unsaved tab for Discard Draft, with a 10-second Undo toast.
- **Diff View & 3-Way External Sync** - Non-conflicting disk changes merge automatically with a View Diff / Revert Sync banner, while intersecting conflicts open an interactive Unified or Side-by-Side Diff View with per-hunk resolution.
- **Folder Browser Actions** - Create subfolders (`New Folder Here` / `New Folder In Folder`), delete files and folders to the Windows Recycle Bin (`Delete` or right-click, confirming folders), press `F2` on any hovered entry from anywhere in the app to rename it, toggle Collapse Sibling Folders, and drag to reorder pinned folders.
- **HTML Blocks & Comments** - Documents with block HTML, inline tags, or `<!-- comments -->` open natively in Visual and Hybrid with sanitized previews, comment chips, and click-to-edit source boxes instead of falling back to Source.
- **Plain-Text Paste & Block Clipboard** - Paste stripped plain text with `Ctrl+Shift+V`, copy or cut selected blocks as Markdown in Visual and Hybrid, and use `Shift+Delete`, `Esc`, and `Ctrl+D` to delete, select, or duplicate blocks.
- **Cross-Tab & Cross-Mode Undo** - Per-tab undo and redo history (up to 100 steps) now persists across tab switches and Visual, Hybrid, and Source mode switches during your session.
- **Tab Pinning & Navigation** - Pin tabs to the start of the strip, reorder with drag-and-drop or `Shift+Page Up/Down`, cycle tabs with `Ctrl+Page Up/Down`, close back to the most recently used tab, reopen closed tabs with `Ctrl+Shift+T`, and right-click file tabs for Copy Path, Reveal In Explorer, or Show In Folder Browser.

### Improved

- **Large-Document Performance** - Editing, scrolling, searching, and autosaving large files (270 KB+) are noticeably faster across Visual, Hybrid (with lazy off-screen previews), and Source.
- **Online & Broken Image Handling** - Pasting extensionless image CDN links embeds them automatically, Retry Image works safely with signed URLs and falls back to an app-side fetch for hotlink-blocked hosts, Hybrid previews gain the image action pill, and linked images export as `[url][img]` in Nexus BBCode.
- **Nexus & Steam BBCode Output** - Nexus export now uses `[line]` dividers, single-spaced headings matching Visual blank lines, glued `[list][*]` openings, native `[table]` output, and `[right]` alignment; Steam export uses uniform single newlines around blocks, exports inline code as plain text with a lint warning, and imports `[table]` flags without misparsing bracketed prose.
- **Source-Preserving Code Conversion** - Turning one or more selected blocks (including tables, dividers, and HTML blocks) into a Code Block combines them into one block preserving raw Markdown and HTML with longer backtick fences when needed.
- **Visual & Hybrid Editing Ergonomics** - Switching between Visual and Hybrid keeps your current block in view, Hybrid collapses separator blank lines like Visual, `Alt+Up`/`Down` steps into and out of containers (`Shift+Alt+Up`/`Down` skips them), block menus add a typed Callout submenu and search filter, `Ctrl+Enter` toggles checkboxes and callouts, and browser spellcheck skips links, code, and raw HTML.
- **Folder Browser & Links** - Files show distinct type icons with hidden handled extensions, open-file dots sit beside icons, symlinks and directory junctions work directly in the tree, `Dist` and `Build` folders show when they contain readable files, and the tree refreshes on window focus.
- **Save As File Types** - Windows Save As now labels `.mdbbcode` files as Markdown BBCode Documents and defaults the file-type dropdown to the active document's extension.
- **App Icon & Brand Mark** - Unified the app icon and header brand mark around a monochrome Warm Amber `#` tile.

### Fixed

- **Blank Lines Around Tables** - Editing in Visual mode no longer doubles blank lines around tables, and previously doubled blank lines shrink back on the next edit.
- **Explorer Double-Click Handoff** - Double-clicking files in Windows Explorer now opens them reliably in an already-running window even if the app was launched from an elevated tool such as Everything.
- **Nested List Editing & Conversion** - Converting nested list items no longer deletes the list or following blocks, pressing `Enter` in nested lists no longer inserts literal `&nbsp;` text, and nested bullets no longer show excess vertical spacing or lost markers.
- **Copy-Paste Colors & Fonts** - Copying and pasting colored text or Nexus fonts in Visual mode no longer drops color formatting.
- **Tab Drag Cancellation** - Holding a dragged tab in place past autosave or external-file checks no longer cancels the drag.
- **Drag Handle Selection** - Clicking another block's drag handle and pressing `Esc` now switches block selection to that block cleanly in Visual and Hybrid.
- **Centered Block Movement & Spacing** - Moving blocks into or out of centered blocks and quotes keeps their alignment and single-newline Nexus spacing intact.
- **Split-Layout Windows Shortcuts** - `Ctrl` letter and punctuation shortcuts (`Ctrl+/`, `Ctrl+,`, `Ctrl+;`) now follow Windows virtual keys reliably on split layouts such as `BÉPO azerty-ctrl`.
- **Missing External Files & Visual Fallbacks** - Externally deleted open files no longer block closing clean tabs or quitting, inline code inside bold, italic, or links opens cleanly in Visual, and unopenable files show coded fallback notices in Source.
- **Portable Deploy & Tooltips** - Portable deployment gracefully closes elevated instances during updates, and hovering icon buttons no longer stacks duplicate native tooltips over app tooltips.

## 0.2.12 — 2026-11-24

1. Aligned the dark theme palette and CSS tokens strictly with the workspace shared `DESIGN.md`: zero-chroma neutral ladder (`#111111` page, `#171717` surface, `#262626` control, `#404040` active/border, `#a1a1a1` accent/secondary, `#f5f5f5` text, `#737373` muted), sparing Warm Amber signature (`#b45309` primary fill / `#f4b570` signature text), shared status tokens, Surface+Border tooltips, 60% black modal backdrops, tabular numerals, and 4 px thin neutral scrollbars, while keeping matching zero-chroma Light Mode.
2. Updated the `[M↓]` app icon card background and border (`#171717` / `#404040`) and glyph strokes (`#f5f5f5`) to remove slate chroma tinting.
3. Added the formal `App Declarations` and `Color System` specifications to the project `DESIGN.md`.
4. Fixed Nexus BBCode spacing to retain blank lines (`\n\n`) between regular paragraphs and between titles/headings and paragraphs while omitting blank lines (`\n`) before and after lists (including inside callouts/containers and extra blank line alignment).
5. Added Steam guide BBCode export, live preview, `.bbcode`/`.txt` file export and Steam BBCode import (`[h1]`–`[h3]`, `[strike]`, `[olist]`, `› ` flattened nested lists, `[table]`, `[hr][/hr]`, `[noparse]`, bare YouTube/Steam store/Workshop embeds and glued `[code]`) modeled on `Steam Markdown`, controlled by a persisted header `Nexus | Steam` switcher and enabled in legacy `.mdbbcode` Target properties.
6. Hardened `scripts/package.mjs` to detect elevated or path-hidden `Markdown BBCode.exe` instances locking the portable destination folder and abort cleanly with an actionable message instead of failing mid-copy with `EPERM`.

## 0.2.11 — 2026-11-24

1. Added middle-mouse-button (`auxclick`) tab closing (canceling cleanly if dragged off before release, ignoring right-clicks, preventing middle-click auto-scroll, and preserving draft recovery and the single-tab invariant).
2. Added persistent window size, position, and maximized/fullscreen state via `tauri-plugin-window-state` (stored inside `portable-data/window-state.json` when portable or app config directory when installed) paired with an automatic startup off-screen and taskbar rescue guard.
3. Added `--graceful-close` single-instance support for `npm run portable` hot-swaps so open instances save and exit cleanly without requiring direct Win32 window-handle access.

## 0.2.10 — 2026-11-23

1. Added the Notion-style `Width [Page | Full]` segmented toggle in the document bar (defaulting to an `800px` centered reading column across Visual, Hybrid, and Source modes while persisting the preference globally).

## 0.2.9 — 2026-11-23

1. Rebranded the application from `BBCode Editor` to `Markdown BBCode` across the interface, window title, executable (`Markdown BBCode.exe`), Tauri identifier (`com.fuzen777.markdown-bbcode`), single-instance lock and repository files.
2. Created and integrated the new `[M↓]` monogram app icon across generated desktop icons, installers and the top navigation bar brand mark.
3. Extracted the full commit and tag history (`v0.1.0`–`v0.2.8`) into its own standalone GitHub repository (`Fuzen777/Markdown-BBCode`).
4. Added dual Portable (`Portable.txt` / `portable-data`) and Windows per-user NSIS Installed (`%APPDATA%\Markdown BBCode` with legacy data migration) modes alongside one-click signed GitHub auto-updates (silent startup check, footer manual version check button, header `Update vX.Y.Z` button, pre-update save flush and conflict guard, NSIS updater plugin and SHA-256 + Ed25519 minisign verified portable `.zip` swap).
5. Updated `npm run portable` to deploy directly to `D:\Apps\Markdown BBCode\Markdown BBCode.exe` (gracefully closing and relaunching an already-open instance while keeping `portable-data` intact) and added `.github/workflows/release.yml` to build and sign official GitHub Releases only on explicit `workflow_dispatch` or `release/v*` tags.

## 0.2.8 — 2026-11-23

1. Added a resizable, collapsible left-side Folder Browser (`Ctrl+Shift+E`, open by default with a close button and persisted state/width) for quick navigation across standalone files and multi-mod monorepos without mandatory setup.
2. Added zero-setup navigation and workspace filtering in the Folder Browser: auto-follows the active file, supports clickable path breadcrumbs and parent climbing, remembers Pinned and Recent folders, locks pinned/chosen roots across outside tabs with one-click `Reveal Active File`, expands nested folders lazily, searches recursively, filters for `.md`, `.markdown`, `.mdbbcode`, `.txt`, and `.bbcode` (`Import` badge), and hides empty/asset-only directories by default behind an `All` toggle.
3. Added Light Explorer file actions (inline `+ New File` defaulting `.md` with overwrite protection, inline `Rename` syncing open tabs, context-menu `Reveal In Explorer`, `Copy Path`, `Open As Root`, `Pin`/`Unpin`, and folder drag-and-drop) plus smart `.txt` format auto-detection (opening Markdown/plain `.txt` directly for in-place editing while routing BBCode-tagged `.txt` and `.bbcode` through one-time Import).
4. Updated Nexus BBCode serialization to collapse standard Markdown block separators (`\n\n`) and container/callout breaks to single newlines (`\n`) so paragraphs and headings match Nexus Mods line rendering while preserving intentional extra blank lines (`\n\n\n` -> `\n\n`) and scroll-sync offsets.

## 0.2.7 — 2026-11-23

1. Centered gutter drag handles and `+` controls vertically on horizontal rules (`---` / `<hr>`) across both Visual and Hybrid modes, keeping hover locked across the approach band.
2. Added Obsidian-style line/item-level Live Preview inside active Hybrid blocks: cursor-touched lines reveal distinct raw syntax markers while sibling lines in lists, tasks, callouts, quotes and paragraphs render headings, bullets, interactive checkboxes, callout badges and border colors, dividers and inline formatting live without altering source on disk.
3. Improved Hybrid editing ergonomics with click-to-cursor placement near the clicked word, vertical `ArrowUp`/`ArrowDown` navigation across wrapped visual lines and adjacent blocks preserving column, boundary `Backspace`/`Delete` removal of top-level blank separators, direct task checkbox toggling and link hover/`Ctrl+Click` popovers in both previews and active blocks, click-below-last-block trailing creation and smart `Enter`/`Tab`/`Shift+Tab` list and quote continuation.
4. Added Visual-mode parity and responsiveness to Hybrid: incremental sibling DOM preservation across non-splitting edits, live-filtering `/` slash menu with aliases and Image insertion on any line, `Turn Into` submenu in Block Actions, multi-block `Wrap In` and `Delete`/`Backspace` removal, and the shared floating selection bubble bar.

## 0.2.6 — 2026-11-23

1. Prioritized Windows virtual keys (`VK_A`–`VK_Z`) over layout-shifted `event.key` characters for `Ctrl` shortcuts across Visual, Hybrid, and Source modes so split `Ctrl` drivers such as `BÉPO azerty-ctrl` match `Ctrl` shortcut keys reliably (including dead-key `Ctrl+Y` Redo).
2. Guarded Visual (TipTap/ProseMirror) and Hybrid (CodeMirror) keymaps against mismatched `Ctrl` letter misfires while leaving normal BÉPO typing, `AltGr` characters, and native clipboard shortcuts untouched.
3. Added process-tree timeout guards across automated test suites (`30s` unit tests, `120s` Playwright UI suite with a `20s` webServer startup limit and `maxFailures: 5`, and `60s` native smoke) so hung test runs terminate promptly.

## 0.2.5 — 2026-11-23

1. Expanded `/` slash and Turn Into options with Divider, Toggle (collapsed callout), Spoiler Block, Centered Block and Image plus short keyword aliases (`/h1`–`/h3`, `/todo`, `/ul`, `/ol`, `/hr`, `/div`, `/img`, `/toggle`, `/warn`, `/tip`), alongside an active-line `Type '/' for commands…` Visual placeholder.
2. Added cross-mode Smart URL Paste on selected text, link hover/caret popover (Open via validated desktop command, Copy, Edit, Unlink), expanded formatting bubble bar (`Turn Into`, color swatches, `Choose Color…`, `Clear Color`), Visual code block language/copy bar, image hover pill with URL/alt dialog and cross-mode shortcuts (`Ctrl+K`, `Ctrl+Shift+X`, `Ctrl+E`, `Ctrl+Alt+0`–`6`, `Alt+Up`/`Down`).
3. Added Visual table row/column drag handles (click for menu, pointer-drag to reorder with Header Row normalization), drag-to-nest list items and Callouts/containers, Shift/Ctrl+Click plus left-gutter marquee multi-block selection across Visual and Hybrid, and a right-side segmented Document Outline (`Off` / `Float` / `Dock`).
4. Created [TODO.md](TODO.md) tracking the deferred Quick Command Palette and wiki backlinks recognition.

## 0.2.4 — 2026-11-23

1. Added draggable splitter resize (with double-click reset and keyboard support) and bidirectional block-anchored scroll sync to the Nexus BBCode preview pane.
2. Added an `8 × 8` table size grid picker, active `Header Row` button state, hover `+` row/column append rails and edge-only right-click row/column menus while preserving native cell-interior context menus.
3. Fixed Visual drag handle jump-to-previous-block and broken drag bugs by replacing HTML5 DnD with pointer-event drag-and-drop and pure vertical hit-testing in both Visual and Hybrid modes, and gave Visual lists per-item handles that follow nested indentation.
4. Added Notion-style editing ergonomics: floating selection formatting bubble bar, hover-faded gutter controls with active block tint, `Tab`/`Shift+Tab` list indenting, `Ctrl+D` duplication, inline `/` triggers inside lists/callouts and click-below-last-block paragraph creation.

## 0.2.3 — 2026-11-23

1. Fixed Visual gutter overlap over block text, added a Turn Into divider and ensured Delete Block remains visible without clipping.
2. Added outside-click dismissal to Hybrid Insert/slash menus, boundary disabled states to Hybrid Block Actions and Enter-to-submit plus link editing/removal to link dialogs.
3. Added Hybrid and Source formatting parity: live toolbar indicators, toggleable inline styles, Clear formatting support and `Ctrl+B`/`Ctrl+I` shortcuts.
4. Added a contextual Visual table toolbar, inline callout type and folding selectors, toggleable live BBCode preview pane (`Ctrl+Shift+P`), cross-mode Find & Replace (`Ctrl+F`/`Ctrl+H`), window file drag-and-drop and footer word counts.

## 0.2.2 — 2026-11-23

1. Added icon-and-text entries to Turn Into, Block Actions, Insert and slash menus, including distinct heading-level symbols and block actions (Duplicate, Move Up, Move Down, Delete).

## 0.2.1 — 2026-11-23

1. Removed phantom Hybrid rows by separating real top-level blank lines into editable blocks and moving controls into the gutter.
2. Preserved source line endings and internal container spacing across editing and blank-line actions.
3. Replaced file, formatting and block controls with locally bundled Material Symbols Rounded icons and accessible hover/focus tooltips.

4. Corrected dependency lockfile version metadata to match the installed packages.

## 0.2.0 — 2026-11-23

1. Made ordinary .md files the default, with optional YAML and source-only autosave. Existing .mdbbcode files remain supported.
2. Removed automatic BBCode companions; Copy BBCode and explicit Export BBCode convert on demand with loss warnings and replacement protection.
3. Added tables, task lists and nested Obsidian callouts with titles and folding.
4. Added Visual block menus, drag reordering and slash insertion.
5. Added Hybrid editing: edit the whole enclosing block as highlighted Markdown while other blocks stay rendered, preserving untouched source.


## 0.1.4 — 2026-11-23

1. Added one-click application of the last-used text color with a split Color button.
2. Replaced the native picker with an in-app Hex/RGB/HSL picker and visual sliders; hex accepts an optional #.
3. Persisted last-applied color and input mode across launches, independently of selection styles.
4. Preserved Visual and Source selections across color picking, with validation and cancellation protection.

## 0.1.3 — 2026-11-23

1. Fixed ineffective regeneration for .mdbbcode files without metadata: Initialize Document Properties adds Nexus settings and generates output.
2. Replaced conversion retries with Fix Source when metadata or content needs correction.
3. Preserved document text and existing-output protection during initialization; added browser and native regression coverage.

## 0.1.2 — 2026-11-23

1. Added .mdbbcode documents with YAML format, version and export target metadata.
2. Added a visual Document Properties panel with a Nexus Mods target dropdown and reserved Steam option.
3. Preserved invalid metadata while pausing export, retained unknown fields/comments and supported Save As conversion from Markdown.
4. Added active formatting indicators and selection-aware heading styles, including mixed selections and undo updates.
5. Excluded portable runtime caches from development file watching to avoid locked-file failures.

## 0.1.1 — 2026-11-22

1. Replaced SCEditor with visual Markdown editing and raw Markdown Source.
2. Added one-way companion BBCode autosave and separate output failure status.
3. Added Discord-style spoilers and HTML wrappers for centered blocks and text colors.
4. Added one-time BBCode import with loss review and original-file protection.
5. Preserved legacy recovery as explicit pending imports with a session backup.
6. Added conversion, migration and paired-save regression coverage.

## 0.1.0 — 2026-11-22

Initial portable Windows implementation using Tauri and SCEditor.

1. Added tabbed local BBCode documents and single-instance file opening.
2. Added Visual/Source switching and Copy BBCode.
3. Added Nexus formatting controls, spoiler support, and Nexus list output.
4. Added autosave, recoverable drafts, atomic file replacement, and external-change conflict handling.
5. Added source protection for unsupported or lossy visual conversions.
6. Added system light/dark appearance, file shortcuts, portable settings, and build documentation.
