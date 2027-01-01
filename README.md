# Markdown BBCode

*A visual Markdown editor that opens before you forget what you wanted to change.*

*Also speaks Nexus and Steam BBCode, so you don’t have to.*

<img width="3840" height="2088" alt="image" src="https://github.com/user-attachments/assets/e644334b-fe9f-43cc-abe9-4c1296780afa" />

Good visual Markdown editors are few and far between : the ones worth using are either paid or missing basics. For heavy projects I reach for OpenKnowledge, but it’s slow to open when I just want to hop in, edit a file, and hop out. On top of that, I couldn’t find a single accurate BBCode editor for Nexus Mods or Steam – Steam gives you zero visual help, Nexus has no clean way to bring in a local doc, and writing BBCode by hand when Markdown exists is a chore.

Markdown BBCode is a fast Windows visual Markdown editor built to work on its own, without needing Obsidian or a vault setup (though it plays nicely with Obsidian folders if you already use one). Ordinary `.md` files are the default ; Nexus and Steam BBCode sit on top as an optional export whenever a file needs it.

One place it pays off every day is editing docs alongside coding agents. Normally that turns into a conflicts nightmare ; here, clean changes autosave and merge live by themselves, and colliding lines open a diff view where you pick what stays. For mod pages and guides, you keep one local `.md` or `.mdbbcode` file, use Markdown plus the extra formatting BBCode supports, and either copy Nexus BBCode straight out or sync a `.txt` ready for Steam Workshop uploads.

Open a file or drop a folder on the window and go from there – press **?** in the header for keyboard shortcuts or **F1** for the command palette. Below is a quick tour ; [FEATURES.md](FEATURES.md) has the full breakdown if you want every detail.

*So far I’ve only tested Markdown BBCode myself, with no outside user reports yet. Rougher areas are noted in their sections below.*

## Three Editing Modes

Switch freely between visual editing, live preview, and raw source on the same Markdown file.

- **Visual** - Block-based editing with drag handles, `/` and `+` insert menus, **Turn Into** (`Ctrl+/`), tables with row and column controls, Notion-style toggles, Obsidian callouts, inline spoilers, colors, and syntax-highlighted code blocks. Paste a Markdown snippet or an image URL and it turns straight into formatted blocks ; use **Ctrl+Shift+V** when you want plain text instead.
- **Hybrid** - Click any block to edit its raw Markdown in place with Obsidian-style live preview, while every untouched block in the file stays byte-for-byte as it was. *Still rough around the edges.*
- **Source** - The raw `.md` file as-is, YAML front matter included, with the same formatting shortcuts, search, and workspace links.

## Live Sync and Workspace Tools

Named files autosave shortly after you stop typing, and unnamed tabs stay recoverable under **Drafts** even if you close them or restart the app.

- **Live External Sync** - When a coding agent or another editor updates an open file on disk, non-overlapping edits merge in automatically with a **View Diff** / **Revert Sync** bar. When both sides touched the same lines, a unified or side-by-side diff lets you keep your version, take disk, or merge hunk by hunk.
- **Folder Browser** - Toggle the left sidebar (**Ctrl+Shift+E**) to work across a whole folder or monorepo : pinned and recent folders, drag-to-reorder, recursive filtering, inline rename (**F2**), Recycle Bin delete, and symlink support.
- **Linking and Navigation** - Type `@`, `[[`, or `#` to link workspace files, folders, and headings, then **Ctrl+Click** to jump straight to them (and expand collapsed toggles or callouts on the way). Pin tabs, cycle them with **Ctrl+Page Up/Down**, switch between centered **Page** and **Full** width, or dock the right-side **Outline**.
- **YAML Properties** - Files with front matter (or any doc after **Ctrl+;**) get a collapsible **Properties** panel for editing text, numbers, dates, checkboxes, and tag lists without touching unknown keys or comments.
- **Find, Replace and Linting** - Cross-mode **Ctrl+F** / **Ctrl+H** supports regular expressions with color-coded capture groups and a built-in regex cheat sheet. Opt-in `markdownlint` (off until enabled in the docked right pane’s **Lint** tab) flags style issues inline, reads project `.markdownlint.json` configs, offers **Fix** / **Fix All**, and can audit an entire folder on demand.

## Nexus Mods and Steam BBCode

Ordinary `.md` files stay plain Markdown ; BBCode is only generated when you ask for it. Switch a document’s **BBCode Format** in the **Properties** panel (or use a `.mdbbcode` file) to filter the toolbar to what that site actually supports and surface export warnings early. *Nexus export is working well as far as I can tell ; Steam still needs work.*

- **Live Preview and Export** - Press **Ctrl+Shift+P** for a scroll-synced BBCode preview pane, **Ctrl+Shift+C** to copy BBCode for Nexus or Steam, or **Export BBCode…** to write a `.bbcode` or `.txt` file. Anything a target site can’t represent cleanly (such as callouts or tasks on Nexus, or colors, fonts, and `h4`–`h6` headings on Steam) shows a warning before export.
- **BBCode Extras in Markdown** - Supports centered blocks, colored text (with saved swatches), inline and multi-paragraph `||spoilers||`, toggle blocks (exported as `[spoiler]`), and Nexus’s 11 fonts right inside Markdown.
- **Style Presets** - Style a heading or paragraph once, save it as a preset from its block menu or **F1**, and reapply it to a single block or every matching block in the file – scoped to Nexus, Steam, or all files.
- **One-Time Import** - Open or drop an existing `.bbcode` or BBCode-formatted `.txt` file to turn it into a Markdown draft with a formatting-loss review, without modifying the original file.

## Technical

### Install

Grab either the per-user `-setup.exe` installer or the `-portable-win-x64.zip` archive from the [latest release](https://github.com/Fuzen777/Markdown-BBCode/releases/latest). Both check GitHub Releases for signed updates and update themselves from the header’s **Update** button.

- **Installed** - Runs for your Windows account only (no admin rights) and stores settings and drafts in `%APPDATA%\Markdown BBCode`.
- **Portable** - Extract into any writable folder and run `Markdown BBCode.exe`. Because `Portable.txt` sits beside the executable, settings, drafts, and app data stay in a local `portable-data` folder.

You can associate `.md` or `.mdbbcode` files through Windows **Open With** ; subsequent launches open new tabs in the running window.

### Requirements

Windows 64-bit with Microsoft Edge WebView2 Runtime (built into Windows 11).

### Known Limitations

- Images must use web URLs ; local image uploads and attachment management aren’t included.
- Editing in Visual mode can normalize Markdown syntax ; opening a file or switching modes without editing leaves it untouched.
- Always check final BBCode rendering on Nexus Mods or Steam after exporting, since both sites handle edge cases in their own way.

### Building

Requires [Node.js](https://nodejs.org/), [Rust](https://rustup.rs/) (MSVC), Visual Studio C++ Build Tools, and WebView2.

```powershell
npm ci
npm run tauri dev
```

`npm test`, `npm run lint`, `npm run build`, and `cargo test --manifest-path src-tauri/Cargo.toml` cover the main checks ; `npm run portable` packages a portable build and `npm run build:installer` creates the NSIS installer.

### Credits

Built with [Tauri](https://tauri.app/), [Tiptap](https://tiptap.dev/), [CodeMirror](https://codemirror.net/), [React](https://react.dev/), [markdownlint](https://github.com/DavidAnson/markdownlint), and Google’s Material Symbols Rounded icons (Apache 2.0, see [licenses/Material-Symbols-LICENSE.txt](licenses/Material-Symbols-LICENSE.txt)). The theme button’s icons are from [Lucide](https://lucide.dev/) (ISC, see [licenses/Lucide-LICENSE.txt](licenses/Lucide-LICENSE.txt)).

Markdown BBCode is licensed under [MIT](LICENSE).
