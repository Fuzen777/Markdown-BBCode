// ==> Section 1 - Folder Browser Desktop Fixture <==
import { test } from '@playwright/test';
import { expect } from './source-field.js';

async function installFilesystemBridge(page, { dirs = [], files = {}, session = null } = {}) {
  await page.addInitScript(({ dirs, files, session }) => {
    let callbackId = 0;
    let revisionCounter = 1;
    const callbacks = {};
    const eventHandlers = {};
    const fileMap = {};
    for (const [p, raw] of Object.entries(files)) {
      const entry = typeof raw === 'string' ? { content: raw, kind: null } : raw;
      fileMap[p] = { path: p, content: entry.content, kind: entry.kind ?? null, revision: String(++revisionCounter) };
    }
    const dirSet = new Set(['C:\\', ...dirs]);
    for (const p of Object.keys(fileMap)) {
      let cursor = p.slice(0, p.lastIndexOf('\\'));
      while (cursor && cursor.length >= 2) {
        const dirPath = /^[A-Za-z]:$/.test(cursor) ? cursor + '\\' : cursor;
        dirSet.add(dirPath);
        const idx = cursor.lastIndexOf('\\');
        if (idx <= 0) break;
        cursor = cursor.slice(0, idx);
      }
    }

    const norm = p => {
      let c = String(p || '').replace(/^\\\\\?\\/, '').trim();
      if (/^[A-Za-z]:\\?$/.test(c)) return c[0] + ':\\';
      return c.replace(/[\\/]+$/, '');
    };
    const parentOf = p => {
      const c = norm(p);
      if (/^[A-Za-z]:\\$/.test(c)) return null;
      const idx = c.lastIndexOf('\\');
      if (idx < 0) return null;
      return idx === 2 ? c.slice(0, 3) : c.slice(0, idx);
    };
    const kindOf = (p, explicitKind = null) => {
      if (explicitKind) return explicitKind;
      const lower = p.toLowerCase();
      if (/\.(md|markdown|mdbbcode)$/.test(lower)) return 'markdown';
      if (lower.endsWith('.txt')) return 'txt';
      if (lower.endsWith('.bbcode')) return 'bbcode';
      return null;
    };
    const ignored = name => name.startsWith('.') || ['node_modules', 'target', '__pycache__', 'portable-data'].includes(name.toLowerCase());
    const hasReadableDescendant = (dirPath, depth = 4) => {
      if (depth <= 0) return false;
      const dirKey = norm(dirPath).toLowerCase();
      for (const fp of Object.keys(fileMap)) {
        if (norm(parentOf(fp)).toLowerCase() === dirKey && kindOf(fp, fileMap[fp].kind)) return true;
      }
      for (const dp of dirSet) {
        if (norm(parentOf(dp)).toLowerCase() === dirKey) {
          const name = dp.split('\\').at(-1);
          if (!ignored(name) && hasReadableDescendant(dp, depth - 1)) return true;
        }
      }
      return false;
    };

    const storedSession = JSON.parse(localStorage.getItem('seedFolderSession') || 'null');
    window.fsMock = {
      files: fileMap,
      dirs: dirSet,
      session: session ?? storedSession,
      pendingPaths: [],
      pickedOpen: null,
      revealedPaths: [],
      deletedPaths: [],
      emit(name, payload = null) { callbacks[eventHandlers[name]]?.({ event: name, payload }); },
    };

    window.__TAURI_INTERNALS__ = {
      transformCallback(callback) { callbacks[++callbackId] = callback; return callbackId; },
      unregisterCallback(id) { delete callbacks[id]; },
      async invoke(command, args = {}) {
        if (command === 'plugin:event|listen') { eventHandlers[args.event] = args.handler; return ++callbackId; }
        if (command === 'plugin:event|unlisten') return;
        if (command === 'plugin:dialog|open') return window.fsMock.pickedOpen;
        if (command === 'plugin:dialog|save') return window.fsMock.savePath || null;
        if (command === 'load_session') return structuredClone(window.fsMock.session);
        if (command === 'save_session') {
          window.fsMock.session = structuredClone(args.session);
          localStorage.setItem('seedFolderSession', JSON.stringify(window.fsMock.session));
          return;
        }
        if (command === 'take_pending_paths') return window.fsMock.pendingPaths.splice(0);
        if (command === 'open_external_url' || command === 'finish_close') return;
        if (command === 'app_runtime_info') return { version: '0.2.12', isPortable: true, executablePath: '', installStatus: 'portable', dataLocation: 'local', dataFolder: 'D:\\Apps\\Markdown BBCode\\data', otherDataFolder: '', canUseLocalData: true };
        if (command === 'plugin:fuzen-updater|get_state') return { phase: 'upToDate', mode: 'notify', copyKind: 'portable', canSelfUpdate: true, currentVersion: '0.2.12', targetVersion: null, downloadedBytes: 0, lastCheckedAt: null, idleTimeoutSecs: 30 };
        if (command.startsWith('plugin:fuzen-updater|')) return null;
        if (command === 'set_updater_busy' || command === 'open_data_folder' || command === 'move_data_location') return null;
        if (command === 'reveal_in_explorer') { window.fsMock.revealedPaths.push(args.path); return; }
        if (command === 'path_info') {
          const clean = norm(args.path);
          const fMatch = Object.keys(fileMap).find(k => norm(k).toLowerCase() === clean.toLowerCase());
          if (fMatch) return { path: fileMap[fMatch].path, exists: true, isDir: false, kind: kindOf(fileMap[fMatch].path, fileMap[fMatch].kind) };
          const dMatch = [...dirSet].find(d => norm(d).toLowerCase() === clean.toLowerCase());
          if (dMatch) return { path: dMatch, exists: true, isDir: true, kind: null };
          return { path: clean, exists: false, isDir: false, kind: null };
        }
        if (command === 'list_directory') {
          const cleanRoot = norm(args.path);
          const exists = [...dirSet].some(d => norm(d).toLowerCase() === cleanRoot.toLowerCase());
          if (!exists) throw { kind: 'missing', message: 'Folder no longer exists.' };
          const entries = [];
          for (const dp of dirSet) {
            if (norm(parentOf(dp)).toLowerCase() === cleanRoot.toLowerCase()) {
              const name = dp.split('\\').at(-1);
              if (!args.showAll && ignored(name)) continue;
              const hasReadable = ignored(name) ? false : hasReadableDescendant(dp, 4);
              const kept = (args.keep || []).some(item => norm(item).toLowerCase() === norm(dp).toLowerCase());
              if (!args.showAll && !hasReadable && !kept) continue;
              entries.push({ name, path: dp, isDir: true, kind: null, hasReadable });
            }
          }
          for (const fp of Object.keys(fileMap)) {
            if (norm(parentOf(fp)).toLowerCase() === cleanRoot.toLowerCase()) {
              const kind = kindOf(fp, fileMap[fp].kind);
              if (!kind) continue;
              entries.push({ name: fp.split('\\').at(-1), path: fp, isDir: false, kind, hasReadable: true });
            }
          }
          entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
          return { root: cleanRoot, parent: parentOf(cleanRoot), entries, truncated: false };
        }
        if (command === 'search_directory') {
          const cleanRoot = norm(args.root).toLowerCase();
          const q = String(args.query || '').trim().toLowerCase();
          if (!q) return [];
          const hits = [];
          for (const fp of Object.keys(fileMap)) {
            const lower = norm(fp).toLowerCase();
            if (!lower.startsWith(cleanRoot + '\\')) continue;
            const rel = lower.slice(cleanRoot.length + 1);
            if (rel.split('\\').some(seg => ignored(seg))) continue;
            const kind = kindOf(fp, fileMap[fp].kind);
            if (!kind) continue;
            const name = fp.split('\\').at(-1);
            if (name.toLowerCase().includes(q) || rel.toLowerCase().includes(q)) {
              hits.push({ name, path: fp, isDir: false, kind, hasReadable: true });
            }
          }
          return hits;
        }
        if (command === 'index_workspace_files') {
          const roots = Array.isArray(args.roots) ? args.roots : [];
          const maxDepth = typeof args.maxDepth === 'number' ? args.maxDepth : 5;
          const maxFiles = typeof args.maxFiles === 'number' ? args.maxFiles : 5000;
          const seen = new Set();
          const indexed = [];
          for (const root of roots) {
            const cleanRoot = norm(root);
            const cleanLower = cleanRoot.toLowerCase();
            const prefix = cleanLower.endsWith('\\') ? cleanLower : cleanLower + '\\';
            for (const dp of dirSet) {
              if (indexed.length >= maxFiles) break;
              const lower = norm(dp).toLowerCase();
              if (!lower.startsWith(prefix)) continue;
              const rel = dp.slice(cleanRoot.replace(/[\\/]+$/, '').length + 1);
              const parts = rel.split(/[\\/]/).filter(Boolean);
              if (!parts.length || parts.length - 1 > maxDepth) continue;
              if (parts.some(seg => ignored(seg))) continue;
              if (seen.has(`dir:${lower}`)) continue;
              seen.add(`dir:${lower}`);
              indexed.push({ name: parts.at(-1), path: dp, relPath: rel.replace(/\\/g, '/'), kind: 'folder', isDir: true });
            }
            for (const fp of Object.keys(fileMap)) {
              if (indexed.length >= maxFiles) break;
              const lower = norm(fp).toLowerCase();
              if (!lower.startsWith(prefix)) continue;
              const rel = fp.slice(cleanRoot.replace(/[\\/]+$/, '').length + 1);
              const parts = rel.split(/[\\/]/).filter(Boolean);
              if (!parts.length || parts.length - 1 > maxDepth) continue;
              if (parts.slice(0, -1).some(seg => ignored(seg))) continue;
              const kind = kindOf(fp, fileMap[fp].kind);
              if (!kind || seen.has(`file:${lower}`)) continue;
              seen.add(`file:${lower}`);
              indexed.push({ name: parts.at(-1), path: fp, relPath: rel.replace(/\\/g, '/'), kind, isDir: false });
            }
          }
          indexed.sort((a, b) => a.relPath.toLowerCase().localeCompare(b.relPath.toLowerCase()));
          return indexed;
        }
        if (command === 'create_file') {
          const clean = norm(args.path);
          if (Object.keys(fileMap).some(k => norm(k).toLowerCase() === clean.toLowerCase())) {
            throw { kind: 'exists', message: 'A file with that name already exists.' };
          }
          const snap = { path: clean, content: args.content || '', revision: String(++revisionCounter) };
          fileMap[clean] = snap;
          return structuredClone(snap);
        }
        if (command === 'create_directory') {
          const clean = norm(args.path);
          const taken = [...dirSet, ...Object.keys(fileMap)].some(item => norm(item).toLowerCase() === clean.toLowerCase());
          if (taken) throw { kind: 'exists', message: 'An item with that name already exists.' };
          dirSet.add(clean);
          return clean;
        }
        if (command === 'rename_path') {
          const oldNorm = norm(args.oldPath);
          const newNorm = norm(args.newPath);
          if (Object.keys(fileMap).some(k => norm(k).toLowerCase() === newNorm.toLowerCase()) && oldNorm.toLowerCase() !== newNorm.toLowerCase()) {
            throw { kind: 'exists', message: 'An item with that name already exists.' };
          }
          const key = Object.keys(fileMap).find(k => norm(k).toLowerCase() === oldNorm.toLowerCase());
          if (key) {
            const record = fileMap[key];
            delete fileMap[key];
            record.path = newNorm;
            fileMap[newNorm] = record;
            return newNorm;
          }
          throw { kind: 'missing', message: 'The item to rename no longer exists.' };
        }
        if (command === 'delete_path') {
          const clean = norm(args.path);
          const cleanKey = clean.toLowerCase();
          const isMatch = candidate => {
            const cKey = norm(candidate).toLowerCase();
            return cKey === cleanKey || cKey.startsWith(cleanKey + '\\');
          };
          let found = false;
          for (const fk of Object.keys(fileMap)) {
            if (isMatch(fk)) { delete fileMap[fk]; found = true; }
          }
          for (const dp of [...dirSet]) {
            if (isMatch(dp)) { dirSet.delete(dp); found = true; }
          }
          if (!found) throw { kind: 'missing', message: 'Item no longer exists.' };
          window.fsMock.deletedPaths.push(clean);
          return clean;
        }
        if (command === 'read_file') {
          const key = Object.keys(fileMap).find(k => norm(k).toLowerCase() === norm(args.path).toLowerCase());
          if (!key) throw { kind: 'missing', message: 'Missing file' };
          return structuredClone(fileMap[key]);
        }
        if (command === 'save_file') {
          const snap = { path: norm(args.path), content: args.content, revision: String(++revisionCounter) };
          fileMap[snap.path] = snap;
          return structuredClone(snap);
        }
        throw new Error(`Unhandled command: ${command}`);
      },
    };
  }, { dirs, files, session });

  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
}

// ==> Section 2 - Navigation, Filtering, Actions And Smart .txt Handling <==
test('Folder Browser opens by default, toggles, resizes, persists and fits narrow/dark layouts', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Mods\\Monorepo\\ModA', 'C:\\Mods\\Monorepo\\Textures'],
    files: {
      'C:\\Mods\\Monorepo\\ModA\\overview.md': '# Overview',
      'C:\\Mods\\Monorepo\\Textures\\diffuse.dds': 'binary',
    },
  });

  const sidebar = page.locator('#folder-sidebar');
  await expect(sidebar).toBeVisible();
  await expect(page.getByRole('button', { name: 'Folder Browser', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Resize via pointer drag
  const initialBox = await sidebar.boundingBox();
  const resizerBox = await page.locator('#folder-resizer').boundingBox();
  await page.mouse.move(resizerBox.x + resizerBox.width / 2, resizerBox.y + 80);
  await page.mouse.down();
  await page.mouse.move(resizerBox.x + 64, resizerBox.y + 80);
  await page.mouse.up();
  expect((await sidebar.boundingBox()).width).toBeGreaterThan(initialBox.width + 40);

  // Close with close icon, reopen with Ctrl+Shift+E
  await page.getByRole('button', { name: 'Hide Folder Browser', exact: true }).click();
  await expect(sidebar).toBeHidden();
  await page.keyboard.press('Control+Shift+E');
  await expect(sidebar).toBeVisible();

  // Persist across reload
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(sidebar).toBeVisible();
  expect((await sidebar.boundingBox()).width).toBeGreaterThan(initialBox.width + 40);

  // Dark and narrow 720x480 check with zero overflow
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 720, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.tiptap')).toBeVisible();
});

test('navigator mouse buttons replace or add tabs, reuse open tabs, show distinct file icons, hide extensions and place dot beside icon', async ({ page }) => {
  const root = 'C:\\Project';
  await installFilesystemBridge(page, { files: {
    [root + '\\A.md']: 'Alpha',
    [root + '\\B.md']: 'Beta',
    [root + '\\Guide.mdbbcode']: '---\nbbcodeFormat: nexus\n---\n\nGamma',
    [root + '\\Notes.txt']: 'Plain text',
    [root + '\\Old.bbcode']: '[b]Legacy[/b]',
    [root + '\\Sub\\C.md']: 'Child',
  } });
  await page.evaluate(root => { window.fsMock.pendingPaths.push(root); window.fsMock.emit('open-files'); }, root);
  const row = name => page.locator('.folder-tree-row', { has: page.getByText(name, { exact: true }) });
  const tabs = page.locator('#tabs [role="tab"]');

  // Extensions are hidden while distinct icons and full-path tooltips remain intact.
  await expect(row('A')).toHaveAttribute('data-file-type', 'markdown');
  await expect(row('Guide')).toHaveAttribute('data-file-type', 'mdbbcode');
  await expect(row('Notes')).toHaveAttribute('data-file-type', 'txt');
  await expect(row('Old')).toHaveAttribute('data-file-type', 'bbcode');
  await expect(row('A').locator('.folder-entry-name')).toHaveAttribute('title', root + '\\A.md');
  const iconSvgs = await page.evaluate(() => ['A', 'Guide', 'Notes', 'Old'].map(stem => {
    const r = [...document.querySelectorAll('.folder-tree-row')].find(el => el.querySelector('.folder-entry-name')?.textContent === stem);
    return r?.querySelector('.folder-type-icon svg')?.innerHTML || '';
  }));
  expect(new Set(iconSvgs).size).toBe(4);

  // Opening updates the indicator dot placed right beside the file icon (inside .folder-chevron, before the icon).
  await row('A').click();
  await expect(tabs).toHaveCount(1);
  const dotOrder = await row('A').evaluate(el => {
    const children = [...el.children];
    const chevronIdx = children.findIndex(c => c.classList.contains('folder-chevron'));
    const iconIdx = children.findIndex(c => c.classList.contains('material-icon'));
    const labelIdx = children.findIndex(c => c.classList.contains('folder-entry-name'));
    return { hasDot: Boolean(el.querySelector('.folder-chevron .folder-open-dot')), chevronIdx, iconIdx, labelIdx };
  });
  expect(dotOrder).toEqual({ hasDot: true, chevronIdx: 0, iconIdx: 1, labelIdx: 2 });
  await page.screenshot({ path: 'test-results/folder-browser-icons-dot.png' });

  await row('B').click({ button: 'middle' });
  await expect(tabs).toHaveCount(2);
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');

  // Re-opening an already-open file via left-click, middle-click or context menu activates its existing tab without duplicating.
  await row('A').click();
  await expect(tabs).toHaveCount(2);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await row('B').click({ button: 'middle' });
  await expect(tabs).toHaveCount(2);
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await row('A').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open', exact: true }).click();
  await expect(tabs).toHaveCount(2);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

  // Dragging reorders siblings and moves items into folders cleanly.
  await row('A').dragTo(row('Sub'), { targetPosition: { x: 22, y: 1 } });
  await expect(page.locator('.folder-tree-row').first()).toContainText('A');
  await row('A').dragTo(row('Sub'));
  await expect(page.locator('.folder-tree-row[data-path]').filter({ hasText: 'A' })).toHaveAttribute('data-path', root + '\\Sub\\A.md');
  await expect.poll(() => page.evaluate(() => window.fsMock.session.documents.find(doc => doc.path?.endsWith('A.md'))?.path)).toBe(root + '\\Sub\\A.md');
});

const rowByPath = (page, entryPath) => page.locator(`#folder-tree .folder-tree-row[data-path="${entryPath.replace(/[\\"]/g, '\\$&')}"]`);

test('auto-follows active file, climbs breadcrumbs to monorepo, pins folders, filters assets and locks root', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: [
      'C:\\Mods\\Monorepo',
      'C:\\Mods\\Monorepo\\ModA',
      'C:\\Mods\\Monorepo\\ModB',
      'C:\\Mods\\Monorepo\\Textures',
      'C:\\Mods\\Monorepo\\EmptyDir',
      'C:\\Mods\\Monorepo\\.git',
      'C:\\Outside',
    ],
    files: {
      'C:\\Mods\\Monorepo\\ModA\\overview.md': '# Mod A',
      'C:\\Mods\\Monorepo\\ModA\\textures.dds': 'dds',
      'C:\\Mods\\Monorepo\\ModB\\install.markdown': '# Mod B Install',
      'C:\\Mods\\Monorepo\\notes.bbcode': '[b]Legacy Notes[/b]',
      'C:\\Mods\\Monorepo\\Textures\\albedo.dds': 'dds',
      'C:\\Mods\\Monorepo\\.git\\HEAD': 'ref',
      'C:\\Outside\\scratch.md': '# Scratch Outside',
    },
  });

  // Drop active file from ModA -> auto-follows ModA
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Mods\\Monorepo\\ModA\\overview.md');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('#folder-root-name')).toHaveText('ModA');
  await expect(page.locator('.folder-tree-row.active')).toContainText('overview');
  await expect(page.locator('.folder-tree-row.active .folder-entry-name')).toHaveText('overview');
  await expect(page.locator('.folder-tree')).not.toContainText('textures.dds');

  // Climb via breadcrumb to Monorepo
  await page.locator('#folder-breadcrumbs').getByRole('button', { name: 'Monorepo', exact: true }).click();
  await expect(page.locator('#folder-root-name')).toHaveText('Monorepo');
  await expect(page.locator('.folder-tree')).toContainText('ModA');
  await expect(page.locator('.folder-tree')).toContainText('ModB');
  await expect(rowByPath(page, 'C:\\Mods\\Monorepo\\notes.bbcode').locator('.folder-entry-name')).toHaveText('notes');
  await expect(page.locator('.folder-badge-import')).toHaveText('Import');
  await expect(page.locator('.folder-tree')).not.toContainText('Textures');
  await expect(page.locator('.folder-tree')).not.toContainText('EmptyDir');

  // Toggle Show All Folders
  await page.getByRole('button', { name: 'Show All Folders', exact: true }).click();
  await expect(page.locator('.folder-tree')).toContainText('Textures');
  await expect(page.locator('.folder-tree')).toContainText('EmptyDir');
  await page.getByRole('button', { name: 'Show All Folders', exact: true }).click();
  await expect(page.locator('.folder-tree')).not.toContainText('Textures');

  // Pin Monorepo and check switcher dropdown
  await page.getByRole('button', { name: 'Pin Folder', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pin Folder', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Recursive search finds nested ModB file
  await page.getByLabel('Filter Folder Files', { exact: true }).fill('install');
  await expect(page.locator('.folder-search-row .folder-entry-name')).toHaveText('install');
  await page.locator('.folder-search-row').click();
  await expect(page.getByRole('tab', { name: 'Preview: install.markdown', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear File Filter', exact: true }).click();

  // Opening outside file keeps locked Monorepo root until Reveal Active File is clicked
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Outside\\scratch.md');
    window.fsMock.emit('open-files');
  });
  await expect(page.getByRole('tab', { name: 'scratch.md', exact: true })).toBeVisible();
  await expect(page.locator('#folder-root-name')).toHaveText('Monorepo');

  await page.getByRole('button', { name: 'Reveal Active File', exact: true }).click();
  await expect(page.locator('#folder-root-name')).toHaveText('Outside');
  await expect(page.locator('.folder-tree-row.active')).toContainText('scratch');
});

test('smart .txt auto-detects BBCode vs Markdown, and Explorer supports New File, Rename, Context Menu and Folder Drop', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Mods\\Workspace', 'C:\\Mods\\Workspace\\Sub'],
    files: {
      'C:\\Mods\\Workspace\\readme.txt': '# Direct Markdown\n\n- Task line',
      'C:\\Mods\\Workspace\\old_nexus.txt': '[b]Legacy BBCode[/b]\n[url=https://nexusmods.com]Link[/url]',
      'C:\\Mods\\Workspace\\existing.md': '# Existing',
      'C:\\Mods\\Workspace\\Sub\\child.md': '# Child',
    },
  });

  // Drop folder onto the window
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Mods\\Workspace');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('#folder-root-name')).toHaveText('Workspace');

  // .txt with Markdown opens directly as editable file
  await rowByPath(page, 'C:\\Mods\\Workspace\\readme.txt').click();
  await expect(page.getByRole('tab', { name: 'Preview: readme.txt', exact: true })).toBeVisible();
  await expect(page.locator('.tiptap h1')).toHaveText('Direct Markdown');

  // .txt with BBCode triggers one-time BBCode import protecting the original .txt
  await rowByPath(page, 'C:\\Mods\\Workspace\\old_nexus.txt').click();
  await expect(page.getByRole('tab', { name: /old_nexus\.imported/ })).toBeVisible();
  expect(await page.evaluate(() => window.fsMock.files['C:\\Mods\\Workspace\\old_nexus.txt'].content)).toContain('[b]Legacy BBCode[/b]');

  // New File refuses overwrite, then creates new file and opens tab
  await page.getByRole('button', { name: 'New File', exact: true }).click();
  const newInput = page.getByLabel('New File Name', { exact: true });
  await newInput.fill('existing.md');
  await newInput.press('Enter');
  await expect(page.locator('#folder-notice')).toContainText('already exists');

  await newInput.fill('changelog');
  await newInput.press('Enter');
  await expect(page.getByRole('tab', { name: 'changelog.md', exact: true })).toBeVisible();
  expect(await page.evaluate(() => Boolean(window.fsMock.files['C:\\Mods\\Workspace\\changelog.md']))).toBe(true);

  // Rename via Context Menu updates the open tab cleanly + Reveal In Explorer works
  const targetRow = rowByPath(page, 'C:\\Mods\\Workspace\\changelog.md');
  await targetRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Reveal In Explorer', exact: true }).click();
  expect(await page.evaluate(() => window.fsMock.revealedPaths)).toEqual(['C:\\Mods\\Workspace\\changelog.md']);

  await targetRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const renameInput = page.getByLabel('Rename changelog.md', { exact: true });
  await renameInput.fill('whats-new.md');
  await renameInput.press('Enter');
  await expect(page.getByRole('tab', { name: 'whats-new.md', exact: true })).toBeVisible();
  await expect(rowByPath(page, 'C:\\Mods\\Workspace\\whats-new.md').locator('.folder-entry-name')).toHaveText('whats-new');
});

test('Folder Browser shows linked subfolders and opens extensionless readable symlinks natively', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Mods\\Workspace', 'C:\\Mods\\Workspace\\linked-sub'],
    files: {
      'C:\\Mods\\Workspace\\notes.md': '# Workspace Root',
      'C:\\Mods\\Workspace\\linked-sub\\README': { content: '# Symlinked Alias\n\nBody text', kind: 'markdown' },
    },
  });

  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Mods\\Workspace');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('#folder-root-name')).toHaveText('Workspace');

  await page.locator('.folder-tree-row', { hasText: 'linked-sub' }).click();
  const aliasRow = page.locator('.folder-tree-row', { hasText: 'README' });
  await expect(aliasRow).toBeVisible();
  await aliasRow.click();

  await expect(page.getByRole('tab', { name: 'Preview: README', exact: true })).toBeVisible();
  await expect(page.locator('.tiptap h1')).toHaveText('Symlinked Alias');
  await expect(aliasRow).toHaveClass(/active/);
  await expect(aliasRow.locator('.folder-open-dot')).toBeVisible();
  await expect(page.locator('#folder-root-name')).toHaveText('Workspace');
});

test('Dist/Build folders with readable files appear and window activation refreshes the tree safely', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: [
      'C:\\Mods\\Enshrouded',
      'C:\\Mods\\Enshrouded\\Dist',
      'C:\\Mods\\Enshrouded\\Build',
      'C:\\Mods\\Enshrouded\\Sub',
    ],
    files: {
      'C:\\Mods\\Enshrouded\\Dist\\Auto Doors - Nexus Description.mdbbcode': '# Auto Doors',
      'C:\\Mods\\Enshrouded\\Dist\\cover.png': 'png',
      'C:\\Mods\\Enshrouded\\Build\\bundle.zip': 'zip',
      'C:\\Mods\\Enshrouded\\Sub\\initial.md': '# Initial Sub',
    },
  });

  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Mods\\Enshrouded');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('#folder-root-name')).toHaveText('Enshrouded');
  await expect(page.locator('.folder-tree')).toContainText('Dist');
  await expect(page.locator('.folder-tree')).toContainText('Sub');
  await expect(page.locator('.folder-tree')).not.toContainText('Build');

  await page.locator('.folder-tree-row', { hasText: 'Dist' }).click();
  await expect(rowByPath(page, 'C:\\Mods\\Enshrouded\\Dist\\Auto Doors - Nexus Description.mdbbcode').locator('.folder-entry-name')).toHaveText('Auto Doors - Nexus Description');
  await expect(page.locator('.folder-tree')).not.toContainText('cover.png');

  await page.locator('.folder-tree-row', { hasText: 'Sub' }).click();
  const initialRow = rowByPath(page, 'C:\\Mods\\Enshrouded\\Sub\\initial.md');
  await expect(initialRow).toBeVisible();
  await expect(initialRow.locator('.folder-entry-name')).toHaveText('initial');

  // External file changes + window-focused refresh expanded directories and preserve path casing.
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    window.fsMock.files['C:\\Mods\\Enshrouded\\Dist\\Better Spells - Nexus Description.mdbbcode'] = {
      path: 'C:\\Mods\\Enshrouded\\Dist\\Better Spells - Nexus Description.mdbbcode',
      content: '# Better Spells',
      kind: null,
      revision: '99',
    };
    window.fsMock.files['C:\\Mods\\Enshrouded\\Sub\\added.md'] = {
      path: 'C:\\Mods\\Enshrouded\\Sub\\added.md',
      content: '# Added Sub',
      kind: null,
      revision: '100',
    };
    delete window.fsMock.files['C:\\Mods\\Enshrouded\\Sub\\initial.md'];
    window.fsMock.emit('window-focused');
  });
  await expect(page.locator('.folder-tree')).toContainText('Better Spells - Nexus Description');
  const addedRow = rowByPath(page, 'C:\\Mods\\Enshrouded\\Sub\\added.md');
  await expect(addedRow).toBeVisible();
  await expect(addedRow.locator('.folder-entry-name')).toHaveText('added');
  await expect(rowByPath(page, 'C:\\Mods\\Enshrouded\\Sub\\initial.md')).toHaveCount(0);

  // Active inline New File input is preserved when window activation events fire.
  await page.getByRole('button', { name: 'New File', exact: true }).click();
  const newFileInput = page.getByLabel('New File Name', { exact: true });
  await newFileInput.fill('draft-in-progress');
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    window.fsMock.files['C:\\Mods\\Enshrouded\\while-typing.md'] = {
      path: 'C:\\Mods\\Enshrouded\\while-typing.md',
      content: '# Added while typing',
      kind: null,
      revision: '101',
    };
    window.fsMock.emit('window-focused');
    window.dispatchEvent(new Event('focus'));
  });
  await expect(newFileInput).toBeVisible();
  await expect(newFileInput).toHaveValue('draft-in-progress');
  await newFileInput.press('Escape');

  // Focusing while collapsed defers refresh until the Folder Browser reopens.
  await page.getByRole('button', { name: 'Hide Folder Browser', exact: true }).click();
  await expect(page.locator('#folder-sidebar')).toBeHidden();
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    window.fsMock.files['C:\\Mods\\Enshrouded\\created-while-hidden.md'] = {
      path: 'C:\\Mods\\Enshrouded\\created-while-hidden.md',
      content: '# Created while hidden',
      kind: null,
      revision: '102',
    };
    window.dispatchEvent(new Event('focus'));
  });
  await page.keyboard.press('Control+Shift+E');
  await expect(page.locator('#folder-sidebar')).toBeVisible();
  await expect(rowByPath(page, 'C:\\Mods\\Enshrouded\\created-while-hidden.md')).toBeVisible();
  await expect(rowByPath(page, 'C:\\Mods\\Enshrouded\\while-typing.md')).toBeVisible();
});

test('@ and [[ workspace file linking, Settings depth/up controls, colorful icons, lint bars and animated reorder', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: [
      'C:\\Workspace\\ModA',
      'C:\\Workspace\\ModA\\Sub',
      'C:\\Workspace\\ModB',
    ],
    files: {
      'C:\\Workspace\\ModA\\Index.md': '# Index',
      'C:\\Workspace\\ModA\\Sub\\Install Guide.md': '# Install Guide',
      'C:\\Workspace\\ModA\\Readme.mdbbcode': '# Readme Mdbbcode',
      'C:\\Workspace\\ModA\\Legacy.bbcode': '[b]Legacy[/b]',
      'C:\\Workspace\\ModA\\Notes.txt': 'Plain notes',
      'C:\\Workspace\\ModB\\Shared Tips.md': '# Shared Tips',
    },
  });

  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Workspace\\ModA\\Index.md');
    window.fsMock.emit('open-files');
  });
  const untitledClose = page.getByRole('button', { name: 'Close Untitled 1', exact: true });
  if (await untitledClose.count()) {
    await untitledClose.locator('..').hover();
    await untitledClose.click();
  }
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/folder-icons-new.png' });

  // Settings General exposes File Linking Subfolder Depth and Parent Folders Up.
  await page.keyboard.press('Control+,');
  const depthInput = page.getByLabel('Subfolder Depth', { exact: true });
  const upInput = page.getByLabel('Parent Folders Up', { exact: true });
  await expect(depthInput).toHaveValue('5');
  await expect(upInput).toHaveValue('1');
  await depthInput.fill('3');
  await depthInput.press('Enter');
  await page.keyboard.press('Escape');

  // Visual @ link picker inserts relative Markdown link and Ctrl+Click opens target tab.
  await page.locator('.tiptap').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('See @Install');
  const picker = page.locator('.file-link-picker');
  await expect(picker).toBeVisible();
  await page.screenshot({ path: 'test-results/file-link-picker.png' });
  await page.keyboard.press('Enter');
  const linkEl = page.locator('.tiptap a', { hasText: 'Install Guide' });
  await expect(linkEl).toHaveAttribute('href', 'Sub/Install%20Guide.md');

  await linkEl.click({ modifiers: ['Control'] });
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(2);
  await expect(page.locator('#tabs [role="tab"].active, #tabs [role="tab"][aria-selected="true"]').first()).toContainText('Install Guide');

  // Hybrid [[ picker finds sibling parent-folder Shared Tips (via maxUp: 1) and Ctrl+Click opens it.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .hybrid-block').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' [[Shared');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown' })).toContainText('[[Shared Tips]]');
  await page.locator('#hybrid-blocks .cm-content').press('Escape');
  await page.locator('.hybrid-preview .wiki-link[data-wiki-target="Shared Tips"]').click({ modifiers: ['Control'] });
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(3);

  // Source @ linking works identically.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.locator('#markdown-source').click();
  await page.locator('#markdown-source').press('Control+End');
  await page.keyboard.type('\nSee @Readme');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#markdown-source')).toHaveSource(/\[Readme\]\(\.\.\/ModA\/Readme\.mdbbcode\)/);

  // Smooth animated sibling displacement during tab drag.
  const tabGroups = page.locator('#tabs .tab-group');
  const box0 = await tabGroups.nth(0).boundingBox();
  const box2 = await tabGroups.nth(2).boundingBox();
  await page.mouse.move(box0.x + box0.width / 2, box0.y + box0.height / 2);
  await page.mouse.down();
  await page.mouse.move(box2.x + box2.width - 4, box2.y + box2.height / 2, { steps: 6 });
  await expect(page.locator('#title-tabs-area')).toHaveClass(/reorder-displacing/);
  const heldTabTransform = await tabGroups.nth(0).evaluate(el => ({ opacity: parseFloat(getComputedStyle(el).opacity), transform: el.style.transform }));
  expect(heldTabTransform.opacity).toBeGreaterThan(0.3);
  expect(heldTabTransform.transform).toContain('translateX(');
  const midTransform = await tabGroups.nth(1).evaluate(el => el.style.transform);
  expect(midTransform).toContain('translateX(');
  await page.mouse.up();
  await expect(page.locator('#title-tabs-area')).not.toHaveClass(/reorder-displacing/);
  await expect(tabGroups.nth(2)).toContainText('Index');

  // Visual lint gutter clearance check + screenshot capture.
  await page.keyboard.press('Control+,');
  await page.locator('#settings-tab-linting').click();
  await page.locator('#settings-lint-enabled').check();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.locator('#markdown-source').fill('# H1\n\n#BadHeading\n\n-   Extra bullet space  \n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap .lint-block')).not.toHaveCount(0);
  await page.screenshot({ path: 'test-results/lint-gutter-bars.png' });
});

test('folder linking (@d and [[d), Ctrl+Click focus in Folder Browser, and Reveal In Explorer popover actions work across modes', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: [
      'C:\\Workspace\\ModA',
      'C:\\Workspace\\ModA\\Assets',
      'C:\\Workspace\\ModA\\Sub',
    ],
    files: {
      'C:\\Workspace\\ModA\\Index.md': '# Index',
      'C:\\Workspace\\ModA\\Assets\\Textures.md': '# Textures',
      'C:\\Workspace\\ModA\\Sub\\Install Guide.md': '# Install Guide',
    },
  });

  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Workspace\\ModA\\Index.md');
    window.fsMock.emit('open-files');
  });
  const untitledClose = page.getByRole('button', { name: 'Close Untitled 1', exact: true });
  if (await untitledClose.count()) {
    await untitledClose.locator('..').hover();
    await untitledClose.click();
  }

  // Space after query breaks link autocomplete cleanly; @d filters strictly to folders.
  await page.locator('.tiptap').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('@Install two ');
  const picker = page.locator('.file-link-picker');
  await expect(picker).toBeHidden();

  await page.keyboard.type('@d Ass');
  await expect(picker).toBeVisible();
  await expect(picker.locator('[role="option"]')).toContainText(['Assets']);
  await page.keyboard.press('Enter');
  const folderLink = page.locator('.tiptap a', { hasText: 'Assets' });
  await expect(folderLink).toHaveAttribute('href', 'Assets/');

  // Hover popover shows Open Folder and Reveal In Explorer for folder links, and Reveal records host invocation.
  await folderLink.hover();
  const linkPill = page.locator('.link-popover');
  await expect(linkPill).toBeVisible();
  await expect(linkPill.getByRole('button', { name: 'Open Folder', exact: true })).toBeVisible();
  const revealBtn = linkPill.getByRole('button', { name: 'Reveal In Explorer', exact: true });
  await expect(revealBtn).toBeVisible();
  await revealBtn.click();
  await expect.poll(() => page.evaluate(() => window.fsMock.revealedPaths.slice())).toEqual(['C:\\Workspace\\ModA\\Assets']);

  // Ctrl+Click folder link reveals & selects folder row in Folder Browser without opening an empty tab.
  await folderLink.click({ modifiers: ['Control'] });
  const assetsRow = rowByPath(page, 'C:\\Workspace\\ModA\\Assets');
  await expect(assetsRow).toBeVisible();
  await expect(assetsRow).toHaveClass(/selected/);
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(1);

  // Hybrid [[d folder link inserts [[Sub/]] and Open Folder popover focuses Sub.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .hybrid-block').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' [[d Su');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown' })).toContainText('[[Sub/]]');
  await page.locator('#hybrid-blocks .cm-content').press('Escape');
  await page.locator('.hybrid-preview .wiki-link[data-wiki-target="Sub/"]').click({ modifiers: ['Control'] });
  await expect(rowByPath(page, 'C:\\Workspace\\ModA\\Sub')).toHaveClass(/selected/);
});

test('space-insensitive @ / [[ search, smart space continuation, navigator drag slot preview, and local link styling work together', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: [
      'C:\\Workspace\\ModA',
      'C:\\Workspace\\ModA\\Folder Alpha',
      'C:\\Workspace\\ModA\\Folder Beta',
    ],
    files: {
      'C:\\Workspace\\ModA\\Index.md': '# Index\n\n[Ext](https://example.com)',
      'C:\\Workspace\\ModA\\Beta File.md': '# Beta File',
      'C:\\Workspace\\ModA\\Folder Alpha\\One.md': '# One',
      'C:\\Workspace\\ModA\\Folder Beta\\Two.md': '# Two',
      'C:\\Workspace\\ModA\\Sub\\Install Guide.md': '# Install Guide',
    },
  });

  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Workspace\\ModA\\Index.md', 'C:\\Workspace\\ModA\\Beta File.md');
    window.fsMock.emit('open-files');
  });
  await page.getByRole('tab', { name: 'Index.md', exact: true }).click();

  // Space-insensitive compact matching + smart space continuation.
  await page.locator('.tiptap').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('@InstallGuide');
  const picker = page.locator('.file-link-picker');
  await expect(picker).toBeVisible();
  await expect(picker.locator('[role="option"]')).toContainText(['Install Guide']);

  for (let i = 0; i < '@InstallGuide'.length; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('@Install G');
  await expect(picker).toBeVisible();
  await expect(picker.locator('[role="option"]')).toContainText(['Install Guide']);
  await page.keyboard.press('Enter');

  // Folder link + spaced query with no candidate auto-closing picker.
  await page.keyboard.type(' ');
  await page.keyboard.type('@d FolderAlp');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type(' @Install nomatch');
  await expect(picker).toBeHidden();

  // Visual distinguishes local file/folder links from external links via data-local-link + icon ::before.
  const fileChip = page.locator('.tiptap a[data-local-link="file"]', { hasText: 'Install Guide' });
  const folderChip = page.locator('.tiptap a[data-local-link="folder"]', { hasText: 'Folder Alpha' });
  const extLink = page.locator('.tiptap a', { hasText: 'Ext' });
  await expect(fileChip).toHaveCount(1);
  await expect(folderChip).toHaveCount(1);
  await expect(extLink).not.toHaveAttribute('data-local-link', /.+/);
  const chipInfo = await fileChip.evaluate(el => getComputedStyle(el, '::before').maskImage || getComputedStyle(el, '::before').webkitMaskImage);
  expect(chipInfo).toContain('data:image/svg+xml');

  // Hybrid inactive and active live-preview also tag local links with data-local-link.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hybrid-preview a[data-local-link="file"]')).toHaveCount(1);
  await expect(page.locator('.hybrid-preview a[data-local-link="folder"]')).toHaveCount(1);
  await page.locator('.hybrid-preview a[data-local-link="file"]').first().click();
  await expect(page.locator('.hybrid-live-link[data-local-link="file"]')).toHaveCount(1);
  await expect(page.locator('.hybrid-live-link[data-local-link="folder"]')).toHaveCount(1);

  // Navigator drag-reorder shows held item in previewed sibling slot and hides when dropping inside a folder.
  const folderBetaRow = rowByPath(page, 'C:\\Workspace\\ModA\\Folder Beta');
  const folderAlphaRow = rowByPath(page, 'C:\\Workspace\\ModA\\Folder Alpha');
  const betaBox = await folderBetaRow.boundingBox();
  const alphaBox = await folderAlphaRow.boundingBox();
  await page.mouse.move(betaBox.x + betaBox.width / 2, betaBox.y + betaBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(alphaBox.x + alphaBox.width / 2, alphaBox.y + 3, { steps: 6 });
  await expect(page.locator('#folder-tree')).toHaveClass(/reorder-displacing/);
  await expect(folderBetaRow).toHaveClass(/reorder-source/);
  await expect(folderBetaRow).not.toHaveClass(/reorder-source-hidden/);
  const heldOpacity = await folderBetaRow.evaluate(el => parseFloat(getComputedStyle(el).opacity));
  expect(heldOpacity).toBeGreaterThan(0.3);
  const heldTransform = await folderBetaRow.evaluate(el => el.style.transform);
  expect(heldTransform).toContain('translateY(');

  // Move pointer into the middle zone of Folder Alpha -> drop position 'inside' hides slot preview.
  await page.mouse.move(alphaBox.x + alphaBox.width / 2, alphaBox.y + alphaBox.height / 2, { steps: 4 });
  await expect(folderAlphaRow).toHaveAttribute('data-drop-position', 'inside');
  await expect(folderBetaRow).toHaveClass(/reorder-source-hidden/);
  await page.mouse.up();

  // Tab RMB shows divider + Copy Path, Reveal In Explorer, Show In Folder Browser for saved tabs, omitted for unsaved drafts.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.locator('#tabs .tab-group').last().click({ button: 'right' });
  await expect(page.locator('.tab-context-menu [role="separator"]')).toHaveCount(0);
  await expect(page.locator('.tab-context-menu').getByRole('menuitem', { name: 'Copy Path', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('#tabs .tab-group', { hasText: 'Beta File.md' }).click({ button: 'right' });
  const menu = page.locator('.tab-context-menu');
  await expect(menu.locator('[role="separator"]')).toHaveCount(1);
  await expect(menu.getByRole('menuitem', { name: 'Copy Path', exact: true })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Reveal In Explorer', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fsMock.revealedPaths.at(-1))).toBe('C:\\Workspace\\ModA\\Beta File.md');

  // Show In Folder Browser focuses and selects the file even when Folder Browser was collapsed/different root.
  await page.getByRole('tab', { name: 'Index.md', exact: true }).click();
  await page.getByRole('button', { name: 'Folder Browser', exact: true }).click();
  await expect(page.locator('#folder-sidebar')).toBeHidden();
  await page.locator('#tabs .tab-group', { hasText: 'Beta File.md' }).click({ button: 'right' });
  await page.locator('.tab-context-menu').getByRole('menuitem', { name: 'Show In Folder Browser', exact: true }).click();
  await expect(page.locator('#folder-sidebar')).toBeVisible();
  await expect(rowByPath(page, 'C:\\Workspace\\ModA\\Beta File.md')).toHaveClass(/selected/);
});

test('F2 renames the hovered navigator row from the editor and search results, falling back to the keyboard selection', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Hover'],
    files: {
      'C:\\Hover\\alpha.md': '# Alpha',
      'C:\\Hover\\beta.md': '# Beta',
      'C:\\Hover\\gamma.md': '# Gamma',
    },
  });
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Hover');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('#folder-root-name')).toHaveText('Hover');

  // Hovering a row while the editor has focus renames that row.
  await rowByPath(page, 'C:\\Hover\\alpha.md').click();
  await page.locator('.tiptap').click();
  await rowByPath(page, 'C:\\Hover\\beta.md').hover();
  await page.keyboard.press('F2');
  const betaInput = page.getByLabel('Rename beta.md', { exact: true });
  await expect(betaInput).toBeFocused();
  // F2 inside the inline rename field does not restart the rename.
  await page.keyboard.press('F2');
  await expect(betaInput).toBeFocused();
  await betaInput.fill('beta-renamed.md');
  await betaInput.press('Enter');
  await expect(rowByPath(page, 'C:\\Hover\\beta-renamed.md')).toBeVisible();

  // Search result rows rename in place too.
  await page.locator('#folder-filter').fill('gamma');
  await rowByPath(page, 'C:\\Hover\\gamma.md').hover();
  await page.keyboard.press('F2');
  const gammaInput = page.getByLabel('Rename gamma.md', { exact: true });
  await expect(gammaInput).toBeFocused();
  await gammaInput.press('Escape');
  await page.locator('#folder-filter').fill('');

  // With nothing hovered, F2 in the focused tree keeps renaming the keyboard-selected row.
  await page.mouse.move(900, 500);
  await rowByPath(page, 'C:\\Hover\\alpha.md').click();
  await page.mouse.move(900, 500);
  await page.locator('#folder-tree').focus();
  await page.keyboard.press('F2');
  await expect(page.getByLabel('Rename alpha.md', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');

  // With nothing hovered and the editor focused, F2 does nothing.
  await page.locator('.tiptap').click();
  await page.keyboard.press('F2');
  await expect(page.locator('.folder-inline-input')).toHaveCount(0);
});

test('New Folder Here and New Folder In Folder create empty child folders that stay listed and selected', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Make', 'C:\\Make\\Docs'],
    files: {
      'C:\\Make\\root.md': '# Root',
      'C:\\Make\\Docs\\guide.md': '# Guide',
    },
  });
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Make');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('#folder-root-name')).toHaveText('Make');

  // Right-click a folder: New Folder Here creates a child of that folder.
  await rowByPath(page, 'C:\\Make\\Docs').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New Folder Here', exact: true }).click();
  const folderInput = page.getByLabel('New Folder Name', { exact: true });
  await expect(folderInput).toBeFocused();
  await folderInput.fill('bad:name');
  await folderInput.press('Enter');
  await expect(page.locator('#folder-notice')).toContainText('valid name');
  await folderInput.fill('Images');
  await folderInput.press('Enter');
  const imagesRow = rowByPath(page, 'C:\\Make\\Docs\\Images');
  await expect(imagesRow).toHaveClass(/selected/);
  await expect(rowByPath(page, 'C:\\Make\\Docs')).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => window.fsMock.dirs.has('C:\\Make\\Docs\\Images'))).toBe(true);

  // The empty folder survives a refresh.
  await page.getByRole('button', { name: 'Refresh Folder', exact: true }).click();
  await expect(imagesRow).toBeVisible();

  // Right-click a file: New Folder In Folder targets the file's folder and refuses duplicates.
  await rowByPath(page, 'C:\\Make\\root.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New Folder In Folder', exact: true }).click();
  await folderInput.fill('Docs');
  await folderInput.press('Enter');
  await expect(page.locator('#folder-notice')).toContainText('already exists');
  await folderInput.fill('Archive');
  await folderInput.press('Enter');
  await expect(rowByPath(page, 'C:\\Make\\Archive')).toHaveClass(/selected/);
});

test('MDBB-003: pinned folders reorder via drag in both switcher dropdown and empty launch view and persist order', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Pins', 'C:\\Pins\\Alpha', 'C:\\Pins\\Beta', 'C:\\Pins\\Gamma'],
    files: {
      'C:\\Pins\\Alpha\\a.md': '# Alpha',
      'C:\\Pins\\Beta\\b.md': '# Beta',
      'C:\\Pins\\Gamma\\g.md': '# Gamma',
    },
    session: {
      version: 2,
      documents: [],
      folderBrowser: {
        open: true,
        width: 236,
        pinnedFolders: ['C:\\Pins\\Alpha', 'C:\\Pins\\Beta', 'C:\\Pins\\Gamma'],
        recentFolders: [],
        rootPath: null,
        rootLocked: false,
      },
    },
  });

  // 1) Reorder pinned folders inside the empty-root launch view (#folder-tree).
  const launchRows = page.locator('#folder-tree .folder-launch-pinned');
  await expect(launchRows).toHaveCount(3);
  const firstBox = await launchRows.nth(0).boundingBox();
  const thirdBox = await launchRows.nth(2).boundingBox();
  await page.mouse.move(thirdBox.x + thirdBox.width / 2, thirdBox.y + thirdBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + 3, { steps: 6 });
  await page.mouse.up();

  await expect.poll(async () => page.evaluate(() => window.fsMock.session?.folderBrowser?.pinnedFolders))
    .toEqual(['C:\\Pins\\Gamma', 'C:\\Pins\\Alpha', 'C:\\Pins\\Beta']);
  await expect(launchRows.nth(0)).toHaveAttribute('data-pinned-path', 'C:\\Pins\\Gamma');

  // 2) Normal click opens Gamma as root, and switcher dropdown allows reordering without dismissing.
  await launchRows.nth(0).click();
  await expect(page.locator('#folder-root-name')).toHaveText('Gamma');
  await page.locator('#folder-root-switcher').click();
  const switcherRows = page.locator('#folder-switcher-menu .folder-switcher-pinned-row');
  await expect(switcherRows).toHaveCount(3);

  const s0 = await switcherRows.nth(0).boundingBox();
  const s2 = await switcherRows.nth(2).boundingBox();
  await page.mouse.move(s0.x + s0.width / 2, s0.y + s0.height / 2);
  await page.mouse.down();
  await page.mouse.move(s2.x + s2.width / 2, s2.y + s2.height - 3, { steps: 6 });
  await page.mouse.up();

  await expect(page.locator('#folder-switcher-menu')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => window.fsMock.session?.folderBrowser?.pinnedFolders))
    .toEqual(['C:\\Pins\\Alpha', 'C:\\Pins\\Beta', 'C:\\Pins\\Gamma']);

  // Clicking the unpin button inside the switcher menu still works cleanly.
  await page.getByRole('button', { name: 'Unpin Beta', exact: true }).click();
  await expect.poll(async () => page.evaluate(() => window.fsMock.session?.folderBrowser?.pinnedFolders))
    .toEqual(['C:\\Pins\\Alpha', 'C:\\Pins\\Gamma']);
});

test('MDBB-002: Collapse Siblings toggle collapses siblings at every nesting level, obeys Reveal, and syncs with Settings', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: [
      'C:\\Workspace',
      'C:\\Workspace\\Alpha',
      'C:\\Workspace\\Beta',
      'C:\\Workspace\\Alpha\\SubOne',
      'C:\\Workspace\\Alpha\\SubTwo',
    ],
    files: {
      'C:\\Workspace\\Alpha\\a.md': '# Alpha',
      'C:\\Workspace\\Alpha\\SubOne\\one.md': '# One',
      'C:\\Workspace\\Alpha\\SubTwo\\two.md': '# Two',
      'C:\\Workspace\\Beta\\b.md': '# Beta',
    },
  });
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Workspace');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('#folder-root-name')).toHaveText('Workspace');

  // Expand Alpha -> SubOne and Beta while setting is OFF.
  await rowByPath(page, 'C:\\Workspace\\Alpha').click();
  await rowByPath(page, 'C:\\Workspace\\Alpha\\SubOne').click();
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha')).toHaveAttribute('aria-expanded', 'true');
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha\\SubOne')).toHaveAttribute('aria-expanded', 'true');

  // Toggling ON does NOT immediately collapse already-open folders.
  const collapseBtn = page.getByRole('button', { name: 'Collapse Sibling Folders', exact: true });
  await collapseBtn.click();
  await expect(collapseBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha\\SubOne')).toHaveAttribute('aria-expanded', 'true');

  // Next nested expansion (SubTwo) collapses sibling SubOne while keeping Alpha open.
  await rowByPath(page, 'C:\\Workspace\\Alpha\\SubTwo').click();
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha\\SubTwo')).toHaveAttribute('aria-expanded', 'true');
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha\\SubOne')).toHaveAttribute('aria-expanded', 'false');
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha')).toHaveAttribute('aria-expanded', 'true');

  // Expanding Beta collapses Alpha (and prunes its expanded descendants), then expanding Alpha shows SubTwo collapsed.
  await rowByPath(page, 'C:\\Workspace\\Beta').click();
  await expect(rowByPath(page, 'C:\\Workspace\\Beta')).toHaveAttribute('aria-expanded', 'true');
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha')).toHaveAttribute('aria-expanded', 'false');
  await rowByPath(page, 'C:\\Workspace\\Alpha').click();
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha\\SubTwo')).toHaveAttribute('aria-expanded', 'false');

  // Programmatic Reveal / active file switch also collapses open siblings.
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Workspace\\Beta\\b.md');
    window.fsMock.emit('open-files');
  });
  await expect(rowByPath(page, 'C:\\Workspace\\Beta')).toHaveAttribute('aria-expanded', 'true');
  await expect(rowByPath(page, 'C:\\Workspace\\Alpha')).toHaveAttribute('aria-expanded', 'false');

  // Persists across reload and mirrors Settings > General.
  await expect.poll(() => page.evaluate(() => window.fsMock.session?.folderBrowser?.collapseSiblings)).toBe(true);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('button', { name: 'Collapse Sibling Folders', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const group = page.getByRole('group', { name: 'Collapse Sibling Folders', exact: true });
  await expect(group.getByRole('button', { name: 'On', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await group.getByRole('button', { name: 'Off', exact: true }).click();
  await page.getByRole('button', { name: 'Close Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Collapse Sibling Folders', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('MDBB-033: Navigator Delete moves files and folders to Recycle Bin with confirmation and open-tab handling', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Trash', 'C:\\Trash\\Sub'],
    files: {
      'C:\\Trash\\clean.md': '# Clean',
      'C:\\Trash\\pinned.md': '# Pinned Clean',
      'C:\\Trash\\dirty.md': '# Dirty Initial',
      'C:\\Trash\\Sub\\inside.md': '# Inside',
    },
  });
  await page.evaluate(() => {
    window.fsMock.pendingPaths.push('C:\\Trash', 'C:\\Trash\\clean.md', 'C:\\Trash\\pinned.md', 'C:\\Trash\\dirty.md');
    window.fsMock.emit('open-files');
  });
  await expect(page.locator('.tab', { hasText: 'dirty.md' })).toBeVisible();

  // Pin pinned.md tab, dirty the active dirty.md tab.
  await page.locator('.tab', { hasText: 'pinned.md' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin Tab', exact: true }).click();
  await page.locator('.tab', { hasText: 'dirty.md' }).click();
  await page.locator('.tiptap').click();
  await page.keyboard.type(' unsaved');
  await expect(page.locator('.tab', { hasText: 'dirty.md •' })).toBeVisible();

  // Deleting inside the editor does NOT trigger Navigator delete.
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => window.fsMock.deletedPaths)).toEqual([]);

  // Single clean file RMB Delete deletes directly with NO confirmation and closes its tab.
  await rowByPath(page, 'C:\\Trash\\clean.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect(rowByPath(page, 'C:\\Trash\\clean.md')).toHaveCount(0);
  await expect(page.locator('.tab', { hasText: 'clean.md' })).toHaveCount(0);

  // Clean pinned tab auto-closes too via keyboard Delete when tree is focused.
  await rowByPath(page, 'C:\\Trash\\pinned.md').click();
  await page.locator('#folder-tree').focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('.tab', { hasText: 'pinned.md' })).toHaveCount(0);

  // Dirty file deleted externally via RMB stays open in File Missing On Disk state!
  await rowByPath(page, 'C:\\Trash\\dirty.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect(rowByPath(page, 'C:\\Trash\\dirty.md')).toHaveCount(0);
  await expect(page.locator('.tab', { hasText: 'dirty.md !' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review Missing File', exact: true })).toBeVisible();

  // Folder Delete shows confirmation dialog; Cancel keeps it, Confirm deletes folder and contents.
  await rowByPath(page, 'C:\\Trash\\Sub').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toContainText('Move "Sub" and its contents to the Recycle Bin?');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(rowByPath(page, 'C:\\Trash\\Sub')).toBeVisible();

  await rowByPath(page, 'C:\\Trash\\Sub').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await dialog.getByRole('button', { name: 'Move To Recycle Bin', exact: true }).click();
  await expect(rowByPath(page, 'C:\\Trash\\Sub')).toHaveCount(0);
});

test('the document path is a breadcrumb whose folders open in the Folder Browser', async ({ page }) => {
  await installFilesystemBridge(page, {
    dirs: ['C:\\Mods', 'C:\\Mods\\Pack', 'C:\\Mods\\Pack\\docs', 'C:\\Mods\\Pack\\docs\\guides'],
    files: { 'C:\\Mods\\Pack\\docs\\guides\\setup.md': '# Setup', 'C:\\Mods\\top.md': '# Top' },
  });
  const open = path => page.evaluate(target => { window.fsMock.pendingPaths.push(target); window.fsMock.emit('open-files'); }, path);
  const path = page.locator('#document-path');
  await open('C:\\Mods\\top.md');
  await expect(path).toHaveText('Mods›top.md');
  await open('C:\\Mods\\Pack\\docs\\guides\\setup.md');
  await expect(path).toHaveText('Mods›…›guides›setup.md');
  await path.locator('.document-crumb-current').hover();
  await expect(page.locator('#button-tooltip')).toHaveText('C:\\Mods\\Pack\\docs\\guides\\setup.md');
  await path.getByRole('button', { name: 'Show Hidden Folders' }).click();
  await page.getByRole('menuitem', { name: 'Pack', exact: true }).click();
  await expect(rowByPath(page, 'C:\\Mods\\Pack')).toHaveAttribute('aria-expanded', 'true');
  await expect(rowByPath(page, 'C:\\Mods\\Pack')).toHaveClass(/selected/);
});

test('preview tabs reuse a single italic tab, promote on edit/double-click/pin, show duplicate hints, and wheel-scroll', async ({ page }) => {
  const root = 'C:\\TabLab';
  await installFilesystemBridge(page, {
    dirs: [root, `${root}\\docs`, `${root}\\api`, `${root}\\guides`],
    files: {
      [`${root}\\alpha.md`]: 'Alpha body',
      [`${root}\\beta.md`]: 'Beta body',
      [`${root}\\gamma.md`]: 'Gamma body',
      [`${root}\\docs\\README.md`]: '# Docs Readme',
      [`${root}\\api\\README.md`]: '# Api Readme',
      [`${root}\\guides\\README.md`]: '# Guides Readme',
      [`${root}\\one.md`]: 'One',
      [`${root}\\two.md`]: 'Two',
      [`${root}\\three.md`]: 'Three',
      [`${root}\\four.md`]: 'Four',
      [`${root}\\five.md`]: 'Five',
    },
  });
  await page.evaluate(r => { window.fsMock.pendingPaths.push(r); window.fsMock.emit('open-files'); }, root);
  const tabGroup = name => page.locator('#tabs .tab-group', { has: page.locator('.tab-title', { hasText: name }) });
  const tabs = page.locator('#tabs [role="tab"]');

  // Single-click opens a preview tab with eye icon and tooltip; next single-click reuses it.
  await rowByPath(page, `${root}\\alpha.md`).click();
  await expect(tabs).toHaveCount(1);
  await expect(tabGroup('alpha.md')).toHaveClass(/preview-tab/);
  await expect(tabGroup('alpha.md').locator('.tab-preview-icon')).toBeVisible();
  await expect(tabGroup('alpha.md').locator('.tab')).toHaveAttribute('data-tooltip', /Preview Tab/);

  await rowByPath(page, `${root}\\beta.md`).click();
  await expect(tabs).toHaveCount(1);
  await expect(tabGroup('beta.md')).toHaveClass(/preview-tab/);

  // Double-click promotes preview tab so subsequent single-click opens a new preview tab beside it.
  await tabGroup('beta.md').locator('.tab').dblclick();
  await expect(tabGroup('beta.md')).not.toHaveClass(/preview-tab/);
  await rowByPath(page, `${root}\\gamma.md`).click();
  await expect(tabs).toHaveCount(2);
  await expect(tabGroup('gamma.md')).toHaveClass(/preview-tab/);

  // Editing promotes the preview tab immediately.
  await page.locator('.tiptap').click();
  await page.keyboard.type('!');
  await expect(tabGroup('gamma.md')).not.toHaveClass(/preview-tab/);

  // Pinning a preview tab promotes it immediately.
  await rowByPath(page, `${root}\\alpha.md`).click();
  await expect(tabGroup('alpha.md')).toHaveClass(/preview-tab/);
  await tabGroup('alpha.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin Tab', exact: true }).click();
  await expect(tabGroup('alpha.md')).not.toHaveClass(/preview-tab/);
  await expect(tabGroup('alpha.md')).toHaveAttribute('data-pinned', 'true');

  // Colliding filenames show shortest disambiguating folder hints (1A inline, cascading to 1C stacked when crowded).
  await page.evaluate(r => {
    window.fsMock.pendingPaths.push(`${r}\\docs\\README.md`, `${r}\\api\\README.md`);
    window.fsMock.emit('open-files');
  }, root);
  await expect(page.locator('#tabs .tab-folder-hint', { hasText: 'docs' })).toBeVisible();
  await expect(page.locator('#tabs .tab-folder-hint', { hasText: 'api' })).toBeVisible();

  await page.setViewportSize({ width: 720, height: 480 });
  await page.evaluate(r => {
    window.fsMock.pendingPaths.push(`${r}\\guides\\README.md`, `${r}\\one.md`, `${r}\\two.md`, `${r}\\three.md`, `${r}\\four.md`, `${r}\\five.md`);
    window.fsMock.emit('open-files');
  }, root);
  await expect(page.locator('.header-content')).toHaveClass(/tabs-stacked-hints/);

  // Vertical mouse wheel pans the overflowing horizontal tab strip.
  const scrollMetrics = await page.evaluate(() => {
    const strip = document.getElementById('tabs');
    const before = strip.scrollLeft;
    strip.dispatchEvent(new WheelEvent('wheel', { deltaY: 180, bubbles: true, cancelable: true }));
    return { before, after: strip.scrollLeft, overflows: strip.scrollWidth > strip.clientWidth };
  });
  expect(scrollMetrics.overflows).toBe(true);
  expect(scrollMetrics.after).toBeGreaterThan(scrollMetrics.before);
});

test('Preview Tabs setting Off restores replace-in-place single-click behavior', async ({ page }) => {
  const root = 'C:\\NoPreview';
  await installFilesystemBridge(page, {
    dirs: [root],
    files: { [`${root}\\a.md`]: 'A', [`${root}\\b.md`]: 'B' },
    session: { version: 2, preferences: { previewTabs: false }, documents: [], activeId: null },
  });
  await page.evaluate(r => { window.fsMock.pendingPaths.push(r); window.fsMock.emit('open-files'); }, root);
  await rowByPath(page, `${root}\\a.md`).click();
  await expect(page.locator('#tabs .tab-group').first()).not.toHaveClass(/preview-tab/);
  await rowByPath(page, `${root}\\b.md`).click();
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(1);
  await expect(page.locator('#tabs .tab-title').first()).toHaveText('b.md');
});

test('local Markdown and wiki links show unified hover excerpt cards across Visual and Hybrid, support #heading excerpts, Escape close, and Settings Off', async ({ page }) => {
  const root = 'C:\\LinkPreview';
  await installFilesystemBridge(page, {
    dirs: [root, `${root}\\docs`],
    files: {
      [`${root}\\main.md`]: [
        '# Home',
        '',
        'See [Install](docs/install.md#load-order), [[Install]], and [Web](https://example.com).',
      ].join('\n'),
      [`${root}\\docs\\install.md`]: [
        '---',
        'author: Test',
        '---',
        '',
        '# Install Guide',
        '',
        'Welcome intro paragraph for the mod installation.',
        '',
        '## Load Order',
        '',
        'Place after lighting mods for best compatibility.',
      ].join('\n'),
    },
  });
  await page.evaluate(r => { window.fsMock.pendingPaths.push(`${r}\\main.md`); window.fsMock.emit('open-files'); }, root);
  await page.locator('.tiptap').waitFor({ state: 'visible' });

  // Visual: local @ Markdown link with #heading anchor expands excerpt from under that heading after 250ms.
  await page.locator('.tiptap a', { hasText: 'Install' }).hover();
  const popover = page.locator('.link-popover');
  await expect(popover).toBeVisible();
  const excerpt = popover.locator('.link-popover-excerpt');
  await expect(excerpt).toBeVisible({ timeout: 2000 });
  await expect(excerpt.locator('.link-popover-excerpt-title')).toHaveText('Install Guide');
  await expect(excerpt.locator('.link-popover-excerpt-section')).toHaveText('#Load Order');
  await expect(excerpt.locator('.link-popover-excerpt-body')).toContainText('Place after lighting mods');

  // Moving pointer onto the excerpt card keeps it open; Escape closes immediately.
  await excerpt.hover();
  await page.waitForTimeout(260);
  await expect(popover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();

  // Visual: [[Wiki]] link shows top-of-file excerpt (YAML stripped).
  await page.locator('.tiptap span.wiki-link[data-wiki-target="Install"]').hover();
  await expect(excerpt).toBeVisible({ timeout: 2000 });
  await expect(excerpt.locator('.link-popover-excerpt-body')).toContainText('Welcome intro paragraph');
  await expect(excerpt.locator('.link-popover-excerpt-body')).not.toContainText('author:');
  await page.keyboard.press('Escape');

  // External links show action bar only (no excerpt card).
  await page.locator('.tiptap a', { hasText: 'Web' }).hover();
  await expect(popover).toBeVisible();
  await page.waitForTimeout(350);
  await expect(excerpt).toBeHidden();

  // Hybrid inactive preview parity.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('.hybrid-preview a', { hasText: 'Install' }).hover();
  const hybridPopover = page.locator('.hybrid-link-popover');
  await expect(hybridPopover.locator('.link-popover-excerpt')).toBeVisible({ timeout: 2000 });
  await expect(hybridPopover.locator('.link-popover-excerpt-body')).toContainText('Place after lighting mods');

  // Settings > General > Link Hover Previews = Off suppresses excerpt while keeping action bar.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.locator('#settings-dialog');
  await dialog.getByRole('group', { name: 'Link Hover Previews' }).getByRole('button', { name: 'Off' }).click();
  await expect.poll(() => page.evaluate(() => window.fsMock.session?.preferences?.linkHoverPreviews)).toBe(false);
  await page.keyboard.press('Escape');
  await page.locator('.hybrid-preview a', { hasText: 'Install' }).hover();
  await expect(hybridPopover).toBeVisible();
  await page.waitForTimeout(350);
  await expect(hybridPopover.locator('.link-popover-excerpt')).toBeHidden();
});
