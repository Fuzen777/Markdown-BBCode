# Markdown BBCode

A fast Windows x64 Markdown editor with optional Nexus Mods and Steam BBCode export, available as both a portable executable and a per-user installer. Built with Tauri and Tiptap.

## Running And Updates

Extract the portable release folder into a writable location (or run the portable build in `D:\Apps\Fuzen\Markdown BBCode`) and launch **Markdown BBCode.exe**, or install via the signed Windows NSIS setup executable. Microsoft Edge WebView2 Runtime is required. Portable launches keep settings, recovery drafts, window size/position (`window-state.json`) and WebView2 data in `portable-data` beside the executable (enabled by `Portable.txt`); installed launches store data in `%APPDATA%\Markdown BBCode`. Keep `portable-data` intact when moving a portable folder. Window position and size restore automatically on launch (rescuing any off-screen or disconnected-monitor coordinates). Both modes check GitHub Releases silently on startup or on demand from the footer version button and provide a one-click header **Update** action that flushes clean open files first (and aborts if a file conflict exists) before verifying and applying the signed update.

The header doubles as the window's title bar: drag its empty space to move the window, double-click it to maximize, and use the Minimize, Maximize and Close buttons at the top right. The sun/moon switch beside them alternates Dark and Light on left click and returns to Auto (follow Windows) on right click; Settings › General › Theme offers the same three choices.

## Documents And Saving

1. Create ordinary `.md` files, or open `.md`, `.markdown`, `.mdbbcode` and Markdown/plain `.txt` documents in tabs.
2. **Save** names a draft. Named files autosave after a 750 ms typing pause. Only Markdown is saved; existing `.bbcode` files are untouched.
3. **Copy BBCode** converts the current document using the selected `Nexus` or `Steam` dialect. Nexus preserves blank lines (`\n\n`) between regular paragraphs and between titles/headings and paragraphs, separates consecutive headings with a single newline (`\n`), glues `[list]`/`[list=1]` openings and their first `[*]` item directly to preceding blocks (`...[list][*]...`) with `\n` after `[/list]`, and uses single newlines (`\n`) before and after `[hr]` dividers, `[quote]` blocks (including callouts), and `[code]` blocks (while keeping extra intentional blank lines). Steam generates Steam guide BBCode (`[h1]`–`[h3]`, `[strike]`, `[olist]`, `› ` flattened nested lists, `[table]`, `[hr][/hr]`, `[noparse]`, bare YouTube/Steam/Workshop embeds and glued `[code]`). **Export BBCode…** writes to a chosen `.bbcode` or `.txt` file and asks before replacing an existing file. Lossy conversions show warnings before export.
4. **Import BBCode** (and auto-detected Nexus or Steam BBCode-formatted `.txt` or `.bbcode` files) creates a one-time Markdown draft with formatting-loss review. The original file is protected.

Clean external changes and non-intersecting line additions or removals auto-sync automatically (with a **View Diff** / **Revert Sync** review banner). Intersecting external conflicts open an interactive Unified or Side-by-Side **Diff View** offering per-hunk **Keep Mine**, **Use Disk**, and **Keep Both** merging (`Apply Merged`) alongside **Load Disk Version**, **Keep My Edits**, or **Save As**. If an open file is deleted externally, the notice bar offers **Review Missing File** and **Close Tab**; clean tabs close and let the app quit without recreating the deleted file, while tabs with unsaved edits open **File Missing On Disk** (**Keep My Edits**, **Save As**, **Close Without Saving**, **Cancel**) before closing or quitting. Other save failures prevent closing until resolved. Unnamed drafts and open tabs recover after restart; snapshots are written after a 250 ms pause. Closed drafts are listed under **Drafts**, where they can be reopened or deleted (with **Undo**); right-click a draft's tab for **Discard Draft**. Changes since the latest successful write can be lost on abrupt power loss.

## Editing Modes

With linting enabled, trailing-space warnings wait until you leave the block or list item. In Settings → Linting, **Fix Trailing Spaces When Leaving a Block (MD009)** controls automatic cleanup. It defaults to on and follows the file's lint rules, including permitted Markdown line breaks.

| Mode | Behaviour |
| --- | --- |
| Visual | Formatted editing, Markdown paste parsing into formatted blocks/marks (`Ctrl+Shift+V` / `Ctrl+Shift+Insert` pastes plain stripped text), empty-selection online image URL auto-embedding (`referrerpolicy="no-referrer"`, broken `Retry Image` pill), universal block-start conversion (`## `, `- `, `1. `, `[] `, `> ` Toggle, `" ` Quote, plus combined Heading Toggles `<details><summary><hN>` with enlarged aligned chevrons), nested bullet/numbered lists under checkboxes, tight `Shift+Enter` heading splits (`# Heading\nParagraph`, including centered headings, blockquotes, and tables), `@` and `[[` workspace file/folder suggestions (`f `/`d ` shorthands, space-insensitive & smart space search, distinct file/folder icon chips vs plain external links, `Ctrl+Click` open/focus, `Open Folder` & `Reveal In Explorer`), Wiki Backlinks (`[[Page]]` / `[[Folder/]]` / `[[Page|Alias]]`), `<u>` Underline (`Ctrl+U`), selection-aware toolbar, `Ctrl+/` multi-block Turn Into without scroll jump, padded block selection overlays, type-to-filter `/`, `+ Insert`, and `Turn Into` searchbars, remaining in block selection across block actions / `Ctrl+Enter` / block `Ctrl+Z`, drag handles and slash insertion in an empty paragraph. |
| Hybrid | Click any block near a word to edit its Markdown with Obsidian-style Live Preview (cursor lines show raw syntax while sibling lines render live including `<u>` underlines, checkboxes/bullet/numbered lists highlight only the active item), interactive task checkboxes and `<details>` heading toggles, link popovers (`Open Folder` / `Reveal In Explorer`) and `Ctrl+Click` local file/folder navigation, `@`/`[[` file/folder suggestions (`f `/`d ` filters), broken-image retry, `Shift+Enter` hard breaks / tight heading splits, live-filtered `/`, `+ Insert`, and multi-block `Turn Into` searchbars, `Ctrl+/` and block `Turn Into`/`Wrap In` controls without scroll jumps (remaining in selection mode across actions / `Ctrl+Enter` / block `Ctrl+Z`), `Ctrl+U` underline, plain-text paste (`Ctrl+Shift+V` / `Ctrl+Shift+Insert`), and untouched source preservation. |
| Source | Edit the complete file, including optional YAML, plus `Ctrl+U` (`<u>`) underline, empty-selection online image URL auto-embedding (`![](url)`), `@`/`[[` file/folder suggestions (`f `/`d ` filters), and stripped plain-text paste via `Ctrl+Shift+V` / `Ctrl+Shift+Insert`. |

Visual block menus insert, duplicate, delete, move or change block types, and gutter handles center vertically on horizontal rules (`---`) in both Visual and Hybrid. `Alt+Up`/`Down` moves the selected Visual block, active Hybrid block or Source line (preserving heading formatting when moving past checkboxes or lists). Hybrid provides per-block/per-item actions (`Move Up`, `Move Down`, `Turn Into`, `Duplicate`, `Delete`), multi-block `Wrap In`/`Delete`, smart `Enter`/`Tab` list and quote continuation, `/` alias filtering and boundary `Backspace`/`Delete` across blank separators; `ArrowUp`/`ArrowDown` crosses wrapped lines and adjacent blocks while skipping only the first blank separator in consecutive blank runs (keeping extra intentional blanks reachable), and `Escape` restores the preview and selects the block or list item. Adjacent compatible lists follow Markdown rules and may merge into one list.

Visual edits can normalize Markdown. Merely opening a file or switching modes preserves it. Undo history resets when switching modes or tabs. Unsupported syntax remains available in Source or as raw Hybrid blocks.

## Formatting

Headings (with tight `Shift+Enter` splits), inline styles, links (`@` workspace suggestions and `Ctrl+Click` local file tabs), Wiki Backlinks (`[[Page]]` and `[[Page|Alias]]`, exported as display text with a BBCode warning), Notion-style Toggle blocks (`<details><summary>`, `> ` Toggle / `" ` Quote in Visual, exported as `[spoiler]`), web images (`referrerpolicy="no-referrer"`, empty-selection URL paste auto-embed, broken retry), lists, tasks, tables, quotes and code (including 4+ backtick ` ```` ` / tilde `~~~~` fences so backtick runs can be shown literally inside code blocks across Visual, Hybrid, and Source) are supported. Obsidian callouts accept types, custom titles, nested content and `+`/`-` folding markers:

```markdown
> [!warning]- Before Installing
> Back up your files.
```

Edit callout titles directly in Visual; use Hybrid or Source to change type and default folding. Clicking the folding control only changes the current view.

| Additional Format | Source |
| --- | --- |
| Inline Spoiler | `||Hidden text||` |
| Multiple-Paragraph Spoiler | Standalone `||` lines around paragraphs. |
| Center | `<div style="text-align: center">` around Markdown blocks, followed by `</div>`. |
| Color | `<span style="color: #e6a050">Text</span>` |
| Font (Nexus) | `<span style="font-family: Georgia">Text</span>`, limited to the fonts Nexus offers: Arial, Arial Black, Comic Sans MS, Courier New, Georgia, Impact, Sans-serif, Serif, Times New Roman, Trebuchet MS and Verdana. Any other font stays literal HTML. |

The Color swatch applies the last-used color; its arrow opens Hex/RGB/HSL controls. Hex accepts an optional #. Color and input mode persist across launches. Cancel leaves content unchanged. Selection is preserved across the picker in all modes.

The Font button opens a menu of the Nexus fonts, each shown in its own font, plus Default to remove it. Nexus export writes `[font=Georgia]…[/font]` and BBCode import reads it back; Steam has no font tag, so Steam export drops the font with a warning.

### Style Presets

Style a heading or paragraph once, then open its block menu (or press `F1` and pick `Style Presets…`, or select blocks and use the selection bar's Style Presets button) and choose `Save Style as Preset…`. The same menu applies a saved preset to that block or to every block of that type in the file, and `Update … From Block` saves a restyled block back into its preset. Each preset is offered in Nexus files, Steam files or any file, so one block type can have a preset per game or site. Applying a preset first clears the block's formatting, quote and centering included, then applies the preset's; it changes the Markdown itself (Ctrl+Z undoes it); manage presets in Settings › Style Presets.

## YAML And Export

Ordinary Markdown can contain arbitrary YAML without application-specific fields. In Visual and Hybrid, a collapsible Properties panel edits it as typed fields (text, numbers, checkboxes, dates, lists and nested objects) and writes clean YAML back; add one with `/properties` or `Ctrl+;`. The panel opens automatically for `.mdbbcode` files and surfaces a dedicated `BBCode Format` (`Nexus | Steam | Off`) switch backed by `bbcodeFormat: nexus | steam` to switch BBCode dialects per document (while `Off` follows the global dialect). Save As preserves source without adding metadata. Legacy `.mdbbcode` headers remain supported. Invalid metadata never prevents saving the source, but can prevent export.

BBCode is generated only on request. On Nexus, tables become readable text, tasks become lists and callouts become quotes. On Steam, tables use native `[table]` tags, nested lists flatten with `› ` prefixes, `h4`–`h6` downgrade to `[h3]`, colors and centered blocks are stripped with warnings, and standalone YouTube, Steam store and Workshop URLs stay bare for Steam embeds. Review export warnings and check final rendering on the target site. Arbitrary HTML and unsupported conversion syntax can block export. Images require web URLs; local attachment management is not included. The app works offline except for loading remote images.

## Keyboard Shortcuts

Right-click a document tab to pin or unpin it. Pins appear first and persist across restarts. Use **Close** in the tab menu to explicitly close a pin. **Reopen Closed Tab** restores files and unsaved drafts closed during the current run.

| Shortcut | Action |
| --- | --- |
| Ctrl+N | New Document |
| Ctrl+O | Open Files |
| Ctrl+S | Save / Name Draft |
| Ctrl+Shift+S | Save As |
| Ctrl+W | Close Tab (Or Middle-Click Tab) |
| Ctrl+Shift+C | Copy BBCode |
| Ctrl+B / Ctrl+I / Ctrl+U | Toggle Bold / Italic / Underline (Visual, Hybrid, Source) |
| Ctrl+K | Insert Or Edit Link (Visual, Hybrid, Source) |
| Ctrl+Shift+X | Toggle Strikethrough (Visual, Hybrid, Source) |
| Ctrl+E | Toggle Inline Code (Visual, Hybrid, Source) |
| Ctrl+Shift+V / Ctrl+Shift+Insert | Paste Without Formatting (Plain Text Across Visual, Hybrid, Source) |
| Ctrl+Z / Ctrl+Y | Undo / Redo (Ctrl+Shift+Z Also Redoes In Visual & Hybrid) |
| Ctrl+A | Select Document (Visual) Or Active Block (Hybrid) |
| Ctrl+Alt+0–6 | Paragraph, Headings 1–3, Task, Bullet, Numbered List (`> ` Toggle, `" ` Quote in Visual) |
| Shift+Enter | Hard Line Break (Or Tight Heading-To-Paragraph Split) |
| Ctrl+C / Ctrl+X / Ctrl+V with blocks selected | Copy or cut Markdown, or replace the selected blocks with clipboard text (Visual and Hybrid) |
| Ctrl+Page Up / Ctrl+Page Down | Previous / next document tab, wrapping at either end |
| Shift+Page Up/Down or Ctrl+Shift+Up/Down | Move the current tab left/right within its pinned or unpinned group |
| Ctrl+Enter in the editor | Toggle the current checkbox or collapsible callout. Source changes the saved callout marker. |
| Ctrl+Shift+T | Reopen the most recently closed tab |
| Tab on the first item of a list directly following another list (Visual) | Nest the item under the preceding list's last item. A nested checkbox lets the outer numbered list continue. |
| Ctrl+/ | Open Turn Into Menu (Visual & Hybrid, Including AZERTY / BÉPO `azerty-ctrl` `:` Key & `Shift+/`) |
| Alt+Up / Alt+Down | Move Selected Blocks Up / Down (Stepping Into And Out Of Containers) |
| Shift+Alt+Up / Shift+Alt+Down | Skip Past Whole Containers While Moving Blocks |
| Shift+Delete | Delete Current Block, List Item, Or Line |
| Esc (In Block Or After Handle Click) | Select Current Block Or Item (`Up`/`Down` To Move Selection, `Enter` To Edit, `Esc` To Clear) |
| Ctrl+D | Duplicate Active Block, List Item, Or Multi-Block Selection |
| F1 | Open Centered Quick Command Palette (`#` Headings, `>` Commands, Tabs, Modes, Preview, BBCode) |
| Ctrl+Shift+P | Toggle BBCode Preview Pane |
| Ctrl+Shift+E | Toggle Left Folder Browser |
| Ctrl+F / Ctrl+H | Find / Find And Replace |
| Tab / Shift+Tab in Find or Replace | Show Replace and switch between the two fields |
| Up / Down in Find or Replace | Previous / next match |
| Enter / Shift+Enter in Find | Next / previous match |
| Enter / Shift+Enter in Replace | Replace current match / previous match |
| Ctrl+Enter in either field | Replace all matches when Replace is visible |
| Alt+C / Alt+R / Esc in either field | Toggle Match Case / Toggle Regular Expressions / Close Find & Replace (`?` toggles the persisted Regex Cheat Sheet) |

Cross-mode `Ctrl` shortcuts strictly resolve letters from Windows virtual keys (`VK_A`–`VK_Z`) when present and match punctuation (`Ctrl+/`, `Ctrl+,`, `Ctrl+;`) by layout-safe virtual keys, so split `Ctrl` layouts such as `BÉPO azerty-ctrl` trigger the intended shortcuts without BÉPO OEM remaps (like `:`→`h`, `!`→`f`, `^`→`z`, `$`→`w`) hijacking commands—while standard QWERTY, AZERTY, standard BÉPO, normal typing, `AltGr` characters, and native clipboard actions keep working normally.

Use Windows **Open With** to associate files with the executable at its permanent location. Subsequent launches open tabs in the existing window. No association changes automatically. Older BBCode recovery is offered for explicit import and backed up as `session-v1-backup.json`.

## Development

Requires Node.js, Rust's Windows MSVC toolchain, Visual Studio C++ Build Tools and WebView2.

```powershell
npm ci
npm run tauri dev
npm test
npm run test:ui
npm run lint
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run portable
npm run build:installer
npm run test:native
```

Browser tests use installed Microsoft Edge. Automated test runners enforce process-tree timeout guards (`30s` unit tests, `270s` Playwright UI with a `20s` server startup limit, and `60s` native smoke). `npm run portable` deploys directly to `D:\Apps\Fuzen\Markdown BBCode\Markdown BBCode.exe`, staging the portable files before requesting a graceful close and opening the published app after every successful deployment. A copy running as administrator (for example started from Everything) is closed too, after one Windows admin prompt; if a save or conflict dialog keeps it open for 10 seconds, or the prompt is declined, nothing is replaced. Signed GitHub Releases (NSIS installer, portable archive and updater manifests) build via `.github/workflows/release.yml` only on manual dispatch or `release/v*` tags. Build the frontend before Rust checks on a clean checkout. Close other instances before running the isolated native smoke test.

## Hybrid Blank Lines And Icons

Hybrid shows each real top-level blank line as its own editable row. Click it to type, or use its gutter menu to duplicate, delete or move it. Lists, callouts and code retain their internal blank lines. Controls sit in the gutter without adding empty rows. Moving or removing separators can change how Markdown groups paragraphs and lists.

File and formatting buttons use Google Material Symbols Rounded icons bundled with the app (alongside `NexusMods.svg`, `Steam.svg`, and multi-color IDE-style MIT `file_*.svg` type icons for Folder Browser and link-picker entries). Hover or focus a button to see its action and shortcut, or click `?` in the header (`F1` palette) for the filterable Keyboard Shortcuts Help dialog. Icons work offline; their Apache 2.0 license is included in the licenses folder.

Block-type and block-action entries in Turn Into, Block Actions, Insert and slash menus support typing to filter and show matching icons alongside their text, including distinct Heading 1, 2 and 3 symbols.

## Shortcuts, Preview, Outline And Search

Drag a tab or Folder Browser entry to preview its landing position with smooth animated sibling displacement. Dropping onto the middle of a folder moves the entry into it on disk. Left-click a file to replace the current tab or middle-click to open a foreground tab. Pinned tabs stay open when you left-click another file. Right-click a tab to pin, unpin, close, discard an unsaved draft, or—on saved files—`Copy Path`, `Reveal In Explorer`, or `Show In Folder Browser`. Right-click in the Folder Browser for its item menu.

Use `Ctrl+Shift+E` (or the header toggle and close button) for the resizable left Folder Browser to open mod workspaces cleanly: it auto-follows active files, climbs breadcrumbs up to a monorepo root, remembers Pinned and Recent folders, hides non-text asset folders (including asset-only `Dist`/`Build`, while keeping `Dist`/`Build` folders visible whenever they contain readable files or symlinks) unless `All` is enabled, treats symlinks, NTFS directory junctions, and hard links pointing to readable files or folders natively (preserving workspace paths and links on save), refreshes automatically whenever Markdown BBCode becomes the active window, shows distinct multi-color file-type icons with hidden file extensions (keeping full paths in tooltips), displays open-file dots beside the file icon, focuses already-open tabs instead of duplicating them, marks `.bbcode` files with an `Import` badge, auto-detects BBCode vs Markdown/plain `.txt` files on open, filters recursively, and supports `@`/`[[` workspace file linking (configurable `Subfolder Depth` and `Parent Folders Up` in Settings › General), `+ New File`, `New Folder Here` (right-click a folder, or `New Folder In Folder` on a file), inline `Rename` (context menu, or hover a row and press `F2`, even while typing in the editor), `Reveal In Explorer`, `Copy Path`, and dropping folders onto the window. Use `Ctrl+F` to search and `Ctrl+H` to replace across Visual, Hybrid and Source (highlighting every match in amber, coloring Regex capture groups `$1`–`$4` alongside `$1..$4` pills, framing and centering the active result while auto-expanding collapsed toggles/callouts, with `Alt+R` Regular Expressions, the persisted `?` Regex Cheat Sheet, and `Esc` to close), paste an HTTP(S) URL onto selected text to wrap a link directly, toggle the globally persisted right-side Document Outline (`Off`, `Float` edge ticks or `Dock` sidebar) to jump between headings, switch editor width between capped `Page` (`800px` centered default) and `Full` via the document bar `Width` toggle across Visual, Hybrid and Source, `Tab`/`Shift+Tab` to indent list items, or toggle the resizable, scroll-synced Nexus/Steam BBCode preview pane with `Ctrl+Shift+P`. Drop `.md`, `.markdown`, `.mdbbcode`, `.bbcode`, `.txt` files or folders directly onto the window to open or import them. Use the Table toolbar grid, hover `+` rails, row/column drag handles or border right-click menus for table edits, hover links, code blocks or images in Visual mode (or hover/`Ctrl+Click` links and toggle task checkboxes directly in Hybrid) for quick inline controls, Shift/Ctrl+Click or gutter-marquee handles for multi-block operations (`Move`, `Duplicate`, `Wrap In`, `Delete`, `Alt+Up/Down` entering/leaving containers and `Shift+Alt+Up/Down` skipping them, staying in block-selection mode afterward), click a block handle then press `Esc` to enter block selection, hover `Callout ▸` or type inside `/`, `+ Insert`, and `Turn Into` menus to pick specific callout types directly, click anywhere inside a Hybrid block to land the cursor near that word, and select text in Visual or Hybrid mode for the expanded formatting bubble bar.

To check Markdown style, dock the Outline (`Dock`) and switch its header to the `Lint` tab, then choose `Enable Linting`. markdownlint then checks the open document in the background shortly after you stop typing, groups problems by rule, and jumps to a problem when you click it. The footer shows the problem count (click it to open the Lint tab); the eye-off button in the Lint tab turns linting off again. Linting is off by default and loads nothing until enabled; documents over 300 KB are linted only when you click `Lint Now`.

Open Settings with the gear button or `Ctrl+,`. `General` repeats the dialect, width and outline switches and configures `Tab Close Button` (`On Hover` / `Off`, with closing active tabs switching back in MRU order), `Ligatures` (`Off | Replace | Aesthetic`, default `Aesthetic`), and `File Linking` (`Subfolder Depth` / `Parent Folders Up`). `Linting` sets the lint delay, the large file threshold and the rule preset, and lists every markdownlint rule: search or filter them, turn rules on or off, mark them as `Error` instead of `Warning`, change their options or `Reset` them; right-click any `MDxxx` rule in the Lint panel (`Disable MDxxx For This File`) or pick from `Disabled Linting Rules` in Properties to save per-file `lintDisable` exclusions. If a `.markdownlint.jsonc` or `.markdownlint.json` file sits in the document's folder or a parent folder, its rules are used instead and Settings shows them as read-only.

While linting is on, blocks (and only the offending items inside lists) with problems get a thin amber or red mark at their left edge in Visual and Hybrid, the block you are editing in Hybrid underlines each problem (hover it for details), and the floating outline shows problem ticks. Turn these off with `Show Inline Markers` in Settings. Problems markdownlint can repair show a `Fix` button, and `Fix All` in the Lint tab repairs them all at once. You can undo a fix with `Ctrl+Z` (and redo it with `Ctrl+Y`) in Source and Visual. In the rare case Visual cannot apply a fix in place, it asks before reloading; tick `Don't Show This Again` to skip that question, and bring it back under Settings > Prompts.

The Lint tab also lists what your Nexus or Steam export would drop or change (for example Steam has no heading below level 3), under `BBCode (Nexus)` or `BBCode (Steam)`. By default this only happens for `.mdbbcode` files; choose `All Markdown Files` or `Off` under `BBCode Export Warnings` in Settings. To turn it on or off for one file, use `BBCode Warnings For This File` in the Lint tab: it saves `bbcodeLint: true` (or `false`) in that file's front matter, which wins over the global setting. Switch the Lint tab to `Folder` to check every Markdown file under the folder open in the Folder Browser: it runs only when you open it or press the refresh button, can be cancelled, and opens a file at the problem when you click it.
