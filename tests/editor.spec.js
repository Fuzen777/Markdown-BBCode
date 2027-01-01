// ==> Section 1 - Desktop Bridge Fixture <==
import { test } from '@playwright/test';
import { expect } from './source-field.js';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // Vite serves enough modules to fill the default buffer before lazy chunks load.
    performance.setResourceTimingBufferSize(2000);
    let callbackId = 0;
    let revisionCounter = 0;
    const callbacks = {};
    const eventHandlers = {};
    window.testDesktop = { files: {}, pendingPaths: [], openedUrls: [], session: JSON.parse(localStorage.getItem('seedSession') || 'null'), theme: localStorage.getItem('seedTheme') || 'auto', openPaths: null, savePath: null, closed: false, failSave: false, failOutput: false,
      runtimeInfo: {
        version: '0.2.12',
        isPortable: true,
        executablePath: 'D:\\Apps\\Markdown BBCode\\Markdown BBCode.exe',
        installStatus: 'portable',
        dataLocation: 'local',
        dataFolder: 'D:\\Apps\\Markdown BBCode\\data',
        otherDataFolder: 'C:\\Users\\Test\\AppData\\Roaming\\com.fuzen777.markdown-bbcode',
        canUseLocalData: true,
      },
      updaterState: {
        phase: 'upToDate',
        mode: 'notify',
        copyKind: 'portable',
        canSelfUpdate: true,
        currentVersion: '0.2.12',
        targetVersion: null,
        downloadedBytes: 0,
        lastCheckedAt: null,
        idleTimeoutSecs: 30,
      },
      updateCheckResult: { available: false, currentVersion: '0.2.12', latestVersion: '0.2.12', notes: '', isPortable: true },
      failUpdateCheck: false,
      updateInstalls: 0,
      updaterBusy: false,
      emit(name, payload = null) { callbacks[eventHandlers[name]]?.({ event: name, payload }); },
    };
    const desktop = window.testDesktop;
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
      transformCallback(callback) { callbacks[++callbackId] = callback; return callbackId; },
      unregisterCallback(id) { delete callbacks[id]; },
      async invoke(command, argumentsObject = {}) {
        if (command === 'plugin:event|listen') { eventHandlers[argumentsObject.event] = argumentsObject.handler; return ++callbackId; }
        if (command === 'plugin:event|unlisten') return;
        if (command === 'plugin:dialog|open') return desktop.openPaths;
        if (command === 'plugin:dialog|save') { desktop.lastSaveOptions = argumentsObject.options ?? argumentsObject; return desktop.savePath; }
        if (command === 'list_editor_fonts') return ['Georgia', 'Courier New'];
        if (command === 'load_session') return structuredClone(desktop.session);
        if (command === 'save_session') { desktop.session = structuredClone(argumentsObject.session); return; }
        if (command === 'take_pending_paths') return desktop.pendingPaths.splice(0);
        if (command === 'open_external_url') { desktop.openedUrls.push(argumentsObject.url); return; }
        if (command === 'finish_close') { desktop.closed = true; return; }
        if (command === 'app_runtime_info') return structuredClone(desktop.runtimeInfo);
        if (command.startsWith('plugin:window|')) {
          const windowAction = command.slice('plugin:window|'.length);
          (desktop.windowCalls ??= []).push(windowAction);
          if (windowAction === 'toggle_maximize') desktop.maximized = !desktop.maximized;
          if (windowAction === 'is_maximized') return Boolean(desktop.maximized);
          if (windowAction === 'is_focused') return true;
          // Like main.rs: closing asks the page first through `request-close`.
          if (windowAction === 'close') setTimeout(() => desktop.emit('request-close'));
          return;
        }
        if (command === 'plugin:fuzen-title-bar|place_maximize_button') { desktop.maximizePlace = argumentsObject.place; return; }
        if (command === 'get_theme_preference') return desktop.theme ?? 'auto';
        if (command === 'set_theme_preference') { desktop.theme = ['light', 'dark'].includes(argumentsObject.theme) ? argumentsObject.theme : 'auto'; return desktop.theme; }
        if (command === 'get_file_associations_status') {
          desktop.fileAssocStatusCalls = (desktop.fileAssocStatusCalls || 0) + 1;
          const selected = Array.isArray(argumentsObject.selectedIds) ? argumentsObject.selectedIds : [];
          const registered = Boolean(desktop.fileAssocRegistered && selected.length > 0);
          return {
            registered,
            ownedByThisCopy: registered,
            defaultAppsUri: 'ms-settings:defaultapps?registeredAppUser=Markdown%20BBCode',
            effectiveIds: selected,
            entries: ['.md', '.markdown', '.mdbbcode', '.bbcode', '.txt'].map(id => ({
              id,
              kind: 'fileExtension',
              target: id,
              label: id,
              ownerKind: registered && selected.includes(id) ? 'thisAppDirect' : 'unclaimed',
              canDirectClaim: true,
            })),
          };
        }
        if (command === 'apply_file_associations') {
          desktop.fileAssocApplies = desktop.fileAssocApplies || [];
          const selected = Array.isArray(argumentsObject.selectedIds) ? [...argumentsObject.selectedIds] : [];
          desktop.fileAssocApplies.push(selected);
          desktop.fileAssocRegistered = selected.length > 0;
          return {
            registered: desktop.fileAssocRegistered,
            ownedByThisCopy: desktop.fileAssocRegistered,
            defaultAppsUri: 'ms-settings:defaultapps?registeredAppUser=Markdown%20BBCode',
            effectiveIds: selected,
            entries: ['.md', '.markdown', '.mdbbcode', '.bbcode', '.txt'].map(id => ({
              id,
              kind: 'fileExtension',
              target: id,
              label: id,
              ownerKind: desktop.fileAssocRegistered && selected.includes(id) ? 'thisAppDirect' : 'unclaimed',
              canDirectClaim: true,
            })),
          };
        }
        if (command === 'open_default_apps') {
          desktop.openedDefaultApps = (desktop.openedDefaultApps || 0) + 1;
          return;
        }
        if (command === 'plugin:fuzen-updater|get_state') return structuredClone(desktop.updaterState);
        if (command === 'plugin:fuzen-updater|set_mode') {
          desktop.updaterState = { ...desktop.updaterState, mode: argumentsObject.mode };
          desktop.emit('fuzen-updater://state', structuredClone(desktop.updaterState));
          return structuredClone(desktop.updaterState);
        }
        if (command === 'plugin:fuzen-updater|check_now') {
          if (desktop.failUpdateCheck) throw { kind: 'io', message: 'Offline.' };
          const result = desktop.updateCheckResult;
          desktop.updaterState = result?.available
            ? {
                ...desktop.updaterState,
                phase: 'available',
                targetVersion: result.latestVersion,
                notes: result.notes || '',
                sourceLabel: result.isPortable ? 'Portable Release' : 'GitHub Release',
                lastCheckedAt: new Date().toISOString(),
              }
            : {
                ...desktop.updaterState,
                phase: 'upToDate',
                targetVersion: null,
                notes: null,
                lastCheckedAt: new Date().toISOString(),
              };
          desktop.emit('fuzen-updater://state', structuredClone(desktop.updaterState));
          return structuredClone(desktop.updaterState);
        }
        if (command === 'plugin:fuzen-updater|download_update') {
          desktop.updaterState = { ...desktop.updaterState, phase: 'ready' };
          desktop.emit('fuzen-updater://state', structuredClone(desktop.updaterState));
          return structuredClone(desktop.updaterState);
        }
        if (command === 'plugin:fuzen-updater|cancel_download') return;
        if (command === 'plugin:fuzen-updater|apply_update') {
          desktop.updateInstalls += 1;
          desktop.updaterState = { ...desktop.updaterState, phase: 'upToDate', targetVersion: null, notes: null };
          desktop.emit('fuzen-updater://state', structuredClone(desktop.updaterState));
          return;
        }
        if (command === 'plugin:fuzen-updater|consume_last_result') return null;
        if (command === 'plugin:fuzen-updater|switch_to_portable') {
          desktop.updaterState = { ...desktop.updaterState, copyKind: 'portable', canSelfUpdate: true };
          desktop.runtimeInfo = { ...desktop.runtimeInfo, installStatus: 'portable', isPortable: true };
          desktop.emit('fuzen-updater://state', structuredClone(desktop.updaterState));
          return structuredClone(desktop.updaterState);
        }
        if (command === 'plugin:fuzen-updater|repair_installation') return;
        if (command === 'set_updater_busy') { desktop.updaterBusy = Boolean(argumentsObject.busy); return; }
        if (command === 'open_data_folder') { desktop.openedDataFolder = true; return; }
        if (command === 'move_data_location') { desktop.lastMoveToLocal = argumentsObject.toLocal; return; }
        if (command === 'path_info') {
          const clean = String(argumentsObject.path || '').replace(/^\\\\\?\\/, '').replace(/[\\/]+$/, '');
          const existsFile = Object.keys(desktop.files).some(p => p.toLowerCase() === clean.toLowerCase());
          const prefix = clean.toLowerCase() + '\\';
          const existsDir = /^[A-Za-z]:\\?$/.test(clean) || Object.keys(desktop.files).some(p => p.toLowerCase().startsWith(prefix));
          return { path: clean, exists: existsFile || existsDir, isDir: !existsFile && existsDir };
        }
        if (command === 'list_directory') {
          const cleanRoot = String(argumentsObject.path || '').replace(/^\\\\\?\\/, '').replace(/[\\/]+$/, '') || 'C:\\';
          const rootLower = (/^[A-Za-z]:$/.test(cleanRoot) ? `${cleanRoot}\\` : `${cleanRoot}\\`).toLowerCase();
          const entries = Object.keys(desktop.files)
            .filter(filePath => {
              const lower = filePath.toLowerCase();
              const idx = lower.lastIndexOf('\\');
              const parentLower = idx === 2 ? lower.slice(0, 3) : idx > 2 ? lower.slice(0, idx + 1) : '';
              return parentLower === (cleanRoot.endsWith('\\') ? cleanRoot.toLowerCase() : rootLower);
            })
            .filter(filePath => /\.(md|markdown|mdbbcode|txt|bbcode)$/i.test(filePath))
            .map(filePath => ({
              name: filePath.split('\\').at(-1),
              path: filePath,
              isDir: false,
              kind: /\.bbcode$/i.test(filePath) ? 'bbcode' : /\.txt$/i.test(filePath) ? 'txt' : 'markdown',
              hasReadable: true,
            }));
          return { root: /^[A-Za-z]:$/.test(cleanRoot) ? `${cleanRoot}\\` : cleanRoot, parent: null, entries, truncated: false };
        }
        if (command === 'search_directory') return [];
        if (command === 'reveal_in_explorer') return;
        if (command === 'fetch_remote_image') {
          if (typeof desktop.fetchRemoteImage === 'function') return desktop.fetchRemoteImage(argumentsObject.url);
          throw { kind: 'io', message: 'Offline image proxy disabled in mock' };
        }
        if (command === 'read_file') {
          if (!desktop.files[argumentsObject.path]) throw { kind: 'missing', message: 'Missing file' };
          return structuredClone(desktop.files[argumentsObject.path]);
        }
        if (command === 'save_file') {
          if (desktop.failSave || (desktop.failOutput && argumentsObject.path.endsWith('.bbcode'))) throw { kind: 'io', message: 'Disk is full' };
          if ((desktop.files[argumentsObject.path]?.revision || null) !== argumentsObject.expectedRevision) throw { kind: 'conflict', message: 'Changed outside editor' };
          const snapshot = { path: argumentsObject.path, content: argumentsObject.content, revision: String(++revisionCounter) };
          desktop.files[argumentsObject.path] = snapshot;
          return structuredClone(snapshot);
        }
        throw new Error(`Unhandled command: ${command}`);
      },
    };
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
});

async function openViewMenu(page) {
  const popover = page.locator('#view-menu-popover');
  if (await popover.isHidden()) {
    await page.locator('#view-menu-toggle').click();
    await expect(popover).toBeVisible();
  }
  return popover;
}
/** Picks from one of the dropdowns in Settings. */
async function chooseOption(page, label, option) {
  await page.locator('#settings-dialog').getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function setSource(page, content) {
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.getByRole('textbox', { name: 'Markdown Source' }).fill(content);
  // Mode switches keep the caret: start every document at its top.
  await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(field => field.sourceField.setSelectionRange(0, 0));
}
async function saveDraft(page, path = 'C:\\Page.md') {
  await page.evaluate(selected => { window.testDesktop.savePath = selected; }, path);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate(selected => Boolean(window.testDesktop.files[selected]), /\.(mdbbcode|md|markdown)$/i.test(path) ? path : path + '.md')).toBe(true);
}

// ==> Section 2 - Markdown UI And Conversion <==
test('Ctrl+Delete removes the next word in paragraphs and list items across modes', async ({ page }) => {
  await page.keyboard.press('Control+Shift+p');
  for (const mode of ['Visual', 'Hybrid', 'Source']) {
    for (const prefix of ['', '- ']) {
      const text = prefix + 'remove remainder\n\n' + Array.from({ length: 150 }, (_, i) => 'Paragraph ' + i).join('\n\n');
      await setSource(page, text);
      await page.getByRole('button', { name: mode, exact: true }).click();
      const field = mode === 'Visual' ? page.locator('.tiptap') : mode === 'Hybrid'
        ? page.getByLabel('Active Block Markdown', { exact: true }) : page.getByLabel('Markdown Source', { exact: true });
      await field.press('Control+Home');
      if (mode !== 'Visual' && prefix) { await field.press('ArrowRight'); await field.press('ArrowRight'); }
      await field.press('Control+Delete');
      await expect(page.locator('#bbcode-preview-output')).toHaveValue(/^(?:\[list\]\[\*\])? *remainder/);
      await page.getByRole('button', { name: 'Source', exact: true }).click();
      await expect(page.getByLabel('Markdown Source', { exact: true })).toHaveSource(/^(?:- )? *remainder\n/);
    }
  }
});

test('pinned tabs persist, cycle in visible order and explicitly closed drafts reopen', async ({ page }) => {
  await setSource(page, 'First draft');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Second draft');
  const tabs = page.getByRole('tablist', { name: 'Documents' }).getByRole('tab');
  await tabs.nth(1).click({ button: 'right' });
  await page.getByText('Pin Tab', { exact: true }).click();
  await expect(tabs.first()).toHaveAccessibleName(/Pinned.*Untitled 2/);
  await page.keyboard.press('Control+w');
  await tabs.first().click({ button: 'middle' });
  await expect(tabs).toHaveCount(2);
  await page.keyboard.press('Control+PageUp');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+PageDown');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session.documents.some(doc => doc.pinned))).toBe(true);
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(tabs.first()).toHaveAccessibleName(/Pinned.*Untitled 2/);
  await tabs.first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close', exact: true }).click();
  await expect(tabs).toHaveCount(1);
  await page.keyboard.press('Control+Shift+t');
  await expect(tabs.first()).toHaveAccessibleName(/Pinned.*Untitled 2/);
  await expect(page.getByLabel('Markdown Source', { exact: true })).toHaveSource('Second draft');
});

for (const mode of ['Visual', 'Hybrid']) {
  test(`selected ${mode} blocks copy, cut and paste Markdown with undo`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await setSource(page, '# Alpha\n\nMiddle\n\nLast');
    await page.getByRole('button', { name: mode, exact: true }).click();
    const field = mode === 'Visual' ? page.locator('.tiptap') : page.getByLabel('Active Block Markdown', { exact: true });
    await field.press('Control+Home');
    await field.press('Escape');
    await page.keyboard.press('Control+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^# Alpha\s*$/);
    if (mode === 'Visual') {
      const formats = await page.evaluate(async () => (await navigator.clipboard.read())[0].types);
      expect(formats).toContain('text/html');
    }
    await page.keyboard.press('Control+x');
    await expect(page.locator(mode === 'Visual' ? '.tiptap' : '#hybrid-blocks')).not.toContainText('Alpha');
    await page.keyboard.press('Control+z');
    if (mode === 'Hybrid') {
      await page.locator('.hybrid-block').first().click();
      await field.press('Control+Home');
      await field.press('Escape');
    } else {
      await expect(page.locator('.tiptap')).toContainText('Alpha');
      await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
    }
    if (mode === 'Visual') {
      await page.locator('.tiptap').getByText('Last', { exact: true }).hover();
      await page.getByRole('button', { name: 'Block Actions And Drag Handle' }).click({ modifiers: ['Control'] });
    } else {
      const last = page.locator('.hybrid-block').filter({ has: page.getByText('Last', { exact: true }) });
      await last.hover();
      await last.locator('.block-handle').click({ modifiers: ['Control'] });
    }
    await page.keyboard.press('Control+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^# Alpha\s+Last\s*$/);
    await page.evaluate(() => navigator.clipboard.writeText('## Replaced'));
    await page.keyboard.press('Control+v');
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(page.getByLabel('Markdown Source', { exact: true })).toHaveSource(/^## Replaced\n+Middle\s*$/);
  });
}

test('reopening a closed saved tab reads the current file contents', async ({ page }) => {
  await setSource(page, 'Saved text');
  await saveDraft(page);
  await page.keyboard.press('Control+w');
  await expect(page.getByRole('tab', { name: /Page\.md/ })).toHaveCount(0);
  await page.evaluate(() => Object.assign(window.testDesktop.files['C:\\Page.md'], { content: 'Edited on disk', revision: 'updated' }));
  await page.keyboard.press('Control+Shift+t');
  await expect(page.getByLabel('Markdown Source', { exact: true })).toHaveSource('Edited on disk');
});

test('tabs reorder by pointer and both keyboard shortcuts within their pin group', async ({ page }) => {
  const tabs = page.locator('#tabs [role="tab"]');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.keyboard.press('Shift+PageUp');
  await expect(tabs.nth(1)).toHaveText('Untitled 3');
  await page.keyboard.press('Control+Shift+ArrowUp');
  await expect(tabs.first()).toHaveText('Untitled 3');
  const target = await tabs.last().boundingBox();
  await tabs.first().dragTo(tabs.last(), { targetPosition: { x: target.width - 2, y: target.height / 2 } });
  await expect(tabs.last()).toHaveText('Untitled 3');
  await tabs.last().click({ button: 'right' });
  await page.getByText('Pin Tab', { exact: true }).click();
  await page.keyboard.press('Shift+PageDown');
  await expect(tabs.first()).toHaveAccessibleName(/Pinned.*Untitled 3/);
});

for (const mode of ['Source', 'Visual', 'Hybrid']) {
  test(`Ctrl+Enter toggles a checkbox in ${mode} and preserves surrounding items`, async ({ page }) => {
    await setSource(page, '- [ ] First\n- [ ] Second');
    await page.getByRole('button', { name: mode, exact: true }).click();
    const field = mode === 'Source' ? page.locator('#markdown-source') : mode === 'Hybrid' ? page.getByLabel('Active Block Markdown') : page.locator('.tiptap');
    await field.press('Control+End');
    await field.press('Control+Enter');
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(page.locator('#markdown-source')).toHaveSource(/- \[ \] First\s+- \[x\] Second/);
  });
}

test('Ctrl+Enter toggles callout disclosure in Visual and Hybrid and changes the Source marker', async ({ page }) => {
  const markdown = '> [!note]+ Title\n> Body';
  await setSource(page, markdown);
  for (const mode of ['Visual', 'Hybrid']) {
    await page.getByRole('button', { name: mode, exact: true }).click();
    const field = mode === 'Visual' ? page.locator('.tiptap').getByText('Body', { exact: true }) : page.getByLabel('Active Block Markdown');
    await field.click();
    await page.keyboard.press('Control+Enter');
    if (mode === 'Visual') await expect(page.getByLabel('Toggle Callout')).toHaveAttribute('aria-expanded', 'false');
    else await expect(page.locator('.hybrid-preview details')).not.toHaveAttribute('open', '');
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(page.locator('#markdown-source')).toHaveSource(markdown);
  }
  await page.locator('#markdown-source').press('Control+Home');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('#markdown-source')).toHaveSource(markdown.replace(']+', ']-'));
});

test('visual editing, Markdown source, and independent tabs', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).fill('A Markdown description');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('A Markdown description');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Second document');
  await page.getByRole('tab', { name: /Untitled 1/ }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('A Markdown description');
});

test('spoilers, colors, and centered blocks render and export', async ({ page }) => {
  const source = '<div style="text-align: center">\n\n# Title\n\n||\n\n<span style="color: #e6a050">Hidden **text**</span>\n\nSecond paragraph\n\n||\n\n</div>';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Visual', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.tiptap h1')).toHaveText('Title');
  await expect(page.locator('.tiptap [data-spoiler-block] p')).toHaveCount(2);
  await expect(page.locator('.tiptap [data-spoiler-block]')).toContainText('Second paragraph');
  await saveDraft(page);
  await page.evaluate(() => { window.testDesktop.savePath = 'C:\\Page.bbcode'; });
  await page.getByRole('button', { name: 'Export BBCode…', exact: true }).click();
  await expect(page.locator('#save-status')).toHaveText('BBCode Exported');
  const output = await page.evaluate(() => window.testDesktop.files['C:\\Page.bbcode'].content);
  expect(output).toContain('[center]');
  expect(output).toContain('[spoiler]');
  expect(output).toContain('[color=#e6a050]');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(source);
});

test('formatting buttons update the Markdown source', async ({ page }) => {
  await page.locator('#format-show-all').click();
  const visual = page.getByRole('textbox', { name: 'Visual Markdown Editor' });
  await visual.fill('Selected text');
  await visual.press('Control+a');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.getByRole('button', { name: 'Spoiler', exact: true }).click();
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.getByLabel('Hex Color', { exact: true }).fill('ff0000');
  await page.getByRole('button', { name: 'Apply Color', exact: true }).click();
  await page.getByRole('button', { name: 'Center', exact: true }).click();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const source = await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(element => element.sourceField.value);
  expect(source).toContain('text-align: center');
  expect(source).toContain('color: #ff0000');
  expect(source).toContain('||');
  expect(source).toContain('**');
});

test('autosave writes only Markdown and leaves existing BBCode untouched', async ({ page }) => {
  await page.evaluate(() => { window.testDesktop.files['C:\\Page.bbcode'] = { path: 'C:\\Page.bbcode', content: 'Keep this', revision: 'existing' }; });
  await setSource(page, '**First**');
  await saveDraft(page);
  await page.locator('#markdown-source').fill('**Second**');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Page.md'].content)).toBe('**Second**');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Page.bbcode'].content)).toBe('Keep this');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');
});

test('unsupported export content stays saved and raises an error only on export', async ({ page }) => {
  await setSource(page, '3. Not allowed');
  await saveDraft(page);
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');
  await page.getByRole('button', { name: 'Copy BBCode', exact: true }).click();
  await expect(page.locator('#notice')).toContainText('numbered lists starting at 1');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Page.md'].content)).toBe('3. Not allowed');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Page.bbcode'])).toBeUndefined();
});

test('import reports unsupported tags and preserves the original file', async ({ page }) => {
  await page.evaluate(() => {
    window.testDesktop.files['C:\\Original.bbcode'] = { path: 'C:\\Original.bbcode', content: '[b]Title[/b][u]Underlined[/u][font=Papyrus]Styled[/font][sup]Up[/sup][spoiler]Hidden[/spoiler]', revision: 'original' };
    window.testDesktop.openPaths = ['C:\\Original.bbcode'];
  });
  await page.getByRole('button', { name: 'Import BBCode', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Unsupported [sup]');
  await expect(page.getByRole('dialog')).toContainText('Font Papyrus was removed');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/\*\*Title\*\*<u>Underlined<\/u>/);
  await saveDraft(page, 'C:\\Original.imported.md');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Original.bbcode'].revision)).toBe('original');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Original.imported.bbcode'])).toBeUndefined();
});

test('legacy recovery is offered for import without automatic conversion', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify({ version: 1, documents: [{ id: 'old', name: 'Draft', content: '[b]Recovered[/b]', path: null }] })));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Recovered BBCode (1)' }).click();
  await expect(page.getByRole('textbox', { name: 'Visual Markdown Editor' })).toContainText('Recovered');
  await expect(page.locator('#recovered')).toBeHidden();
  expect(await page.evaluate(() => window.testDesktop.session.version)).toBe(2);
});

test('source save failures prevent closing and retain recovery', async ({ page }) => {
  await setSource(page, 'Original');
  await saveDraft(page);
  await page.evaluate(() => { window.testDesktop.failSave = true; });
  await page.getByRole('textbox', { name: 'Markdown Source' }).fill('Recover this');
  await expect(page.locator('#notice')).toContainText('Disk is full');
  await page.evaluate(() => window.testDesktop.emit('request-close'));
  await expect.poll(() => page.evaluate(() => window.testDesktop.session.documents.find(documentRecord => documentRecord.path)?.content)).toBe('Recover this');
  expect(await page.evaluate(() => window.testDesktop.closed)).toBe(false);
});

test('light, dark, and narrow layouts fit the window', async ({ page }) => {
  await setSource(page, '# Mod Description\n\nA **Markdown** original with a BBCode copy.\n\n||Hidden details||');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.screenshot({ path: 'test-results/markdown-light.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'test-results/markdown-dark.png' });
  await page.setViewportSize({ width: 720, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.tiptap')).toBeVisible();
});

// ==> Section 3 - Metadata And Selection State <==
test('new documents default to ordinary Markdown without app metadata', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).fill('Body');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('Body');
  await saveDraft(page, 'C:\\New Document');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\New Document.bbcode'])).toBeUndefined();
});

test('BBCode Format property toggles Nexus, Steam, and Off across files and auto-switches tabs', async ({ page }) => {
  const chunkRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('properties-panel')));
  const source = '---\nformat: mdbbcode\nversion: 1\ntarget: forum\n# Retain this\nauthor: Someone\n---\n\n# Heading\n\n**Original**';
  await setSource(page, source);
  await saveDraft(page, 'C:\\Page.mdbbcode');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');
  await page.getByRole('button', { name: 'Copy BBCode', exact: true }).click();
  await expect(page.locator('#notice')).toContainText('Unsupported Target');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  const bbcodeGroup = page.getByRole('group', { name: 'BBCode Format', exact: true });
  await expect(page.locator('.bbcode-format-hint')).toContainText('Unsupported: forum');
  await bbcodeGroup.getByRole('button', { name: 'Steam', exact: true }).click();
  await expect(bbcodeGroup.getByRole('button', { name: 'Steam', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(page.locator('#bbcode-preview-title')).toHaveText('Steam BBCode Preview');
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue('[h1]Heading[/h1]\n[b]Original[/b]');

  // Headerless .mdbbcode shows Off following global, and tab switches auto-update the active dialect.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, '# Second');
  await saveDraft(page, 'C:\\Second.mdbbcode');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(bbcodeGroup.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#bbcode-preview-title')).toHaveText('Nexus BBCode Preview');
  await page.getByRole('tab', { name: 'Page.mdbbcode', exact: true }).click();
  await expect(page.locator('#bbcode-preview-title')).toHaveText('Steam BBCode Preview');

  await bbcodeGroup.getByRole('button', { name: 'Nexus', exact: true }).click();
  await expect(page.locator('#bbcode-preview-title')).toHaveText('Nexus BBCode Preview');
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue('[size=6][b]Heading[/b][/size]\n[b]Original[/b]');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(/bbcodeFormat: nexus[\s\S]*author: Someone/);
  await expect(page.locator('#markdown-source')).not.toHaveSource(/^target:/m);

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await bbcodeGroup.getByRole('button', { name: 'Off', exact: true }).click();
  await expect(bbcodeGroup.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).not.toHaveSource(/bbcodeFormat:|target:/);
  expect(await chunkRequested()).toBe(true);
});

test('arbitrary regular Markdown frontmatter remains intact while editing', async ({ page }) => {
  const source = '---\nversion: 22\nformat: article\ntarget: readers\ntitle: Example\n---\n\nBody';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap')).toHaveText('Body');
  await expect(page.getByRole('group', { name: 'BBCode Format', exact: true })).toHaveCount(0);
  await page.locator('.tiptap').fill('Edited');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(source.replace('Body', 'Edited'));
  await saveDraft(page);
});

test('Save As preserves source and does not inject metadata', async ({ page }) => {
  await setSource(page, '**Body**');
  await saveDraft(page);
  await page.evaluate(() => { window.testDesktop.savePath = 'C:\\Copy.md'; });
  await page.getByRole('button', { name: 'Save As', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Copy.md']?.content)).toBe('**Body**');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Page.md'].content)).toBe('**Body**');
});

async function selectText(page, selector, entireNode = false) {
  await page.locator(selector).evaluate((element, selectAll) => {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    if (!selectAll) range.collapse(true);
    element.closest('.tiptap').focus();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, entireNode);
}

test('formatting controls follow the cursor, selection, mixed styles, and tab changes', async ({ page }) => {
  await setSource(page, '# Heading\n\n**Bold text** and plain text\n\n*Italic text*\n\nNormal paragraph');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await selectText(page, '.tiptap h1');
  await expect(page.getByLabel('Paragraph Style')).toHaveValue('1');
  await selectText(page, '.tiptap strong', true);
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Paragraph Style')).toHaveValue('0');
  await selectText(page, '.tiptap em', true);
  await expect(page.getByRole('button', { name: 'Italic', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await selectText(page, '.tiptap', true);
  await expect(page.getByLabel('Paragraph Style')).toHaveValue('mixed');
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await selectText(page, '.tiptap p:last-child');
  await expect(page.getByLabel('Paragraph Style')).toHaveValue('0');
  await page.getByLabel('Paragraph Style').selectOption('2');
  await expect(page.locator('.tiptap h2')).toHaveText('Normal paragraph');
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).press('Control+z');
  await expect(page.getByLabel('Paragraph Style')).toHaveValue('0');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.getByLabel('Paragraph Style')).toHaveValue('0');
  await expect(page.getByRole('button', { name: 'Italic', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

// ==> Section 4 - Actionable Output Failures <==
test('headerless legacy documents stay editable without forced initialization', async ({ page }) => {
  await page.evaluate(() => {
    window.testDesktop.files['C:\\Page.mdbbcode'] = { path: 'C:\\Page.mdbbcode', content: '**Body**', revision: 'original' };
    window.testDesktop.openPaths = ['C:\\Page.mdbbcode'];
  });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.tiptap')).toHaveText('Body');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('**Body**');
});

test('malformed YAML saves and export reports the problem without changing it', async ({ page }) => {
  const source = '---\ntitle: [\n---\n\nBody';
  await setSource(page, source);
  await saveDraft(page);
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');
  await page.getByRole('button', { name: 'Copy BBCode', exact: true }).click();
  await expect(page.locator('#notice')).toContainText('Invalid YAML');
  await expect(page.locator('#markdown-source')).toHaveSource(source);
});

test('explicit export reviews existing files and protects the imported original', async ({ page }) => {
  await setSource(page, '**Body**');
  await page.evaluate(() => {
    window.testDesktop.files['C:\\Page.bbcode'] = { path: 'C:\\Page.bbcode', content: 'Keep this', revision: 'existing' };
    window.testDesktop.savePath = 'C:\\Page.bbcode';
  });
  await page.getByRole('button', { name: 'Export BBCode…', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Replace Existing BBCode');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Page.bbcode'].content)).toBe('Keep this');
  await page.getByRole('button', { name: 'Replace File', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Page.bbcode'].content)).toBe('[b]Body[/b]');
});

// ==> Section 5 - Persistent Color Picker <==
test('picker preserves visual selection and last color is independent of selected text', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await setSource(page, 'First paragraph\n\n<span style="color: #0000ff">Blue text</span>');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await selectText(page, '.tiptap p:first-child', true);
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.getByLabel('Hex Color', { exact: true }).fill('f00');
  await page.getByRole('button', { name: 'Apply Color', exact: true }).click();
  await expect(page.locator('.tiptap p:first-child span')).toHaveCSS('color', 'rgb(255, 0, 0)');
  await selectText(page, '.tiptap p:last-child', true);
  await expect(page.locator('#apply-color')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#apply-color')).toHaveAttribute('data-color', '#ff0000');
  await page.getByRole('button', { name: 'Apply Last Color', exact: true }).click();
  await expect(page.locator('.tiptap p:last-child span')).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect(page.locator('.color-window')).not.toBeVisible();
});

test('mode persists on cancel and last-applied color persists after reload', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).fill('Color this');
  await selectText(page, '.tiptap p', true);
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.locator('.color-window').getByRole('button', { name: 'RGB', exact: true }).click();
  await page.locator('.color-window .fui-cp-channels').getByLabel('Red', { exact: true }).fill('18');
  await page.locator('.color-window .fui-cp-channels').getByLabel('Green', { exact: true }).fill('52');
  await page.locator('.color-window .fui-cp-channels').getByLabel('Blue', { exact: true }).fill('86');
  await page.getByRole('button', { name: 'Apply Color', exact: true }).click();
  await expect(page.locator('#apply-color')).toHaveAttribute('data-color', '#123456');
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.locator('.color-window').getByRole('button', { name: 'HSL', exact: true }).click();
  await page.locator('.color-window .fui-cp-channels').getByLabel('Hue', { exact: true }).fill('120');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session.preferences)).toMatchObject({ colorMode: 'hsl', lastColor: '#123456', dismissedPrompts: {} });
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#apply-color')).toHaveAttribute('data-color', '#123456');
  await page.locator('#format-show-all').click();
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await expect(page.locator('.color-window').getByRole('button', { name: 'HSL', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#color-preview-value')).toHaveText('#123456');
});

test('invalid input cannot apply and source selection survives the picker', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await setSource(page, 'Before Selected After');
  await page.locator('#markdown-source').evaluate(element => element.sourceField.setSelectionRange(7, 15));
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.getByLabel('Hex Color', { exact: true }).fill('not hex');
  await page.getByRole('button', { name: 'Apply Color', exact: true }).click();
  await expect(page.locator('#color-error')).toContainText('hexadecimal');
  await expect(page.locator('.color-window')).toBeVisible();
  await page.getByLabel('Hex Color', { exact: true }).fill('00ff00');
  await page.getByRole('button', { name: 'Apply Color', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('Before <span style="color: #00ff00">Selected</span> After');
});

test('Font menu previews Nexus fonts and applies, reflects and removes them across modes', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await setSource(page, 'First words\n\nSecond words');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await selectText(page, '.tiptap p:first-child', true);
  await page.getByRole('button', { name: 'Font', exact: true }).click();
  const menu = page.locator('.font-menu');
  await expect(menu.getByRole('menuitemradio')).toHaveCount(12);
  await expect(menu.getByRole('menuitemradio', { name: 'Default', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.getByRole('menuitemradio', { name: 'Courier New', exact: true }).locator('span')).toHaveCSS('font-family', '"Courier New"');
  await menu.getByRole('menuitemradio', { name: 'Georgia', exact: true }).click();
  await expect(page.locator('.tiptap p:first-child span')).toHaveCSS('font-family', 'Georgia');
  await expect(page.locator('#font-menu')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Font', exact: true }).click();
  await expect(menu.getByRole('menuitemradio', { name: 'Georgia', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('<span style="font-family: Georgia">First words</span>\n\nSecond words');
  await page.locator('#markdown-source').evaluate(element => element.sourceField.setSelectionRange(element.sourceField.value.indexOf('Second'), element.sourceField.value.indexOf('Second') + 6));
  await page.getByRole('button', { name: 'Font', exact: true }).click();
  await page.locator('.font-menu').getByRole('menuitemradio', { name: 'Impact', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('<span style="font-family: Georgia">First words</span>\n\n<span style="font-family: Impact">Second</span> words');

  // Hybrid renders the font in previews of inactive blocks.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#hybrid-blocks span[style*="font-family"]').first()).toHaveCSS('font-family', 'Georgia');
  // ...and in the live preview of the block being edited.
  await page.locator('#hybrid-blocks .hybrid-block:not(.blank-block)').first().click();
  await expect(page.locator('#hybrid-blocks .cm-content [style*="font-family: Georgia"]').first()).toHaveCSS('font-family', 'Georgia');

  // Default removes the font in Visual.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await selectText(page, '.tiptap p:first-child span', true);
  await page.getByRole('button', { name: 'Font', exact: true }).click();
  await page.locator('.font-menu').getByRole('menuitemradio', { name: 'Default', exact: true }).click();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('First words\n\n<span style="font-family: Impact">Second</span> words');
});

test('HSL and visual sliders update the preview and picker fits light dark and narrow views', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.locator('.color-window').getByRole('button', { name: 'HSL', exact: true }).click();
  await page.locator('.color-window .fui-cp-channels').getByLabel('Hue', { exact: true }).fill('120');
  await page.locator('.color-window .fui-cp-channels').getByLabel('Saturation', { exact: true }).fill('100');
  await page.locator('.color-window .fui-cp-channels').getByLabel('Lightness', { exact: true }).fill('50');
  await expect(page.locator('#color-preview-value')).toHaveText('#00ff00');
  const hueSlider = page.locator('.color-window').getByRole('slider', { name: 'Hue', exact: true });
  await hueSlider.focus();
  await page.keyboard.press('End');
  await expect(page.locator('#color-preview-value')).toHaveText('#ff0000');
  await page.screenshot({ path: 'test-results/color-light.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'test-results/color-dark.png' });
  await page.setViewportSize({ width: 720, height: 480 });
  await expect(page.getByRole('button', { name: 'Apply Color', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.color-window')).not.toBeVisible();
  await expect(page.locator('#apply-color')).toHaveAttribute('data-color', '#e6a050');
});

test('tables tasks and folded callouts edit visually and report lossy export', async ({ page }) => {
  const source = '- [x] Done\n- [ ] Pending\n\n| Name | Value |\n| --- | --- |\n| One | Two |\n\n> [!warning]- Before Installing\n> Back up your files.';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap table')).toBeVisible();
  await expect(page.locator('.tiptap input[type=checkbox]')).toHaveCount(2);
  await expect(page.getByLabel('Callout Title')).toHaveValue('Before Installing');
  await page.getByRole('button', { name: 'Toggle Callout', exact: true }).click();
  await expect(page.locator('.tiptap [data-callout-body]')).toBeVisible();
  await page.getByLabel('Callout Title').fill('Install Safely');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(/\[!warning\]- Install Safely/);
  await page.getByRole('button', { name: 'Copy BBCode', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('BBCode Export Notes');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(/Install Safely/);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.screenshot({ path: 'test-results/markdown-blocks.png' });
});

// ==> Section 6 - Interactive Workflows And Parity <==
test('link dialog submits on Enter, edits existing links and removes links', async ({ page }) => {
  const visual = page.getByRole('textbox', { name: 'Visual Markdown Editor' });
  await visual.fill('Visit Example');
  await visual.press('Control+a');
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  const input = page.getByLabel('Value', { exact: true });
  await input.fill('https://example.com');
  await input.press('Enter');
  await expect(page.locator('.tiptap a')).toHaveAttribute('href', 'https://example.com');

  await selectText(page, '.tiptap a');
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(input).toHaveValue('https://example.com');
  await input.fill('https://nexusmods.com');
  await page.getByRole('button', { name: 'Save Link', exact: true }).click();
  await expect(page.locator('.tiptap a')).toHaveAttribute('href', 'https://nexusmods.com');

  await selectText(page, '.tiptap a');
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Link', exact: true }).click();
  await expect(page.locator('.tiptap a')).toHaveCount(0);
});

test('contextual table bar edits rows and columns and deletes tables', async ({ page }) => {
  await setSource(page, 'Intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#table-toolbar')).toBeHidden();
  await page.locator('.tiptap td').first().click();
  await expect(page.locator('#table-toolbar')).toBeVisible();
  await page.getByRole('button', { name: 'Row Below', exact: true }).click();
  await expect(page.locator('.tiptap tr')).toHaveCount(3);
  await page.getByRole('button', { name: 'Column Right', exact: true }).click();
  await expect(page.locator('.tiptap tr').first().locator('th, td')).toHaveCount(3);
  await page.getByRole('button', { name: 'Delete Column', exact: true }).click();
  await expect(page.locator('.tiptap tr').first().locator('th, td')).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete Row', exact: true }).click();
  await expect(page.locator('.tiptap tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete Table', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await expect(page.locator('#table-toolbar')).toBeHidden();
});

test('editing in Visual keeps single blank lines around tables', async ({ page }) => {
  const table = '| A   | B   |\n| --- | --- |\n| 1   | 2   |';
  const source = `Before\n\n${table}\n\n${table}\n\nAfter\n`;
  const field = page.locator('#markdown-source');
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap td').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(field).toHaveSource(source.replace('| 1   |', '| 1x  |'));

  // An edit outside the table re-serializes the document too, and shrinks gaps doubled by earlier versions.
  await setSource(page, `Before\n\n\n${table}\n\n\nAfter\n`);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p', { hasText: 'After' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(field).toHaveSource(`Before\n\n${table}\n\nAfterx\n`);
});

test('Ctrl+Enter inserts a table row below the current one, ahead of toggling a surrounding callout', async ({ page }) => {
  const rows = page.locator('.tiptap tr');
  await setSource(page, '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap td').nth(1).click();
  await expect(page.getByRole('button', { name: 'Row Below', exact: true })).toHaveAttribute('title', 'Add Row Below (Ctrl+Enter)');
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('new');
  await expect(rows).toHaveText(['AB', '12x', 'new', '34']);
  await expect(rows.nth(2).locator('td').nth(1)).toHaveText('new');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveText(['AB', '12x', '34']);

  await page.locator('.tiptap th').first().click();
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('top');
  await expect(rows).toHaveText(['AB', 'top', '12x', '34']);
  await expect(rows.nth(1).locator('td')).toHaveCount(2);

  await setSource(page, '> [!note]+ Title\n> | A | B |\n> | --- | --- |\n> | 1 | 2 |');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap td').first().click();
  await page.keyboard.press('Control+Enter');
  await expect(rows).toHaveCount(3);
  await expect(page.getByLabel('Toggle Callout')).toHaveAttribute('aria-expanded', 'true');
});

test('column menu sorts table rows in natural order as one undo step', async ({ page }) => {
  const rows = page.locator('.tiptap tr');
  const sortBy = async (column, label) => {
    const cell = await rows.first().locator('th, td').nth(column).boundingBox();
    await page.mouse.move(cell.x + 20, cell.y + cell.height / 2);
    await page.getByRole('button', { name: 'Drag Or Open Column Actions', exact: true }).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  };
  const source = '| Key | Value |\n| --- | --- |\n| item 10 | a |\n|  | b |\n| **Item 2** | c |\n| élan | d |\n| Echo | e |\n| item 2 | f |\n| Zed | g |';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const original = ['KeyValue', 'item 10a', 'b', 'Item 2c', 'éland', 'Echoe', 'item 2f', 'Zedg'];
  await expect(rows).toHaveText(original);

  await page.locator('.tiptap td').first().click();
  await page.keyboard.press('End');
  await sortBy(0, 'Sort Ascending');
  await expect(rows).toHaveText(['KeyValue', 'Echoe', 'éland', 'Item 2c', 'item 2f', 'item 10a', 'Zedg', 'b']);
  await expect(rows.nth(3).locator('strong')).toHaveText('Item 2');
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveText(original);

  await sortBy(0, 'Sort Descending');
  await expect(rows).toHaveText(['KeyValue', 'Zedg', 'item 10a', 'Item 2c', 'item 2f', 'éland', 'Echoe', 'b']);
  await page.keyboard.type('!');
  await expect(rows.nth(2)).toHaveText('item 10!a');

  await sortBy(1, 'Sort Ascending');
  await expect(rows).toHaveText(['KeyValue', 'item 10!a', 'b', 'Item 2c', 'éland', 'Echoe', 'item 2f', 'Zedg']);

  // Sorting an already sorted table changes nothing, so Undo goes back past it to the previous sort.
  await sortBy(1, 'Sort Ascending');
  await page.keyboard.press('Control+z');
  await expect(rows.nth(1)).toHaveText('Zedg');

  await page.locator('.tiptap td').first().click();
  await page.getByRole('button', { name: 'Header Row', exact: true }).click();
  await expect(page.locator('.tiptap th')).toHaveCount(0);
  await sortBy(1, 'Sort Descending');
  await expect(rows).toHaveText(['KeyValue', 'Zedg', 'item 2f', 'Echoe', 'éland', 'Item 2c', 'b', 'item 10!a']);
  await sortBy(1, 'Sort Ascending');
  await expect(rows.last()).toHaveText('KeyValue');
});

test('column menu sorts negatives, decimals, currency, units by value and keeps version columns natural', async ({ page }) => {
  const rows = page.locator('.tiptap tr');
  const sortBy = async (column, label) => {
    const cell = await rows.first().locator('th, td').nth(column).boundingBox();
    await page.mouse.move(cell.x + 20, cell.y + cell.height / 2);
    await page.getByRole('button', { name: 'Drag Or Open Column Actions', exact: true }).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  };

  const source = [
    '| Value | Version |',
    '| --- | --- |',
    '| 10 | 1.10 |',
    '|  | 1.2.0 |',
    '| -5 | 1.9 |',
    '| 0.5 | 1.2 |',
    '| -10 | 2 |',
    '| 0,25 | 1 |',
    '| $1,200 |  |',
    '| 2 kg | 1.1 |',
  ].join('\n');

  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const original = await rows.allTextContents();

  await sortBy(0, 'Sort Ascending');
  await expect(rows).toHaveText([
    'ValueVersion',
    '-102',
    '-51.9',
    '0,251',
    '0.51.2',
    '2 kg1.1',
    '101.10',
    '$1,200',
    '1.2.0',
  ]);

  await page.keyboard.press('Control+z');
  await expect(rows).toHaveText(original);

  await sortBy(0, 'Sort Descending');
  await expect(rows).toHaveText([
    'ValueVersion',
    '$1,200',
    '101.10',
    '2 kg1.1',
    '0.51.2',
    '0,251',
    '-51.9',
    '-102',
    '1.2.0',
  ]);

  await sortBy(1, 'Sort Ascending');
  await expect(rows).toHaveText([
    'ValueVersion',
    '0,251',
    '2 kg1.1',
    '0.51.2',
    '1.2.0',
    '-51.9',
    '101.10',
    '-102',
    '$1,200',
  ]);
});

test('inline callout controls change type and folding and preserve custom types', async ({ page }) => {
  await setSource(page, '> [!warning]- Careful\n> Watch out\n\n> [!custom-box] Custom\n> Keep identifier');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.getByLabel('Callout Type').nth(0)).toHaveValue('warning');
  await expect(page.getByLabel('Callout Folding').nth(0)).toHaveValue('-');
  await page.getByLabel('Callout Type').nth(0).selectOption('tip');
  await page.getByLabel('Callout Folding').nth(0).selectOption('+');
  await expect(page.getByLabel('Callout Type').nth(1)).toHaveValue('custom-box');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const source = await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(element => element.sourceField.value);
  expect(source).toContain('> [!tip]+ Careful');
  expect(source).toContain('> [!custom-box] Custom');
});

test('live BBCode preview updates while editing, isolates errors and fits narrow layouts', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).fill('Preview text');
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue('Preview text');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).press('Control+a');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue('[b]Preview text[/b]');

  await setSource(page, '3. Bad');
  await expect(page.locator('#bbcode-preview-notes')).toContainText('numbered lists starting at 1');
  await expect(page.locator('#notice')).toBeHidden();

  await page.setViewportSize({ width: 720, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Control+Shift+p');
  await expect(page.locator('#bbcode-preview-pane')).toBeHidden();
});

test('find and replace works across Visual, Hybrid and Source modes', async ({ page }) => {
  await setSource(page, 'Alpha one\n\nAlpha two\n\nalpha three');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).click();
  await page.keyboard.press('Control+f');
  const findField = page.getByLabel('Find Text', { exact: true });
  const replaceField = page.getByLabel('Replace With', { exact: true });
  await findField.fill('Alpha');
  await expect(page.locator('#find-count')).toHaveText('1 / 3');
  await findField.press('Control+Enter');
  await expect(page.locator('#find-count')).toHaveText('1 / 3');
  await findField.press('Enter');
  await expect(page.locator('#find-count')).toHaveText('2 / 3');
  await findField.press('ArrowUp');
  await expect(page.locator('#find-count')).toHaveText('1 / 3');
  await findField.press('Tab');
  await expect(replaceField).toBeFocused();
  await replaceField.press('Alt+c');
  await expect(page.locator('#find-count')).toHaveText('1 / 2');
  await replaceField.press('ArrowDown');
  await expect(page.locator('#find-count')).toHaveText('2 / 2');
  await replaceField.press('ArrowUp');
  await replaceField.fill('Beta');
  await replaceField.press('Enter');
  await expect(replaceField).toBeFocused();
  await expect(page.locator('.tiptap')).toContainText('Beta one');
  await replaceField.press('Shift+Tab');
  await expect(findField).toBeFocused();
  await findField.press('Control+Enter');
  await expect(page.locator('#find-count')).toHaveText('No Matches');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.keyboard.press('Control+h');
  await page.getByLabel('Find Text', { exact: true }).fill('Beta');
  await expect(page.locator('#find-count')).toHaveText('1 / 2');
  await replaceField.fill('Gamma');
  await replaceField.press('Control+Enter');
  await expect(replaceField).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/Gamma one[\s\S]*Gamma two[\s\S]*alpha three/);
  await page.keyboard.press('Control+h');
  await page.getByLabel('Find Text', { exact: true }).fill('Gamma');
  await page.getByLabel('Replace With', { exact: true }).fill('Delta');
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/Delta one[\s\S]*Gamma two/);
});

test('Visual task toolbar converts one numbered item and saves nested numbering in Markdown', async ({ page }) => {
  await setSource(page, '1. Alpha\n2. Beta\n3. Gamma');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').getByText('Beta', { exact: true }).click();
  await page.locator('[data-format="task"]').first().click();
  await expect(page.locator('.tiptap > ol')).toHaveCount(2);
  await page.locator('.tiptap').getByText('Beta', { exact: true }).click();
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/^1\. Alpha\r?\n +[-*] \[ \] Beta\r?\n2\. Gamma\s*$/);
});

test('footer shows word count and dropped files open or import cleanly', async ({ page }) => {
  await setSource(page, '---\ntitle: Meta\n---\n\nOne two three');
  await expect(page.locator('#document-stats')).toHaveText('3 Words · 34 Characters');

  await page.evaluate(() => {
    window.testDesktop.files['C:\\Dropped.md'] = { path: 'C:\\Dropped.md', content: '# Dropped File', revision: 'd1' };
    window.testDesktop.files['C:\\Dropped.bbcode'] = { path: 'C:\\Dropped.bbcode', content: '[b]Imported Drop[/b]', revision: 'd2' };
    window.testDesktop.emit('file-drag', true);
  });
  await expect(page.locator('#editor-host')).toHaveClass(/file-drop-active/);
  await page.evaluate(() => {
    window.testDesktop.emit('file-drag', false);
    window.testDesktop.pendingPaths.push('C:\\Dropped.md', 'C:\\Dropped.bbcode');
    window.testDesktop.emit('open-files');
  });
  await expect(page.getByRole('tab', { name: 'Dropped.md', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Dropped\.imported/ })).toBeVisible();
});

test('preview pane resizes by drag and syncs scroll bidirectionally', async ({ page }) => {
  const longSource = Array.from({ length: 30 }, (_, index) => `# Section ${index + 1}\n\nParagraph content for block ${index + 1} with extra lines to scroll cleanly.`).join('\n\n');
  await setSource(page, longSource);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();

  const pane = page.locator('#bbcode-preview-pane');
  const initialBox = await pane.boundingBox();
  const resizerBox = await page.locator('#preview-resizer').boundingBox();
  await page.mouse.move(resizerBox.x + resizerBox.width / 2, resizerBox.y + 40);
  await page.mouse.down();
  await page.mouse.move(resizerBox.x - 100, resizerBox.y + 40, { steps: 5 });
  await page.mouse.up();
  const resizedBox = await pane.boundingBox();
  expect(resizedBox.width).toBeGreaterThan(initialBox.width + 60);

  await page.locator('#visual-editor').evaluate(element => { element.scrollTop = 600; element.dispatchEvent(new Event('scroll')); });
  await expect.poll(() => page.locator('#bbcode-preview-output').evaluate(element => element.scrollTop)).toBeGreaterThan(0);

  await page.waitForTimeout(80);
  await page.locator('#bbcode-preview-output').evaluate(element => { element.scrollTop = 100; element.dispatchEvent(new Event('scroll')); });
  await expect.poll(() => page.locator('#visual-editor').evaluate(element => element.scrollTop)).toBeLessThan(500);
});

test('table grid selector, active Header Row, hover + rails and edge RMB menus work', async ({ page }) => {
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const gridDialog = page.getByRole('dialog', { name: 'Insert Table Size', exact: true });
  await expect(gridDialog).toBeVisible();
  await gridDialog.getByRole('button', { name: '4 × 3 Table', exact: true }).hover();
  await expect(gridDialog.locator('.table-grid-readout')).toHaveText('4 × 3 Table');
  await gridDialog.getByRole('button', { name: '4 × 3 Table', exact: true }).click();
  await expect(page.locator('.tiptap tr')).toHaveCount(4);
  await expect(page.locator('.tiptap tr').first().locator('th')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Header Row', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Header Row', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Header Row', exact: true })).toHaveAttribute('aria-pressed', 'false');

  const tableBox = await page.locator('.tiptap table').boundingBox();
  await page.mouse.move(tableBox.x + tableBox.width - 2, tableBox.y + 20);
  await expect(page.locator('.table-add-col')).toBeVisible();
  await page.locator('.table-add-col').click();
  await expect(page.locator('.tiptap tr').first().locator('td, th')).toHaveCount(4);

  const updatedTableBox = await page.locator('.tiptap table').boundingBox();
  await page.mouse.move(updatedTableBox.x + 20, updatedTableBox.y + updatedTableBox.height - 2);
  await expect(page.locator('.table-add-row')).toBeVisible();
  await page.locator('.table-add-row').click();
  await expect(page.locator('.tiptap tr')).toHaveCount(5);

  const cellBox = await page.locator('.tiptap td').first().boundingBox();
  await page.mouse.click(cellBox.x + cellBox.width / 2, cellBox.y + cellBox.height / 2, { button: 'right' });
  await expect(page.locator('.table-edge-menu')).toBeHidden();

  await page.mouse.move(cellBox.x + 20, cellBox.y + cellBox.height);
  await page.mouse.click(cellBox.x + 20, cellBox.y + cellBox.height, { button: 'right' });
  await expect(page.locator('.table-edge-menu')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Delete Row', exact: true }).click();
  await expect(page.locator('.tiptap tr')).toHaveCount(4);
});

test('selection bubble toolbar and Ctrl+D duplicate work in Visual mode', async ({ page }) => {
  await page.locator('#format-show-all').click();
  const visual = page.getByRole('textbox', { name: 'Visual Markdown Editor' });
  await visual.fill('Bubble test line');
  await selectText(page, '.tiptap p', true);
  const bubble = page.locator('.bubble-menu');
  await expect(bubble).toBeVisible();
  await bubble.getByRole('button', { name: 'Turn Selection Block Into', exact: true }).click();
  await bubble.locator('.bubble-turn-menu').getByRole('menuitem', { name: 'Heading 2', exact: true }).click();
  await expect(page.locator('.tiptap h2')).toHaveText('Bubble test line');
  await selectText(page, '.tiptap h2', true);
  await bubble.getByRole('button', { name: 'Selection Color Options', exact: true }).click();
  await bubble.getByRole('button', { name: 'Blue', exact: true }).click();
  await expect(page.locator('.tiptap h2 span')).toHaveCSS('color', 'rgb(61, 123, 230)');
  await bubble.getByRole('button', { name: 'Selection Color Options', exact: true }).click();
  await bubble.getByRole('menuitem', { name: 'Clear Selection Color', exact: true }).click();
  await expect(page.locator('.tiptap h2 span')).toHaveCount(0);
  await selectText(page, '.tiptap h2', true);
  await bubble.getByRole('button', { name: 'Inline Code', exact: true }).click();
  await expect(page.locator('.tiptap code')).toHaveText('Bubble test line');
  await page.keyboard.press('Control+d');
  await expect(page.locator('.tiptap h2')).toHaveCount(2);
});

test('cross-mode shortcuts, Save As Ctrl+Shift+S, Smart URL Paste and link popover work', async ({ page }) => {
  const visual = page.getByRole('textbox', { name: 'Visual Markdown Editor' });
  await visual.fill('Click Me');
  await visual.press('Control+a');
  await visual.evaluate(element => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://nexusmods.com');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.tiptap a')).toHaveAttribute('href', 'https://nexusmods.com');

  await page.locator('.tiptap a').hover();
  const popover = page.locator('.link-popover');
  await expect(popover).toBeVisible();
  await popover.getByRole('button', { name: 'Open Link', exact: true }).click();
  expect(await page.evaluate(() => window.testDesktop.openedUrls)).toEqual(['https://nexusmods.com']);
  await popover.getByRole('button', { name: 'Edit Link', exact: true }).click();
  await page.getByLabel('Value', { exact: true }).fill('https://example.org');
  await page.getByRole('button', { name: 'Save Link', exact: true }).click();
  await expect(page.locator('.tiptap a')).toHaveAttribute('href', 'https://example.org');

  await visual.press('Control+Alt+1');
  await expect(page.locator('.tiptap h1')).toHaveCount(1);
  await page.locator('.tiptap a').hover();
  await popover.getByRole('button', { name: 'Unlink', exact: true }).click();
  await expect(page.locator('.tiptap a')).toHaveCount(0);

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown Source' });
  await source.fill('First line\nSecond target');
  await source.evaluate(element => element.sourceField.setSelectionRange(18, 24));
  await source.evaluate(element => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://example.com');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(source).toHaveSource('First line\nSecond [target](https://example.com)');

  await source.evaluate(element => element.sourceField.setSelectionRange(0, 5));
  await source.press('Control+e');
  await expect(source).toHaveSource(/^`First` line/);
  await source.press('Control+Shift+x');
  await expect(source).toHaveSource(/^~~`First`~~ line/);

  await page.evaluate(() => { window.testDesktop.savePath = 'C:\\ShortcutSaved.md'; });
  await source.press('Control+Shift+s');
  await expect.poll(() => page.evaluate(() => Boolean(window.testDesktop.files['C:\\ShortcutSaved.md']))).toBe(true);
});

test('code block language/copy bar, image pill/dialog and table row/column drag handles work', async ({ page }) => {
  await setSource(page, '```ini\nbLoad=1\n```\n\n![Old Alt](https://example.com/old.png)\n\nTarget paragraph');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  const codeShell = page.locator('.code-block-shell').first();
  await expect(codeShell).toHaveAttribute('data-smart-bar', 'attached');
  const langTrigger = codeShell.getByRole('button', { name: 'Code Block Language', exact: true });
  await expect(langTrigger).toHaveAttribute('data-language', 'ini');
  await langTrigger.click();
  const langSearch = page.getByLabel('Filter Languages', { exact: true });
  await langSearch.fill('lua');
  await langSearch.press('Enter');
  await codeShell.getByRole('button', { name: 'Copy Code Block', exact: true }).click();
  await expect(codeShell.locator('.code-copy-button')).toContainText('Copied');

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/```lua/);

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p', { hasText: 'Target paragraph' }).click();
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  await page.getByLabel('Image URL', { exact: true }).fill('https://example.com/bad-preview.png');
  await page.getByLabel('Alt Text', { exact: true }).fill('Cover Photo');
  await page.getByRole('button', { name: 'Insert Image', exact: true }).click();
  const realImages = page.locator('.tiptap img:not(.ProseMirror-separator)');
  await expect(realImages).toHaveCount(2);

  await realImages.last().hover();
  const imagePill = page.locator('.image-pill');
  await expect(imagePill).toBeVisible();
  await imagePill.getByRole('button', { name: 'Edit Image', exact: true }).click();
  await page.getByLabel('Alt Text', { exact: true }).fill('Updated Cover');
  await page.getByRole('button', { name: 'Save Image', exact: true }).click();
  await expect(realImages.last()).toHaveAttribute('alt', 'Updated Cover');
  await realImages.last().hover();
  await imagePill.getByRole('button', { name: 'Delete Image', exact: true }).click();
  await expect(realImages).toHaveCount(1);

  await setSource(page, '| H1 | H2 |\n| --- | --- |\n| R1C1 | R1C2 |\n| R2C1 | R2C2 |');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const lastRowCell = await page.locator('.tiptap tr').nth(2).locator('td').first().boundingBox();
  await page.mouse.move(lastRowCell.x + 15, lastRowCell.y + 10);
  const rowHandle = page.getByRole('button', { name: 'Drag Or Open Row Actions', exact: true });
  await expect(rowHandle).toBeVisible();
  const rowHandleBox = await rowHandle.boundingBox();
  const firstHeaderBox = await page.locator('.tiptap th').first().boundingBox();
  await page.mouse.move(rowHandleBox.x + rowHandleBox.width / 2, rowHandleBox.y + rowHandleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstHeaderBox.x + 15, firstHeaderBox.y + 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.tiptap tr').first().locator('th').first()).toHaveText('R2C1');

  const secondColCell = await page.locator('.tiptap th').nth(1).boundingBox();
  const firstColCell = await page.locator('.tiptap th').nth(0).boundingBox();
  await page.mouse.move(secondColCell.x + 20, secondColCell.y + 10);
  const colHandle = page.getByRole('button', { name: 'Drag Or Open Column Actions', exact: true });
  await expect(colHandle).toBeVisible();
  const colHandleBox = await colHandle.boundingBox();
  await page.mouse.move(colHandleBox.x + colHandleBox.width / 2, colHandleBox.y + colHandleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstColCell.x + 4, colHandleBox.y + 4, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.tiptap tr').first().locator('th').first()).toHaveText('R2C2');
});

test('right-side Document Outline toggles Off/Float/Dock, jumps across modes and fits narrow layout', async ({ page }) => {
  await setSource(page, '# Overview\n\nIntro\n\n## Installation\n\nSteps\n\n## Credits\n\nAuthors');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#outline-floating-rail')).toBeHidden();
  await expect(page.locator('#outline-docked-pane')).toBeHidden();

  await openViewMenu(page);
  await page.getByRole('button', { name: 'Float', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#outline-floating-rail')).toBeVisible();
  await expect(page.locator('.outline-tick')).toHaveCount(3);
  await page.locator('#outline-floating-ticks').hover();
  await expect(page.locator('#outline-floating-popover')).toBeVisible();
  const marks = await page.locator('#outline-floating-ticks').boundingBox();
  const popup = await page.locator('#outline-floating-popover').boundingBox();
  const documentBar = await page.locator('#editor-primary .document-bar').boundingBox();
  expect(marks.y).toBeGreaterThan(documentBar.y + documentBar.height + 8);
  expect(marks.width).toBeGreaterThanOrEqual(36);
  expect(marks.height).toBeGreaterThanOrEqual(40);
  expect(marks.y).toBeCloseTo(popup.y, 0);
  expect(marks.x).toBeCloseTo(popup.x + popup.width, 0);
  await page.locator('#outline-floating-list').getByRole('button', { name: 'Installation' }).click();

  await page.locator('#outline-floating-ticks').hover();
  await page.getByRole('button', { name: 'Pin To Dock', exact: true }).click();
  await expect(page.locator('#outline-docked-pane')).toBeVisible();
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(page.locator('#bbcode-preview-pane')).toBeVisible();

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#outline-docked-list .outline-item')).toHaveCount(3);
  await page.locator('#outline-docked-list').getByRole('button', { name: 'Credits' }).click();
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown', exact: true })).toContainText('## Credits');

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#outline-docked-list .outline-item')).toHaveCount(3);

  await page.setViewportSize({ width: 720, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('global Document Outline mode persists Float, Dock, and Off across launches and tabs', async ({ page }) => {
  await setSource(page, '# Intro\n\nBody\n\n## Details\n\nMore');
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Float', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.outlineMode)).toBe('floating');

  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await openViewMenu(page);
  await expect(page.getByRole('button', { name: 'Float', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#outline-floating-rail')).toBeVisible();
  await expect(page.locator('.outline-tick')).toHaveCount(2);

  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.outlineMode)).toBe('docked');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.locator('#outline-docked-pane')).toBeVisible();

  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await openViewMenu(page);
  await expect(page.getByRole('button', { name: 'Dock', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#outline-docked-pane')).toBeVisible();

  await page.getByRole('button', { name: 'Hide Document Outline', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.outlineMode)).toBe('off');
  await expect(page.locator('#outline-docked-pane')).toBeHidden();
});

test('Lint tab stays unloaded until enabled, lists markdownlint problems, jumps across modes and persists', async ({ page }) => {
  const workerRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('lint-worker')));
  await setSource(page, '# Title\n\n#Bad heading\n\nText with <span style="color: #ff0000">red</span>.\n\n* one\n- two\n');
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#lint-status')).toBeHidden();
  await page.getByRole('tab', { name: 'Lint' }).click();
  await expect(page.locator('#lint-list')).toContainText('Markdown linting is off');
  expect(await workerRequested()).toBe(false);

  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lint?.enabled)).toBe(true);
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018', 'MD032', 'MD004']);
  await expect(page.locator('#lint-tab-count')).toHaveText('4');
  await expect(page.locator('#lint-status')).toHaveText('4 Lint Problems');
  await expect(page.locator('#lint-summary')).toHaveText('4 Warnings');
  await page.locator('#lint-list .lint-row', { hasText: 'MD032' }).click();
  await expect(page.locator('#lint-list .lint-child')).toHaveCount(2);
  expect(await workerRequested()).toBe(true);

  await page.locator('#lint-list .lint-row', { hasText: 'MD018' }).click();
  expect(await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(textarea => textarea.sourceField.value.slice(0, textarea.sourceField.selectionStart).split('\n').length)).toBe(3);

  await page.getByRole('textbox', { name: 'Markdown Source' }).fill('# Title\n\n## Fixed heading\n');
  await expect(page.locator('#lint-list')).toContainText('No problems in this document.');
  await expect(page.locator('#lint-status')).toHaveText('No Lint Problems');

  await page.getByRole('textbox', { name: 'Markdown Source' }).fill('# Title\n\nIntro\n\n#Broken\n');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#lint-list .lint-row', { hasText: 'MD018' }).click();
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown', exact: true })).toContainText('#Broken');

  await page.getByRole('tab', { name: 'Outline' }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.rightPanelTab)).toBe('outline');
  await page.locator('#lint-status').click();
  await expect(page.getByRole('tab', { name: /Lint/ })).toHaveAttribute('aria-selected', 'true');

  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('tab', { name: /Lint/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018']);

  await page.getByRole('button', { name: 'Turn Off Linting', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lint?.enabled)).toBe(false);
  await expect(page.locator('#lint-status')).toBeHidden();
  await expect(page.locator('#lint-list')).toContainText('Markdown linting is off');
});

test('Editor fonts follow prose, accept a Source override and respect explicit Nexus', async ({ page }) => {
  await setSource(page, 'Plain text');
  const choose = async (label, family) => {
    await page.keyboard.press('Control+,');
    await chooseOption(page, label, family);
    await page.keyboard.press('Escape');
  };
  await choose('Prose Font', 'Georgia');
  const source = page.locator('#markdown-source');
  await expect(source).toHaveCSS('font-family', /Georgia/);
  await page.locator('#visual').click();
  await expect(page.locator('.visual-editor .tiptap').first()).toHaveCSS('font-family', /Georgia/);
  await choose('Source Font', 'Courier New');
  await page.locator('#source').click();
  await expect(source).toHaveCSS('font-family', /Courier New/);
  await expect(source).toHaveSource('Plain text');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session.preferences.sourceFont)).toBe('Courier New');
  await setSource(page, '---\nbbcodeFormat: nexus\n---\nPlain text');
  await page.locator('#visual').click();
  await expect(page.locator('.visual-editor .tiptap').first()).not.toHaveCSS('font-family', /Georgia/);
  await page.locator('#source').click();
  await expect(source).not.toHaveCSS('font-family', /Courier New/);
});

test('Settings dialog opens from the gear and Ctrl+, without loading at startup, and General stays in sync with the header', async ({ page }) => {
  const settingsRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => /settings-dialog|markdownlint-config-schema|lint-project-config|color-window|whats-new-window/.test(entry.name)));
  expect(await settingsRequested()).toBe(false);
  const dialog = page.locator('#settings-dialog');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('radiogroup', { name: 'BBCode Dialect' }).getByRole('radio', { name: 'Steam' }).click();
  await dialog.getByRole('radiogroup', { name: 'Editor Width' }).getByRole('radio', { name: 'Full' }).click();
  await dialog.getByRole('radiogroup', { name: 'Document Outline' }).getByRole('radio', { name: 'Dock' }).click();
  await expect(page.locator('#target-steam')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#viewport-full')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#outline-docked')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('radiogroup', { name: 'Editor Width' }).getByRole('radio', { name: 'Full' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => page.evaluate(() => [window.testDesktop.session?.bbcodeTarget, window.testDesktop.session?.viewportWidth, window.testDesktop.session?.outlineMode].join())).toBe('steam,full,docked');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.locator('#target-nexus').click();
  await openViewMenu(page);
  await page.locator('#viewport-page').click();
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).click();
  await page.keyboard.press('Control+,');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radiogroup', { name: 'BBCode Dialect' }).getByRole('radio', { name: 'Nexus' })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('radiogroup', { name: 'Editor Width' }).getByRole('radio', { name: 'Page' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('Fuzen-Kit owns one reversible theme reveal and skips it with reduced motion', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document);
    window.testDesktop.reveals = 0;
    document.startViewTransition = callback => {
      window.testDesktop.reveals++;
      return start(callback);
    };
  });
  const button = page.locator('.fui-theme-button');
  const rim = page.locator('.fui-theme-transition-rim');
  await button.click();
  await expect(rim).toHaveCount(1);
  await page.emulateMedia({ colorScheme: 'dark' });
  await button.dispatchEvent('click');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(rim).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.testDesktop.theme)).toBe('light');
  expect(await page.evaluate(() => window.testDesktop.reveals)).toBe(1);

  await page.keyboard.press('Control+,');
  const theme = page.getByRole('radiogroup', { name: 'Theme', exact: true });
  await theme.getByRole('radio', { name: 'Dark' }).click();
  await expect(rim).toHaveCount(1);
  await expect(button).toHaveAttribute('data-theme-choice', 'dark');
  await expect(rim).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await theme.getByRole('radio', { name: 'Auto' }).click();
  await expect(button).toHaveAttribute('data-theme-choice', 'auto');
  expect(await page.evaluate(() => window.testDesktop.reveals)).toBe(2);
});

test('Settings Theme choice reads and saves the native preference', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('seedTheme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  const dialog = page.locator('#settings-dialog');
  const theme = dialog.getByRole('radiogroup', { name: 'Theme' });
  await page.keyboard.press('Control+,');
  await expect(theme.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  await theme.getByRole('radio', { name: 'Light' }).click();
  await expect(theme.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.testDesktop.theme)).toBe('light');
  await theme.getByRole('radio', { name: 'Auto' }).click();
  await expect(theme.getByRole('radio', { name: 'Auto' })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.testDesktop.theme)).toBe('auto');
  expect(await page.evaluate(() => window.testDesktop.session?.theme)).toBeUndefined();
});

test('title bar maximizes, minimizes and closes through the close guard, and its theme button cycles', async ({ page }) => {
  const windowCalls = () => page.evaluate(() => window.testDesktop.windowCalls || []);
  const titleBar = page.locator('#title-bar');
  await expect(titleBar.locator('.fui-window-controls')).toBeVisible();

  // Caption buttons fill the slim title bar's height; the theme button sits beside them in #title-bar.
  const box = selector => page.locator(selector).evaluate(element => element.getBoundingClientRect().toJSON());
  const [barBox, closeBox, themeBox] = await Promise.all(['#title-bar', '.fui-caption-close', '.fui-theme-button'].map(box));
  expect(barBox.height).toBeLessThanOrEqual(42);
  expect(Math.abs(closeBox.top - barBox.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(closeBox.bottom - (barBox.bottom - 1))).toBeLessThanOrEqual(1);
  expect(Math.abs(closeBox.right - barBox.right)).toBeLessThanOrEqual(1);
  expect(Math.abs((themeBox.top + themeBox.bottom) / 2 - (closeBox.top + closeBox.bottom) / 2)).toBeLessThanOrEqual(1);
  expect(themeBox.right).toBeLessThanOrEqual(closeBox.left);
  await expect(page.locator('#activity-rail #settings-open')).toBeVisible();
  await expect(page.locator('#activity-rail #copy')).toBeVisible();

  // Tauri's own script drags the window and toggles maximize from this attribute, sparing buttons and fields.
  await expect(titleBar).toHaveAttribute('data-tauri-drag-region', 'deep');
  // The plugin lays its Snap Layouts window over Maximize, wherever the page says the button is.
  const maximizeButton = titleBar.locator('.fui-caption-button').nth(1);
  const maximizeBox = await maximizeButton.evaluate(element => element.getBoundingClientRect().toJSON());
  await expect.poll(() => page.evaluate(() => window.testDesktop.maximizePlace)).toEqual({ right: 46, top: maximizeBox.top, width: 46, height: maximizeBox.height });
  await maximizeButton.click();
  expect(await windowCalls()).toContain('toggle_maximize');
  await page.evaluate(() => window.testDesktop.emit('tauri://resize', { width: 1120, height: 800 }));
  await expect(maximizeButton).toHaveAttribute('aria-label', 'Restore Down');
  await maximizeButton.click();
  await page.evaluate(() => window.testDesktop.emit('tauri://resize', { width: 1120, height: 800 }));
  await expect(maximizeButton).toHaveAttribute('aria-label', 'Maximize');
  await page.getByRole('button', { name: 'Minimize', exact: true }).click();
  expect(await windowCalls()).toContain('minimize');

  // Theme button: left click alternates from the on-screen scheme, right click goes back to following Windows.
  const themeButton = page.locator('.fui-theme-button');
  await expect(themeButton).toHaveAttribute('data-theme-choice', 'auto');
  await page.emulateMedia({ colorScheme: 'light' });
  await themeButton.click();
  // The button shows a theme as soon as it is picked; the app saves it just after.
  await expect(themeButton).toHaveAttribute('data-theme-choice', 'dark');
  await expect(themeButton).toHaveAttribute('aria-label', 'Switch to Light Theme\nRight-Click to Follow Windows');
  await expect.poll(() => page.evaluate(() => window.testDesktop.theme)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'dark' });
  await themeButton.click();
  await expect(themeButton).toHaveAttribute('data-theme-choice', 'light');
  await expect.poll(() => page.evaluate(() => window.testDesktop.theme)).toBe('light');
  await themeButton.click({ button: 'right' });
  await expect(themeButton).toHaveAttribute('data-theme-choice', 'auto');
  await expect.poll(() => page.evaluate(() => window.testDesktop.theme)).toBe('auto');
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settings-dialog').getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Auto' })).toHaveAttribute('aria-checked', 'true');
  await page.locator('#settings-dialog').getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Dark' }).click();
  await expect(themeButton).toHaveAttribute('data-theme-choice', 'dark');
  await page.locator('#settings-dialog').getByRole('button', { name: 'Close', exact: true }).click();

  // Close goes through the app's close path: the unsaved draft is kept for recovery, then the window closes.
  await setSource(page, 'Unsaved work');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.documents?.some(documentRecord => documentRecord.content === 'Unsaved work'))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.testDesktop.closed)).toBe(true);
});

test('title bar stays one slim row at every width and hides brand name when crowded', async ({ page }) => {
  const titleBar = page.locator('#title-bar');
  const updateButton = page.locator('#update-app');
  const expectSlimRow = async () => {
    const { height, rightmost, room } = await titleBar.evaluate(async bar => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const content = bar.querySelector('.header-content');
      const boxes = [...content.children].filter(el => el.id !== 'tabs').map(el => el.getBoundingClientRect()).filter(box => box.width);
      return {
        height: bar.getBoundingClientRect().height,
        rightmost: Math.max(...boxes.map(box => box.right)),
        room: content.getBoundingClientRect().right + 1,
      };
    });
    expect(height).toBeLessThanOrEqual(42);
    expect(rightmost).toBeLessThanOrEqual(room);
  };

  await page.setViewportSize({ width: 1280, height: 600 });
  await expect(page.locator('#tabs')).toBeVisible();
  await expect(page.locator('.brand strong')).toBeVisible();
  await expect(page.locator('#activity-rail')).toBeVisible();
  for (let width = 1280; width >= 720; width -= 80) {
    await page.setViewportSize({ width, height: 600 });
    await expectSlimRow();
  }

  // Crowding the tab bar hides the brand name while keeping the # mark and drag spacer visible.
  for (let i = 0; i < 6; i++) await page.keyboard.press('Control+n');
  await expect(page.locator('.brand strong')).toBeHidden();
  await expect(page.locator('.brand-mark')).toBeVisible();
  const spacerWidth = await page.locator('.title-bar-drag-spacer').evaluate(el => el.getBoundingClientRect().width);
  expect(spacerWidth).toBeGreaterThanOrEqual(36);

  // Drafts opens cleanly beside the left Activity Rail; Update shrinks to an icon when crowded.
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).fill('Kept draft');
  await page.getByRole('tab', { selected: true }).click({ button: 'middle' });
  await page.evaluate(() => {
    window.testDesktop.updateCheckResult = { available: true, currentVersion: '0.2.12', latestVersion: '0.3.0', notes: '', isPortable: true };
  });
  await page.locator('#app-version').click();
  await expect(updateButton).toBeVisible();
  await expectSlimRow();
  await expect(page.locator('#update-label')).toBeHidden();
  await updateButton.hover();
  await expect(page.locator('#button-tooltip')).toHaveText('Update v0.3.0\nDownload And Install Portable Update');

  const draftsButton = page.locator('#activity-rail #drafts');
  await expect(draftsButton).toBeVisible();
  await draftsButton.click();
  const draftsPanel = page.getByRole('dialog', { name: 'Drafts' });
  await expect(draftsPanel).toBeVisible();
  const [panelBox, draftsBox] = [await draftsPanel.boundingBox(), await draftsButton.boundingBox()];
  expect(panelBox.x).toBeGreaterThanOrEqual(draftsBox.x + draftsBox.width);
  await page.keyboard.press('Escape');
  await expect(draftsButton).toBeFocused();
});

test('Linting settings toggle rules, set Error severity, clamp timing, open docs and persist across reload', async ({ page }) => {
  await setSource(page, '# Title\n\n#Bad heading\n\nText with <span style="color: #ff0000">red</span>.\n\n* one\n- two\n');
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Lint' }).click();
  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018', 'MD032', 'MD004']);

  const dialog = page.locator('#settings-dialog');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await expect(dialog.getByRole('switch', { name: 'Enable Markdown Linting' })).toBeChecked();
  await dialog.getByRole('searchbox', { name: 'Search Rules' }).fill('no-missing-space-atx');
  await expect(dialog.locator('.rule-card')).toHaveCount(1);
  await dialog.getByRole('checkbox', { name: 'Enable MD018' }).uncheck();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD032', 'MD004']);

  await dialog.getByRole('searchbox', { name: 'Search Rules' }).fill('MD004');
  await chooseOption(page, 'MD004 Severity', 'Error');
  await expect(page.locator('#lint-tab-count')).toHaveClass(/has-errors/);
  await expect(page.locator('#lint-summary')).toHaveText('1 Error · 2 Warnings');
  await dialog.getByRole('button', { name: 'Open MD004 Documentation' }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.openedUrls.at(-1))).toMatch(/md004\.md$/);

  await dialog.getByRole('searchbox', { name: 'Search Rules' }).fill('');
  await chooseOption(page, 'Category', 'Headings');
  await expect(dialog.locator('.rule-card[data-rule="MD004"]')).toHaveCount(0);
  await expect(dialog.locator('.rule-card[data-rule="MD001"]')).toHaveCount(1);
  await chooseOption(page, 'Category', 'All Categories');
  await dialog.getByRole('checkbox', { name: 'Only Modified' }).check();
  await expect(dialog.locator('.rule-card')).toHaveCount(2);
  await expect(dialog.locator('.settings-rule-count')).toHaveText('2 Rules');

  await dialog.getByRole('spinbutton', { name: 'Lint Delay' }).fill('5000');
  await dialog.getByRole('spinbutton', { name: 'Lint Delay' }).press('Enter');
  await expect(dialog.getByRole('spinbutton', { name: 'Lint Delay' })).toHaveValue('2000');
  await expect.poll(() => page.evaluate(() => JSON.stringify(window.testDesktop.session?.lint))).toBe(JSON.stringify({ enabled: true, markers: true, autoFixMD009: true, bbcodeScope: 'mdbbcode', preset: 'app', useProjectConfig: true, rules: { MD018: false, MD004: 'error' }, debounceMs: 2000, largeFileKB: 300 }));
  await page.screenshot({ path: 'test-results/settings-linting-page.png' });
  await page.keyboard.press('Escape');

  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD032', 'MD004']);
  await expect(page.locator('#lint-tab-count')).toHaveClass(/has-errors/);

  await page.keyboard.press('Control+,');
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await dialog.getByRole('searchbox', { name: 'Search Rules' }).fill('MD018');
  await expect(dialog.getByRole('checkbox', { name: 'Enable MD018' })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Reset MD018' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Enable MD018' })).toBeChecked();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018', 'MD032', 'MD004']);
  await chooseOption(page, 'Preset', 'markdownlint Default');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lint?.preset)).toBe('markdownlint');
});

test('nearest project .markdownlint.jsonc with extends uses project as base and accepts portable overrides', async ({ page }) => {
  await page.evaluate(() => {
    const files = window.testDesktop.files;
    const add = (path, content) => { files[path] = { path, content, revision: '1' }; };
    add('C:\\Repo\\.markdownlint.jsonc', '{\n  // Project rules\n  "extends": "./base.json",\n  "MD018": false,\n}\n');
    add('C:\\Repo\\base.json', '{ "default": true, "MD004": "error" }');
    add('C:\\Repo\\docs\\Page.md', '# Title\n\n#Bad heading\n\n<span>x</span>\n\n* one\n- two\n');
    window.testDesktop.openPaths = ['C:\\Repo\\docs\\Page.md'];
  });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Repo\\docs\\Page.md');
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Lint' }).click();
  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
  // Project config: MD018 off, MD033 (inline HTML) on because markdownlint defaults apply, MD004 is an error.
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD033', 'MD032', 'MD004']);
  await expect(page.locator('#lint-tab-count')).toHaveClass(/has-errors/);

  const dialog = page.locator('#settings-dialog');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await expect(dialog.locator('.settings-notice')).toContainText('C:\\Repo\\.markdownlint.jsonc');
  await expect(dialog.getByRole('combobox', { name: 'Preset' })).toBeDisabled();
  await expect(dialog.getByRole('searchbox', { name: 'Search Rules' })).toBeEnabled();
  await expect(dialog.getByRole('checkbox', { name: 'Enable MD033' })).toBeChecked();

  // Disable MD033 as a portable override on top of the read-only project config.
  await dialog.getByRole('checkbox', { name: 'Enable MD033' }).uncheck();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lint?.rules?.MD033)).toBe(false);
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD032', 'MD004']);
  // Project file on disk remains untouched.
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Repo\\.markdownlint.jsonc'].content)).toContain('"MD018": false');

  // Search works and Reset restores the project config state.
  await dialog.getByRole('searchbox', { name: 'Search Rules' }).fill('MD033');
  await dialog.getByRole('button', { name: 'Reset MD033' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Enable MD033' })).toBeChecked();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD033', 'MD032', 'MD004']);

  // Turning Use Project Config off falls back to the app preset and unlocks Preset selector.
  await dialog.getByRole('searchbox', { name: 'Search Rules' }).fill('');
  await dialog.getByRole('switch', { name: /Use Project Config/ }).uncheck();
  await expect(dialog.getByRole('combobox', { name: 'Preset' })).toBeEnabled();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018', 'MD032', 'MD004']);
});

async function enableLinting(page, source) {
  await setSource(page, source);
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Lint' }).click();
  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
}

test('inline markers mark Hybrid blocks, underline the active block with a Fix tooltip, mark Visual blocks, tick the rail and can be turned off', async ({ page }) => {
  const markersRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('lint-markers')));
  expect(await markersRequested()).toBe(false);
  await enableLinting(page, '# Title\n\n##Bad heading\n\nText with <span style="color: #ff0000">red</span>.\n\n* one\n- two\n');
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018', 'MD032', 'MD004']);

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const badBlock = page.locator('#hybrid-editor .hybrid-block', { hasText: '##Bad heading' });
  await expect(badBlock).toHaveClass(/lint-warning/);
  await expect(page.locator('#hybrid-editor .hybrid-block', { hasText: 'Text with' })).not.toHaveClass(/lint-/);
  const heightBefore = await page.locator('#hybrid-editor').evaluate(host => host.scrollHeight);
  expect(await badBlock.evaluate(shell => getComputedStyle(shell, '::before').position)).toBe('absolute');

  await badBlock.locator('.hybrid-preview').click();
  const underline = page.locator('#hybrid-editor .cm-lint-range');
  await expect(underline).toHaveCount(1);
  await underline.hover();
  const tooltip = page.locator('.lint-tooltip');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('MD018');
  await expect(tooltip).toContainText('No space after hash on atx style heading');
  await page.screenshot({ path: 'test-results/lint-hybrid-markers.png' });
  await tooltip.getByRole('button', { name: 'Fix MD018' }).click();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD032', 'MD004']);
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown', exact: true })).toContainText('## Bad heading');
  expect(Math.abs(await page.locator('#hybrid-editor').evaluate(host => host.scrollHeight) - heightBefore)).toBeLessThan(40);
  expect(await markersRequested()).toBe(true);

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap li.lint-block')).not.toHaveCount(0);
  await expect(page.locator('.tiptap > ul.lint-block')).toHaveCount(0);
  await expect(page.locator('.tiptap > h1.lint-block')).toHaveCount(0);

  await openViewMenu(page);
  await page.getByRole('button', { name: 'Float', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.outline-problem-tick')).toHaveCount(2);
  await expect(page.locator('#outline-floating-ticks .outline-tick')).toHaveCount(2);
  await page.locator('#outline-floating-ticks').hover();
  await expect(page.locator('#outline-floating-popover')).toBeVisible();

  await page.keyboard.press('Control+,');
  const dialog = page.locator('#settings-dialog');
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await dialog.getByRole('switch', { name: /Show Inline Markers/ }).uncheck();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lint?.markers)).toBe(false);
  await expect(page.locator('.tiptap .lint-block')).toHaveCount(0);
  await expect(page.locator('.outline-problem-tick')).toHaveCount(0);
  await dialog.getByRole('switch', { name: /Show Inline Markers/ }).check();
  await expect(page.locator('.tiptap li.lint-block')).not.toHaveCount(0);
});

test('MD009 waits for each Source list item, ignores Find, and respects Markdown hard breaks', async ({ page }) => {
  await enableLinting(page, '- Parent   \n  - Child  \n- Sibling\n');
  const field = page.getByRole('textbox', { name: 'Markdown Source' });
  await expect(page.locator('#lint-list')).toContainText('MD009');
  await field.press('Control+Home');
  await expect(page.locator('#lint-list .lint-code', { hasText: 'MD009' })).toHaveCount(0);
  await field.press('Control+f');
  await expect(field).toHaveSource('- Parent   \n  - Child  \n- Sibling\n');
  await page.keyboard.press('Escape');
  await field.press('ArrowDown');
  await expect(field).toHaveSource('- Parent\n  - Child  \n- Sibling\n');
  await field.press('ArrowDown');
  await expect(field).toHaveSource('- Parent\n  - Child  \n- Sibling\n');
});

test('MD009 setting keeps warnings deferred and leaves spaces intact when disabled', async ({ page }) => {
  const value = 'First   \n\nSecond\n';
  await enableLinting(page, value);
  await page.keyboard.press('Control+,');
  const dialog = page.locator('#settings-dialog');
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  const setting = dialog.getByRole('switch', { name: /Fix Trailing Spaces/ });
  await expect(setting).toBeChecked();
  await setting.uncheck();
  await page.keyboard.press('Escape');
  const field = page.getByRole('textbox', { name: 'Markdown Source' });
  await field.press('Control+Home');
  await expect(page.locator('#lint-list .lint-code', { hasText: 'MD009' })).toHaveCount(0);
  await field.press('Control+End');
  await expect(page.locator('#lint-list')).toContainText('MD009');
  await expect(field).toHaveSource(value);
});

for (const mode of ['Visual', 'Hybrid']) {
  test(`MD009 cleans the active ${mode} item when switching modes`, async ({ page }) => {
    await enableLinting(page, '- Parent\n  - Child   \n- Sibling   \n');
    await page.getByRole('button', { name: mode, exact: true }).click();
    if (mode === 'Visual') await page.locator('.tiptap').getByText('Child', { exact: true }).click();
    else {
      const field = page.getByRole('textbox', { name: 'Active Block Markdown' });
      await field.press('Control+Home');
      await field.press('ArrowDown');
    }
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('- Parent\n  - Child\n- Sibling   \n');
  });
}

test('MD009 cleans the departing document before tab switches and file close', async ({ page }) => {
  const field = page.getByRole('textbox', { name: 'Markdown Source' });
  await enableLinting(page, 'First   \n\nSecond\n');
  await field.press('Control+Home');
  await expect(page.locator('#lint-list')).toContainText('No problems in this document.');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.getByRole('tab', { name: /Untitled 2/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: /Untitled 1/ }).click();
  await expect(field).toHaveSource('First\n\nSecond\n');
  await saveDraft(page);
  await field.press('Control+End');
  await field.press('ArrowLeft');
  await page.keyboard.insertText('   ');
  await expect(field).toHaveSource('First\n\nSecond   \n');
  await field.press('Control+w');
  await expect(page.getByRole('tab', { name: /Page\.md/ })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Page.md']?.content)).toBe('First\n\nSecond\n');
});

test('Source Fix is undoable with Ctrl+Z and Fix All applies every fixable fix as one undo step', async ({ page }) => {
  const original = '# Title\n\n##Bad heading\n\n\n\nText   \n';
  await enableLinting(page, original);
  const codes = page.locator('#lint-list .lint-code');
  await expect(codes).toHaveText(['MD018', 'MD012', 'MD009']);
  const source = page.getByRole('textbox', { name: 'Markdown Source' });
  await page.getByRole('button', { name: 'Fix MD018 On Line 3' }).click();
  await expect(source).toHaveSource('# Title\n\n## Bad heading\n\n\n\nText   \n');
  await expect(codes).toHaveText(['MD012', 'MD009']);
  await source.press('Control+z');
  await expect(source).toHaveSource(original);
  await expect(codes).toHaveText(['MD018', 'MD012', 'MD009']);

  await page.getByRole('button', { name: 'Fix All', exact: true }).click();
  await expect(source).toHaveSource('# Title\n\n## Bad heading\n\nText\n');
  await expect(page.locator('#lint-list')).toContainText('No problems in this document.');
  await expect(page.getByRole('button', { name: 'Fix All', exact: true })).toBeHidden();
  await source.press('Control+z');
  await expect(source).toHaveSource(original);
});

test('Visual Fix fallback asks before resetting undo and offers Switch to Source', async ({ page }) => {
  await enableLinting(page, '# Title\n\n##Bad heading\n\n##Other\n');
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018']);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  // Normally the fix is patched in place; the hook forces the confirm-and-reload fallback.
  await page.evaluate(() => { window.__mbbTestHooks = { forceVisualFixFallback: true }; });
  await page.locator('#lint-list .lint-row', { hasText: 'MD018' }).click();
  const choice = page.locator('#choice-dialog');

  await page.getByRole('button', { name: 'Fix MD018 On Line 3' }).click();
  await expect(choice).toBeVisible();
  await expect(choice).toContainText('Fixing in Visual mode resets undo history.');
  await choice.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('#lint-list .lint-group')).toHaveCount(1);
  await expect(page.locator('.tiptap h2')).toHaveCount(0);

  await page.getByRole('button', { name: 'Fix MD018 On Line 3' }).click();
  await choice.getByRole('button', { name: 'Fix Anyway', exact: true }).click();
  await expect(page.locator('.tiptap h2')).toHaveCount(1);
  await expect(page.locator('#lint-list .lint-row', { hasText: 'MD018' })).toContainText('Ln 5');

  await page.getByRole('button', { name: 'Fix MD018 On Line 5' }).click();
  await choice.getByRole('button', { name: 'Switch to Source', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Source', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('# Title\n\n## Bad heading\n\n## Other\n');
  await expect(page.locator('#lint-list')).toContainText('No problems in this document.');
});

test('BBCode export warnings appear as their own Lint group, follow the dialect, jump to lines and can be turned off', async ({ page }) => {
  await enableLinting(page, '# Title\n\n## Part\n\n### Section\n\n#### Deep\n\n- [ ] task\n');
  const list = page.locator('#lint-list');
  const dialog = page.locator('#settings-dialog');
  // The default scope is .mdbbcode only; this draft needs "All Markdown Files".
  await expect(list).toContainText('No problems in this document.');
  await expect(list.locator('.lint-section-heading')).toHaveCount(0);
  await page.keyboard.press('Control+,');
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await chooseOption(page, 'BBCode Export Warnings', 'All Markdown Files');
  await page.keyboard.press('Escape');
  await expect(list.locator('.lint-section-heading')).toHaveText('BBCode (Nexus)');
  await expect(list.locator('.lint-code')).toHaveText(['BB-NEXUS-TASK']);

  await page.locator('#target-steam').click();
  await expect(list.locator('.lint-section-heading')).toHaveText('BBCode (Steam)');
  await expect(list.locator('.lint-code')).toHaveText(['BB-STEAM-H4', 'BB-STEAM-TASK']);
  await expect(page.locator('#lint-tab-count')).toHaveText('2');
  await list.locator('.lint-row', { hasText: 'BB-STEAM-TASK' }).click();
  expect(await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(textarea => textarea.sourceField.value.slice(0, textarea.sourceField.selectionStart).split('\n').length)).toBe(9);

  await page.keyboard.press('Control+,');
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await chooseOption(page, 'BBCode Export Warnings', 'Off');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lint?.bbcodeScope)).toBe('off');
  await expect(list.locator('.lint-section-heading')).toHaveCount(0);
  await expect(list).toContainText('No problems in this document.');
  await page.keyboard.press('Escape');
  await page.locator('#target-nexus').click();
});

test('BBCode warnings default to .mdbbcode files and the per-file switch writes bbcodeLint front matter', async ({ page }) => {
  const workerRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('bbcode-worker')));
  const source = '# Title\n\n- [ ] task\n';
  await enableLinting(page, source);
  const list = page.locator('#lint-list');
  const toggle = page.getByRole('checkbox', { name: 'BBCode Warnings For This File' });
  await expect(list).toContainText('No problems in this document.');
  await expect(list.locator('.lint-section-heading')).toHaveCount(0);
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('#lint-bbcode-file')).toHaveAttribute('title', 'Off by the global setting (Only .mdbbcode Files).');
  expect(await workerRequested()).toBe(false);

  const textarea = page.getByRole('textbox', { name: 'Markdown Source' });
  await toggle.check();
  await expect(textarea).toHaveSource(`---\nbbcodeLint: true\n---\n${source}`);
  await expect(list.locator('.lint-section-heading')).toHaveText('BBCode (Nexus)');
  await expect(list.locator('.lint-code')).toHaveText(['BB-NEXUS-TASK']);
  await expect(page.locator('#lint-bbcode-file')).toHaveAttribute('title', 'On because this file sets bbcodeLint: true.');
  await textarea.press('Control+z');
  await expect(textarea).toHaveSource(source);
  await toggle.check();
  await toggle.uncheck();
  await expect(textarea).toHaveSource(source);
  await expect(list.locator('.lint-section-heading')).toHaveCount(0);

  // In Visual the front matter changes in place, without reloading the editor body.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await toggle.check();
  await expect(list.locator('.lint-section-heading')).toHaveText('BBCode (Nexus)');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(textarea).toHaveSource(`---\nbbcodeLint: true\n---\n${source}`);

  // A .mdbbcode file shows the group under the default scope.
  await page.evaluate(() => {
    window.testDesktop.files['C:\\Guide.mdbbcode'] = { path: 'C:\\Guide.mdbbcode', content: '# Guide\n\n- [ ] task\n', revision: '1' };
    window.testDesktop.openPaths = ['C:\\Guide.mdbbcode'];
  });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Guide.mdbbcode');
  await expect(list.locator('.lint-section-heading')).toHaveText('BBCode (Nexus)');
  await expect(toggle).toBeChecked();
  await expect(page.locator('#lint-bbcode-file')).toHaveAttribute('title', 'On by the global setting (Only .mdbbcode Files).');
});

test('Folder scope audits Markdown files under the Folder Browser root on demand, opens results and can be cancelled', async ({ page }) => {
  await page.evaluate(() => {
    const desktop = window.testDesktop;
    const add = (path, content) => { desktop.files[path] = { path, content, revision: '1' }; };
    add('C:\\Audit\\a.md', '# A\n\n#Bad heading\n');
    add('C:\\Audit\\clean.md', '# Clean\n');
    add('C:\\Audit\\plain.txt', 'just some words');
    add('C:\\Audit\\sub\\b.md', '# B\n\n* x\n- y\n');
    add('C:\\Audit\\bb.md', '---\nbbcodeLint: true\n---\n# BB\n\n- [ ] task\n');
    add('C:\\Audit\\plain-task.md', '# Plain\n\n- [ ] task\n');
    // The shared bridge lists files only; add subfolders and optionally slow reads for this test.
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === 'read_file' && desktop.slowReads) await new Promise(resolve => setTimeout(resolve, 400));
      const result = await original(command, args);
      if (command === 'list_directory') {
        const root = String(args.path).replace(/[\\/]+$/, '');
        const prefix = `${root.toLowerCase()}\\`;
        const folders = new Set();
        for (const path of Object.keys(desktop.files)) {
          if (!path.toLowerCase().startsWith(prefix)) continue;
          const rest = path.slice(prefix.length).split('\\');
          if (rest.length > 1) folders.add(rest[0]);
        }
        result.entries = [...[...folders].map(name => ({ name, path: `${root}\\${name}`, isDir: true, kind: null, hasReadable: true })), ...result.entries];
      }
      return result;
    };
    desktop.openPaths = ['C:\\Audit'];
  });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.folderBrowser?.rootPath)).toBe('C:\\Audit');
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Lint' }).click();
  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
  const auditRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('lint-folder-audit')));
  expect(await auditRequested()).toBe(false);

  await page.getByRole('button', { name: 'Folder', exact: true }).click();
  const folder = page.locator('#lint-folder');
  // bb.md opts into BBCode warnings with bbcodeLint: true; plain-task.md stays out under the .mdbbcode-only default.
  await expect(folder.locator('.lint-audit-summary')).toHaveText('5 Problems in 3 of 5 Files');
  await expect(folder.locator('.lint-audit-file-row .lint-text')).toHaveText(['a.md', 'bb.md', 'sub\\b.md']);
  await folder.locator('.lint-audit-file-row', { hasText: 'bb.md' }).click();
  await expect(folder.locator('.lint-child .lint-code')).toHaveText(['BB-NEXUS-TASK']);
  await folder.locator('.lint-audit-file-row', { hasText: 'bb.md' }).click();
  await expect(page.locator('#lint-summary')).toHaveText('Folder Audit');
  await folder.locator('.lint-audit-file-row', { hasText: 'a.md' }).click();
  await page.screenshot({ path: 'test-results/lint-folder-audit.png' });
  await folder.locator('.lint-child', { hasText: 'MD018' }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Audit\\a.md');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await folder.locator('.lint-child', { hasText: 'MD018' }).click();
  expect(await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(textarea => textarea.sourceField.value.slice(0, textarea.sourceField.selectionStart).split('\n').length)).toBe(3);

  await page.evaluate(() => { window.testDesktop.slowReads = true; });
  await page.getByRole('button', { name: 'Audit Folder Again', exact: true }).click();
  await expect(folder.locator('.lint-audit-status')).toContainText('Files…');
  await folder.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(folder).toContainText('Cancelled after');
  await page.getByRole('button', { name: 'This Document', exact: true }).click();
  await expect(page.locator('#lint-list')).toBeVisible();
  await expect(folder).toBeHidden();
});

test('Visual opens bold, italic and linked inline code and switching modes keeps the source byte-identical', async ({ page }) => {
  const source = '# Title\n\n- [ ] **Quick Palette (`Ctrl+Shift+P` Or Other)**: Add it.\n\n*`x`* and [`y`](https://example.com) and ||`z`||\n';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Visual', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#notice')).toBeHidden();
  await expect(page.locator('.tiptap strong code')).toHaveText('Ctrl+Shift+P');
  await expect(page.locator('.tiptap em code')).toHaveText('x');
  await expect(page.locator('.tiptap a code')).toHaveText('y');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(source);
});

test('a document Visual cannot open falls back to Source with a coded error notice and still saves', async ({ page }) => {
  const source = '---\nbad: [\n---\n# Title\n';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const notice = page.locator('#notice');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveClass(/error/);
  await expect(notice).toHaveAttribute('data-error-code', 'MBB-VISUAL-004');
  await expect(page.locator('#notice-text')).toHaveText("Visual mode can't open this document (MBB-VISUAL-004: invalid YAML front matter). Source view keeps it unchanged.");
  await expect(page.getByRole('button', { name: 'Source', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(source);
  await saveDraft(page);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Page.md'].content)).toBe(source);
});

test('block HTML renders sanitized and comments show as chips in Visual and Hybrid, saving unchanged', async ({ page }) => {
  const source = '# Title\n\nIntro\n<!-- koma:start -->\n## Issue Tracking\n\n- Run it.\n<!-- koma:end -->\n\n<div align="center">\n<b>Bold</b> <img src="x" onerror="window.blockHtmlRan=1"> <a href="javascript:alert(1)">Link</a>\n<script>window.blockHtmlRan=2</script>\n</div>\n\nOutro\n';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#notice')).toBeHidden();
  await expect(page.locator('.tiptap .html-comment-text')).toHaveText(['<!-- koma:start -->', '<!-- koma:end -->']);
  const block = page.locator('.tiptap .html-block');
  await expect(block.locator('b')).toHaveText('Bold');
  await expect(block.locator('script, img')).toHaveCount(0);
  await expect(block.locator('a')).not.toHaveAttribute('href', /javascript/);
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#hybrid-blocks .html-comment-text').first()).toHaveText('<!-- koma:start -->');
  await expect(page.locator('#hybrid-blocks .html-block b')).toHaveText('Bold');
  expect(await page.evaluate(() => window.blockHtmlRan)).toBeUndefined();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(source);
  await saveDraft(page);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Page.md'].content)).toBe(source);
});

test('clicking an HTML comment in Visual edits its source in place and inserting a comment opens its editor', async ({ page }) => {
  await setSource(page, 'Intro\n<!-- old note -->\nOutro\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap .html-comment').click();
  const editor = page.getByRole('textbox', { name: 'HTML Source' });
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('<!-- new note -->');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tiptap .html-comment-text')).toHaveText('<!-- new note -->');
  await page.locator('.tiptap p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/comment');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'HTML Source' })).toBeFocused();
  await page.keyboard.type('Added');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('Intro\n<!-- new note -->\nOutro\n\n<!-- Added -->\n');
});

test('inline HTML tags open in Visual as literal chips and survive Visual and Hybrid unchanged', async ({ page }) => {
  const source = '# Title\n\nA toast says "Started <name>"; press <kbd>Ctrl</kbd> or <img src=x onerror="window.rawHtmlRan=1">.\n';
  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#notice')).toBeHidden();
  await expect(page.locator('.tiptap .raw-inline-html').first()).toHaveText('<name>');
  await expect(page.locator('.tiptap kbd, .tiptap img')).toHaveCount(0);
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#hybrid-blocks .raw-inline-html').first()).toHaveText('<name>');
  expect(await page.evaluate(() => window.rawHtmlRan)).toBeUndefined();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(source);
});

const savedContent = page => page.evaluate(() => {
  const session = window.testDesktop.session;
  return session?.documents?.find(documentRecord => documentRecord.id === session.activeId)?.content;
});

test('Visual Fix and Fix All apply without a dialog and Ctrl+Z / Ctrl+Y undo and redo them exactly', async ({ page }) => {
  const original = '# Title\n\n##Bad heading\n\n* a\n* b\n\nText\n';
  await enableLinting(page, original);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018']);
  await page.getByRole('button', { name: 'Fix MD018 On Line 3' }).click();
  await expect(page.locator('#choice-dialog')).toBeHidden();
  await expect(page.locator('.tiptap h2')).toHaveText('Bad heading');
  const fixed = '# Title\n\n## Bad heading\n\n* a\n* b\n\nText\n';
  await expect.poll(() => savedContent(page)).toBe(fixed);
  await page.keyboard.press('Control+z');
  await expect.poll(() => savedContent(page)).toBe(original);
  await expect(page.locator('.tiptap h2')).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect.poll(() => savedContent(page)).toBe(fixed);

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const many = '# Title\n\n##One\n\n##  Two\n';
  await page.getByRole('textbox', { name: 'Markdown Source' }).fill(many);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD018', 'MD019']);
  await page.getByRole('button', { name: 'Fix All', exact: true }).click();
  await expect(page.locator('#choice-dialog')).toBeHidden();
  await expect.poll(() => savedContent(page)).toBe('# Title\n\n## One\n\n## Two\n');
  await page.keyboard.press('Control+z');
  await expect.poll(() => savedContent(page)).toBe(many);
  await page.keyboard.press('Control+y');
  await expect.poll(() => savedContent(page)).toBe('# Title\n\n## One\n\n## Two\n');

  // A source-only fix (extra spaces after ##) has no ProseMirror step but still undoes exactly.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const spaced = '# Title\n\n##  Spaced\n';
  await page.getByRole('textbox', { name: 'Markdown Source' }).fill(spaced);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('button', { name: 'Fix MD019 On Line 3' }).click();
  await expect.poll(() => savedContent(page)).toBe('# Title\n\n## Spaced\n');
  await page.keyboard.press('Control+z');
  await expect.poll(() => savedContent(page)).toBe(spaced);
  await page.keyboard.press('Control+y');
  await expect.poll(() => savedContent(page)).toBe('# Title\n\n## Spaced\n');
});

test('editing in Visual mode preserves trailing newlines and CRLF so MD047 does not return', async ({ page }) => {
  await enableLinting(page, '# Title\n\nFirst paragraph\n\nLast paragraph\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#lint-list')).toContainText('No problems in this document.');

  await page.locator('.tiptap h1').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Updated');
  await expect.poll(() => savedContent(page)).toBe('# Title Updated\n\nFirst paragraph\n\nLast paragraph\n');
  await expect(page.locator('#lint-list .lint-code', { hasText: 'MD047' })).toHaveCount(0);
  await expect(page.locator('#lint-list')).toContainText('No problems in this document.');

  // Fixing MD047 in Visual and then editing the top line keeps the trailing newline.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.getByRole('textbox', { name: 'Markdown Source' }).fill('# Heading\n\nTail without newline');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#lint-list .lint-code')).toHaveText(['MD047']);
  await page.getByRole('button', { name: 'Fix MD047 On Line 3' }).click();
  await expect.poll(() => savedContent(page)).toBe('# Heading\n\nTail without newline\n');
  await page.locator('.tiptap h1').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Two');
  await expect.poll(() => savedContent(page)).toBe('# Heading Two\n\nTail without newline\n');
  await expect(page.locator('#lint-list .lint-code', { hasText: 'MD047' })).toHaveCount(0);

  // CRLF documents edited in Visual keep CRLF line endings and their trailing CRLF.
  await page.evaluate(() => {
    window.testDesktop.files['C:\\CRLF.md'] = { path: 'C:\\CRLF.md', content: '# CRLF\r\n\r\nBody\r\n', revision: '1' };
    window.testDesktop.openPaths = ['C:\\CRLF.md'];
  });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\CRLF.md');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap h1').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Edit');
  await expect.poll(() => savedContent(page)).toBe('# CRLF Edit\r\n\r\nBody\r\n');
  await expect(page.locator('#lint-list .lint-code', { hasText: 'MD047' })).toHaveCount(0);
});

test('the Visual fix fallback offers Don\'t Show This Again and Settings > Prompts brings it back', async ({ page }) => {
  await enableLinting(page, '# Title\n\n##One\n\n##Two\n\n##Three\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.evaluate(() => { window.__mbbTestHooks = { forceVisualFixFallback: true }; });
  await page.locator('#lint-list .lint-row', { hasText: 'MD018' }).click();
  const choice = page.locator('#choice-dialog');
  await page.getByRole('button', { name: 'Fix MD018 On Line 3' }).click();
  await expect(choice).toBeVisible();
  await choice.getByRole('checkbox', { name: "Don't Show This Again" }).check();
  await choice.getByRole('button', { name: 'Fix Anyway', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.preferences?.dismissedPrompts)).toEqual({ 'visual-fix-reset-undo': 'fix' });
  await expect.poll(() => savedContent(page)).toBe('# Title\n\n## One\n\n##Two\n\n##Three\n');
  await expect(page.getByRole('button', { name: 'Fix MD018 On Line 3' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Fix MD018 On Line 5' }).click();
  await expect.poll(() => savedContent(page)).toBe('# Title\n\n## One\n\n## Two\n\n##Three\n');
  await expect(choice).toBeHidden();
  await expect(page.getByRole('button', { name: 'Fix MD018 On Line 5' })).toHaveCount(0);

  await page.keyboard.press('Control+,');
  const dialog = page.locator('#settings-dialog');
  await dialog.getByRole('tab', { name: 'Prompts' }).click();
  const show = dialog.getByRole('switch', { name: 'Show Fix in Visual Mode' });
  await expect(show).not.toBeChecked();
  await expect(dialog).toContainText('Skipped: answers Fix Anyway automatically.');
  await show.check();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.preferences?.dismissedPrompts)).toEqual({});
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Fix MD018 On Line 7' }).click();
  await expect(choice).toBeVisible();
  await choice.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('MD033 never reports in .mdbbcode files, and .md files accept the editor center and color HTML', async ({ page }) => {
  const content = '# Guide\n\n<div style="text-align: center">\n\nCentered <span style="color: #ff0000">red</span> <abbr>OK</abbr>\n\n</div>\n';
  await page.evaluate(text => {
    for (const path of ['C:\\Guide.md', 'C:\\Guide.mdbbcode']) window.testDesktop.files[path] = { path, content: text, revision: '1' };
    window.testDesktop.openPaths = ['C:\\Guide.md'];
  }, content);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Guide.md');
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Lint' }).click();
  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
  const list = page.locator('#lint-list');
  // Only the non-editor <abbr> warns in .md; div and span are the editor's own output.
  await expect(list.locator('.lint-code')).toHaveText(['MD033']);
  await expect(list.locator('.lint-row', { hasText: 'MD033' })).toContainText('abbr');

  await page.evaluate(() => { window.testDesktop.openPaths = ['C:\\Guide.mdbbcode']; });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Guide.mdbbcode');
  await expect(list).toContainText('No problems in this document.');
  await expect(list.locator('.lint-code', { hasText: 'MD033' })).toHaveCount(0);

  await page.keyboard.press('Control+,');
  const dialog = page.locator('#settings-dialog');
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await dialog.getByRole('searchbox', { name: 'Search Rules' }).fill('MD033');
  await expect(dialog.locator('.rule-card[data-rule="MD033"] .rule-note')).toHaveText('Always off for .mdbbcode files');
});

test('regression: a workspace .markdownlint.json with default: true reports no MD033 or MD041 for a wrapped H1 in .mdbbcode', async ({ page }) => {
  const page1 = '<div style="text-align: center">\n\n# <span style="color: #e6a050">Auto Doors</span>\n\n</div>\n\n<div style="text-align: center">\n\n*<span style="color: #e6a050">Approach : door opens.</span>*\n\n</div>\n';
  await page.evaluate(content => {
    const files = window.testDesktop.files;
    files['C:\\Coding\\.markdownlint.json'] = { path: 'C:\\Coding\\.markdownlint.json', content: '{\n  "default": true,\n  "MD013": false,\n  "MD040": false,\n  "MD028": false\n}\n', revision: '1' };
    files['C:\\Coding\\Mods\\Nexus Page.mdbbcode'] = { path: 'C:\\Coding\\Mods\\Nexus Page.mdbbcode', content, revision: '1' };
    files['C:\\Coding\\Mods\\Notes.md'] = { path: 'C:\\Coding\\Mods\\Notes.md', content, revision: '1' };
    window.testDesktop.openPaths = ['C:\\Coding\\Mods\\Notes.md'];
  }, page1);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Lint' }).click();
  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
  const list = page.locator('#lint-list');
  // The .md file keeps the project config as written.
  await expect(list.locator('.lint-code')).toHaveText(['MD033', 'MD041']);

  await page.evaluate(() => { window.testDesktop.openPaths = ['C:\\Coding\\Mods\\Nexus Page.mdbbcode']; });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Coding\\Mods\\Nexus Page.mdbbcode');
  await expect(list).toContainText('No problems in this document.');
  await expect(list.locator('.lint-code', { hasText: /MD033|MD041/ })).toHaveCount(0);
});

test('Windows virtual-key shortcuts respect split Ctrl layouts like BEPO azerty-ctrl across modes', async ({ page }) => {
  const dispatchCtrl = (selector, key, keyCode, shiftKey = false, physicalCode = '') => page.evaluate(
    ({ sel, k, code, shift, phys }) => {
      const target = document.querySelector(sel);
      const event = new KeyboardEvent('keydown', { key: k, code: phys, ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'keyCode', { get: () => code });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { sel: selector, k: key, code: keyCode, shift: shiftKey, phys: physicalCode },
  );

  // Visual mode: VK_I ('d'), VK_D ('i'), VK_Z ('é'), VK_C ('y'), VK_Y ('Dead'), VK_A ('b'), VK_B ('k')
  await setSource(page, 'Alpha text');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p').first().click();

  await dispatchCtrl('.tiptap', 'b', 65);
  expect(await page.evaluate(() => window.getSelection()?.toString() || '')).toContain('Alpha text');
  await expect(page.locator('.tiptap strong')).toHaveCount(0);

  await dispatchCtrl('.tiptap', 'd', 73);
  await expect(page.locator('.tiptap em')).toHaveText('Alpha text');
  await expect(page.locator('.tiptap p')).toHaveCount(1);

  await dispatchCtrl('.tiptap', 'i', 68);
  await expect(page.locator('.tiptap p')).toHaveCount(2);
  await expect(page.locator('.tiptap em')).toHaveCount(2);

  await dispatchCtrl('.tiptap', 'é', 90);
  await expect(page.locator('.tiptap p')).toHaveCount(1);

  const copyPrevented = await dispatchCtrl('.tiptap', 'y', 67);
  expect(copyPrevented).toBe(false);
  await expect(page.locator('.tiptap p')).toHaveCount(1);

  await dispatchCtrl('.tiptap', 'Dead', 89);
  await expect(page.locator('.tiptap p')).toHaveCount(2);

  await dispatchCtrl('.tiptap', 'b', 65);
  await dispatchCtrl('.tiptap', 'k', 66);
  await expect(page.locator('.tiptap strong').first()).toContainText('Alpha text');
  await expect(page.locator('#choice-dialog')).not.toHaveAttribute('open', '');

  // BEPO azerty-ctrl OEM punctuation keys in Visual: Ctrl+! must not open Find, Ctrl+: / Ctrl+Shift+: open Turn Into,
  // Ctrl+F/H follow VK_F/VK_H, Ctrl+^ must not undo, Ctrl+, / Ctrl+G and Ctrl+; / Ctrl+$ obey layout VKs.
  const blockMenu = page.locator('.block-menu[aria-label="Block Actions"]');
  await page.keyboard.press('ArrowRight');
  await dispatchCtrl('.tiptap', 'f', 223, false, 'Slash');
  await expect(page.locator('#find-bar')).toBeHidden();
  await expect(blockMenu).toBeHidden();

  await dispatchCtrl('.tiptap', 'h', 191, false, 'Period');
  await expect(page.locator('#find-bar')).toBeHidden();
  await expect(blockMenu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(blockMenu).toBeHidden();

  await dispatchCtrl('.tiptap', 'H', 191, true, 'Period');
  await expect(page.locator('#find-bar')).toBeHidden();
  await expect(blockMenu).toBeVisible();
  await page.keyboard.press('Escape');

  await dispatchCtrl('.tiptap', '/', 57, false, 'Digit9');
  await expect(blockMenu).toBeHidden();

  await dispatchCtrl('.tiptap', 'e', 70, false, 'KeyF');
  await expect(page.locator('#find-bar')).toBeVisible();
  await expect(page.locator('#find-replace-row')).toBeHidden();
  await page.locator('#find-close').click();
  await expect(page.locator('#find-bar')).toBeHidden();

  await dispatchCtrl('.tiptap', 'r', 72, false, 'KeyH');
  await expect(page.locator('#find-bar')).toBeVisible();
  await expect(page.locator('#find-replace-row')).toBeVisible();
  // The search bar remembers its expanded state. Start the Hybrid Ctrl+F case collapsed.
  await page.locator('#find-replace-toggle').click();
  await page.locator('#find-close').click();
  await expect(page.locator('#find-bar')).toBeHidden();

  await dispatchCtrl('.tiptap', 'z', 221, false, 'BracketLeft');
  await expect(page.locator('.tiptap p')).toHaveCount(2);

  await dispatchCtrl('.tiptap', ',', 71, false, 'KeyG');
  await expect(page.locator('#settings-dialog')).toBeHidden();
  await dispatchCtrl('.tiptap', 'q', 188, false, 'KeyM');
  await expect(page.locator('#settings-dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  await dispatchCtrl('.tiptap', 'w', 186, false, 'BracketRight');
  await expect(page.getByRole('textbox', { name: 'New Property Name' })).toHaveCount(0);
  await dispatchCtrl('.tiptap', 'W', 186, true, 'BracketRight');
  await expect(page.getByRole('tablist', { name: 'Documents' }).getByRole('tab')).toHaveCount(1);
  await dispatchCtrl('.tiptap', 'g', 190, false, 'Comma');
  await expect(page.getByRole('textbox', { name: 'New Property Name' })).toBeFocused();
  await page.keyboard.press('Escape');

  // Hybrid mode: VK_A ('b'), VK_I ('d'), Shift+VK_B ('K'), VK_D ('i'), VK_Z ('é'), VK_Y ('Dead')
  await setSource(page, 'First block');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('.hybrid-source .cm-content')).toBeVisible();
  await page.locator('.hybrid-source .cm-content').click();

  await dispatchCtrl('.hybrid-source .cm-content', 'b', 65);
  await expect(page.locator('.hybrid-source .cm-content')).toHaveText('First block');

  await dispatchCtrl('.hybrid-source .cm-content', 'd', 73);
  await expect(page.locator('.hybrid-source .cm-content')).toHaveText('*First block*');
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(1);

  await dispatchCtrl('.hybrid-source .cm-content', 'K', 66, true);
  await expect(page.locator('.hybrid-source .cm-content')).toHaveText('*First block*');

  await dispatchCtrl('.hybrid-source .cm-content', 'i', 68);
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(2);

  await dispatchCtrl('#hybrid-editor', 'é', 90);
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(1);

  await dispatchCtrl('#hybrid-editor', 'Dead', 89);
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(2);

  await page.locator('.hybrid-source .cm-content').click();
  expect(await dispatchCtrl('.hybrid-source .cm-content', 'y', 67, false, 'KeyC')).toBe(false);
  await dispatchCtrl('.hybrid-source .cm-content', 'z', 221, false, 'BracketLeft');
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(2);

  await dispatchCtrl('.hybrid-source .cm-content', '/', 57, false, 'Digit9');
  await expect(page.locator('.hybrid-turn-standalone')).toHaveCount(0);
  await expect(page.locator('.hybrid-source .cm-content')).not.toContainText('<!--');

  await dispatchCtrl('.hybrid-source .cm-content', 'f', 223, false, 'Slash');
  await expect(page.locator('#find-bar')).toBeHidden();
  await expect(page.locator('.hybrid-turn-standalone')).toHaveCount(0);

  await dispatchCtrl('.hybrid-source .cm-content', 'h', 191, false, 'Period');
  await expect(page.locator('#find-bar')).toBeHidden();
  await expect(page.locator('.hybrid-turn-standalone')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hybrid-turn-standalone')).toHaveCount(0);

  await dispatchCtrl('.hybrid-source .cm-content', 'H', 191, true, 'Period');
  await expect(page.locator('.hybrid-turn-standalone')).toBeVisible();
  await page.keyboard.press('Escape');

  await dispatchCtrl('.hybrid-source .cm-content', 'e', 70, false, 'KeyF');
  await expect(page.locator('#find-bar')).toBeVisible();
  await expect(page.locator('#find-replace-row')).toBeHidden();
  await page.locator('#find-close').click();
  await expect(page.locator('#find-bar')).toBeHidden();

  await dispatchCtrl('.hybrid-source .cm-content', 'r', 72, false, 'KeyH');
  await expect(page.locator('#find-bar')).toBeVisible();
  await expect(page.locator('#find-replace-row')).toBeVisible();
  await page.locator('#find-close').click();
  await expect(page.locator('#find-bar')).toBeHidden();

  await dispatchCtrl('.hybrid-source .cm-content', 'W', 186, true, 'BracketRight');
  await expect(page.getByRole('tablist', { name: 'Documents' }).getByRole('tab')).toHaveCount(1);
  await dispatchCtrl('.hybrid-source .cm-content', 'q', 188, false, 'KeyM');
  await expect(page.locator('#settings-dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  await dispatchCtrl('.hybrid-source .cm-content', 'w', 186, false, 'BracketRight');
  await expect(page.getByRole('textbox', { name: 'New Property Name' })).toHaveCount(0);
  await dispatchCtrl('.hybrid-source .cm-content', 'g', 190, false, 'Comma');
  await expect(page.getByRole('textbox', { name: 'New Property Name' })).toBeFocused();
  await page.keyboard.press('Escape');

  // Source mode: VK_I ('d'), VK_B ('k'), VK_K ('s')
  await setSource(page, 'Hello world');
  await page.evaluate(() => {
    const area = document.querySelector('#markdown-source').sourceField;
    area.focus();
    area.setSelectionRange(0, 5);
  });
  await dispatchCtrl('#markdown-source', 'd', 73);
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('*Hello* world');

  await page.evaluate(() => {
    const area = document.querySelector('#markdown-source').sourceField;
    area.focus();
    area.setSelectionRange(8, 13);
  });
  await dispatchCtrl('#markdown-source', 'k', 66);
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('*Hello* **world**');

  await dispatchCtrl('#markdown-source', 's', 75);
  await expect(page.locator('#choice-dialog')).toHaveAttribute('open', '');
  await expect(page.locator('#choice-dialog')).toContainText('Insert Link');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('updater checks for updates, blocks install on conflict errors, and flushes clean documents before updating', async ({ page }) => {
  const versionButton = page.locator('#app-version');
  const updateButton = page.locator('#update-app');
  await expect(versionButton).toHaveText('v0.2.12');
  await expect(updateButton).toBeHidden();

  await versionButton.click();
  await expect(versionButton).toHaveText('v0.2.12 · Up To Date');
  await expect(updateButton).toBeHidden();

  await page.evaluate(() => {
    window.testDesktop.updateCheckResult = {
      available: true,
      currentVersion: '0.2.12',
      latestVersion: '0.3.0',
      notes: 'Release notes',
      isPortable: true,
    };
  });
  await versionButton.click();
  await expect(updateButton).toBeVisible();
  await expect(updateButton).toHaveText('Update v0.3.0');
  await expect(versionButton).toHaveText('v0.2.12 · Update v0.3.0');

  await setSource(page, 'Initial content');
  await saveDraft(page, 'C:\\Mod.md');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');

  await page.locator('#markdown-source').fill('Local edit');
  await page.evaluate(() => {
    window.testDesktop.files['C:\\Mod.md'] = { path: 'C:\\Mod.md', content: 'Disk edit', revision: 'external-rev' };
    window.dispatchEvent(new Event('focus'));
  });
  const resolveButton = page.getByRole('button', { name: 'Resolve Conflict', exact: true });
  await expect(resolveButton).toBeVisible();

  await updateButton.click();
  const offerModal = page.locator('.fui-modal');
  await expect(offerModal).toBeVisible();
  await offerModal.getByRole('button', { name: 'Install & Restart', exact: true }).click();
  await expect(offerModal.getByRole('alert')).toContainText(/conflicting edits/i);
  await offerModal.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(resolveButton).toBeVisible();
  expect(await page.evaluate(() => window.testDesktop.updateInstalls)).toBe(0);

  await resolveButton.click();
  await page.getByRole('button', { name: 'Keep My Edits', exact: true }).click();
  await expect(resolveButton).toBeHidden();

  await page.locator('#markdown-source').fill('Flushed before update');
  await updateButton.click();
  await expect(page.locator('.fui-modal')).toBeVisible();
  await page.locator('.fui-modal').getByRole('button', { name: 'Install & Restart', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.updateInstalls)).toBe(1);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Mod.md'].content)).toBe('Flushed before update');
  await expect(updateButton).toBeHidden();
});

test('What\'s New opens from Settings About, Command Palette, and post-update startup', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'About', exact: true }).click();
  const autoGroup = page.getByRole('radiogroup', { name: 'Automatic Updates' });
  await expect(autoGroup).toBeVisible();
  for (const label of ['Manual', 'Notify', 'Download', 'Auto']) {
    await expect(autoGroup.getByRole('radio', { name: label, exact: true })).toBeVisible();
  }
  await autoGroup.getByRole('radio', { name: 'Auto', exact: true }).click();
  await expect(autoGroup.getByRole('radio', { name: 'Auto', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Keep Data Beside App')).toBeVisible();
  await expect(page.locator('#settings-dialog').getByRole('button', { name: 'Open Folder', exact: true })).toBeVisible();
  await page.getByRole('button', { name: "What's New", exact: true }).click();
  const modal = page.locator('#whats-new-window .fui-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Markdown BBCode Changelog');
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  await page.keyboard.press('F1');
  await page.getByRole('combobox', { name: 'Filter Commands, Open Tabs, Or Headings' }).fill("What's New");
  await page.getByRole('option', { name: /What's New \/ Changelog/ }).click();
  await expect(modal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  await page.addInitScript(() => {
    const orig = window.testDesktop;
    if (orig?.runtimeInfo) orig.runtimeInfo.version = '0.3.0';
  });
  await page.evaluate(() => {
    window.testDesktop.session.preferences.whatsNew = { lastSeenVersion: '0.2.12', showAfterUpdate: true };
    localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session));
  });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText(/What's New|Updated|Changelog/i);
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
});

test('Visual text Copy and Cut offer Markdown plus HTML and Copy As converts the selection', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setSource(page, '**Alpha** rest');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const field = page.locator('.tiptap');
  await field.press('Control+Home');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
  const read = () => page.evaluate(() => navigator.clipboard.readText());
  const html = () => page.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text());
  await page.keyboard.press('Control+c');
  await expect.poll(read).toBe('**Alpha**');
  expect(await html()).toContain('<strong>Alpha</strong>');
  for (const [format, expected] of [['plain', 'Alpha'], ['markdown', '**Alpha**'], ['nexus', '[b]Alpha[/b]'], ['steam', '[b]Alpha[/b]'], ['rich', 'Alpha']]) {
    await field.locator('strong').dispatchEvent('contextmenu');
    await expect(page.locator('html')).toHaveAttribute('data-visual-copy', '');
    await page.evaluate(value => window.testDesktop.emit('visual-copy-as', value), format);
    await expect.poll(read).toBe(expected);
  }
  expect(await html()).toContain('<strong>Alpha</strong>');
  await page.keyboard.press('Control+x');
  await expect.poll(read).toBe('**Alpha**');
  await expect(field).not.toContainText('Alpha');
  await page.keyboard.press('Control+z');
  await expect(field).toContainText('Alpha rest');
});

test('Plain txt opens in Source once and detected Markdown opens in Visual', async ({ page }) => {
  const openText = async (path, content) => {
    await page.evaluate(({ path, content }) => {
      window.testDesktop.files[path] = { path, content, revision: '1' };
      window.testDesktop.openPaths = [path];
    }, { path, content });
    await page.locator('#open').click();
    await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', path);
  };
  await openText('C:\\Notes.TXT', 'Just text');
  await expect(page.locator('#source')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#hybrid').click();
  await openText('C:\\Blank.txt', '');
  await expect(page.locator('#source')).toHaveAttribute('aria-pressed', 'true');
  await openText('C:\\Heading.txt', '# Heading');
  await expect(page.locator('#visual')).toHaveAttribute('aria-pressed', 'true');
  await openText('C:\\Notes.TXT', 'Just text');
  await expect(page.locator('#hybrid')).toHaveAttribute('aria-pressed', 'true');
});

test('Docked sidebar shares a saved width across Outline and Lint', async ({ page }) => {
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  const panel = page.locator('#outline-docked-pane');
  const handle = page.locator('#sidebar-resizer');
  await expect(panel).toHaveCSS('width', '300px');
  await handle.hover();
  const bounds = await handle.boundingBox();
  await page.mouse.down();
  await page.mouse.move(bounds.x - 37, bounds.y + 20);
  await page.mouse.up();
  await expect(panel).toHaveCSS('width', '340px');
  await page.locator('#right-tab-lint').click();
  await expect(panel).toHaveCSS('width', '340px');
  await handle.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.sidebarWidth)).toBe(336);
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(panel).toHaveCSS('width', '336px');
  await handle.dblclick();
  await expect(panel).toHaveCSS('width', '300px');
  await page.setViewportSize({ width: 800, height: 720 });
  await expect(handle).toBeHidden();
});

test('Activity rail scales icons and clamps drag and keyboard resizing', async ({ page }) => {
  const rail = page.locator('#activity-rail');
  const handle = page.locator('#rail-resizer');
  const icon = rail.locator('#open .material-icon');
  await expect(rail).toHaveCSS('width', '48px');
  await expect(icon).toHaveCSS('width', '22px');
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(110, 340);
  await page.mouse.up();
  await expect(rail).toHaveCSS('width', '72px');
  await expect(icon).toHaveCSS('width', '34px');
  await handle.press('ArrowLeft');
  await expect(rail).toHaveCSS('width', '68px');
  await handle.dblclick();
  await expect(rail).toHaveCSS('width', '48px');
});

test('Markdown, Nexus and Steam keep their padding and click targets at every rail size', async ({ page }) => {
  const handle = page.locator('#rail-resizer');
  const buttons = ['classic', 'extended', 'nexus', 'steam'].map(mode => page.locator('#target-' + mode));
  await expect(buttons[0].locator('.markdown-sparkle')).toBeHidden();
  await expect(buttons[1].locator('.markdown-sparkle')).toBeVisible();
  await expect(buttons[1].locator('.markdown-sparkle path')).toHaveCSS('fill', 'rgb(180, 83, 9)');
  for (const width of [48, 40, 72]) {
    await handle.hover();
    await page.mouse.down();
    await page.mouse.move(width, 340);
    await page.mouse.up();
    await expect(page.locator('#activity-rail')).toHaveCSS('width', width + 'px');
    const icons = [];
    for (const button of buttons) {
      const box = await button.boundingBox();
      const icon = await button.locator('.material-icon').boundingBox();
      expect(icon.width).toBe(width / 2 - 2);
      expect(box.width - icon.width).toBe(12);
      expect(box.height - icon.height).toBe(12);
      expect(icon.y - box.y).toBeCloseTo(6, 0);
      icons.push(icon);
    }
    expect(icons[1].x).toBe(icons[0].x);
    for (let index = 1; index < icons.length; index++) {
      expect(icons[index].y - icons[index - 1].y - icons[index - 1].height).toBe(15);
    }
  }
  for (const button of [...buttons].reverse()) {
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
});

test('Custom editor width applies to both panes and switching back restores Page', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('radiogroup', { name: 'Editor Width' }).getByRole('radio', { name: 'Custom' }).click();
  const field = page.getByRole('spinbutton', { name: 'Custom Width' });
  await expect(field).toHaveValue('1000');
  await field.fill('640');
  await field.press('Enter');
  await page.keyboard.press('Escape');
  for (const pane of ['#editor-primary', '#editor-secondary']) {
    await expect(page.locator(pane)).toHaveCSS('--editor-page-width', '640px');
  }
  await openViewMenu(page);
  await expect(page.locator('#viewport-custom')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#viewport-page').click();
  await expect(page.locator('#editor-primary')).toHaveCSS('--editor-page-width', '800px');
});

test('View menu offers a Custom Width stepper that stays in sync with Settings', async ({ page }) => {
  await openViewMenu(page);
  const row = page.locator('#custom-width-row');
  const field = row.getByRole('spinbutton', { name: 'Custom Width' });
  const pane = page.locator('#editor-primary');
  // The field selects its text one frame after focus, which would take focus back from a faster Enter.
  const typeWidth = async (value, key) => {
    await field.focus();
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await field.fill(value);
    await field.press(key);
    await expect(field).not.toBeFocused();
  };
  await expect(row).toBeHidden();
  await page.locator('#viewport-custom').click();
  await expect(field).toHaveValue('1000');
  const switchBox = await page.locator('#viewport-switch').boundingBox();
  expect((await row.boundingBox()).y).toBeGreaterThanOrEqual(switchBox.y + switchBox.height);
  await row.getByRole('button', { name: 'Increase' }).click();
  await expect(pane).toHaveCSS('--editor-page-width', '1010px');
  await row.getByRole('button', { name: 'Decrease' }).click({ modifiers: ['Shift'] });
  await expect(pane).toHaveCSS('--editor-page-width', '910px');
  await typeWidth('20', 'Enter');
  await expect(field).toHaveValue('240');
  await typeWidth('700', 'Escape');
  await expect(field).toHaveValue('240');
  await expect(page.locator('#view-menu-popover')).toBeVisible();
  await typeWidth('640', 'Enter');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.customWidth)).toBe(640);
  await page.keyboard.press('Escape');
  await expect(page.locator('#view-menu-popover')).toBeHidden();

  await page.keyboard.press('Control+,');
  const settingsField = page.locator('#settings-dialog').getByRole('spinbutton', { name: 'Custom Width' });
  await expect(settingsField).toHaveValue('640');
  // Escape drops what was typed there too, without closing Settings.
  await settingsField.fill('999');
  await settingsField.press('Escape');
  await expect(settingsField).toHaveValue('640');
  const increase = page.locator('#settings-dialog .settings-row', { hasText: 'Custom Width' }).locator('.fui-stepper-btn--inc');
  await increase.hover();
  await page.mouse.down();
  await expect.poll(async () => Number(await settingsField.inputValue())).toBeGreaterThan(670);
  await page.mouse.up();
  const held = await settingsField.inputValue();
  await page.waitForTimeout(200);
  await expect(settingsField).toHaveValue(held);
  await page.keyboard.press('Escape');
  await openViewMenu(page);
  await expect(field).toHaveValue(held);
  await page.locator('#viewport-page').click();
  await expect(row).toBeHidden();
});

test('Source multiline selection stays inside the page column with and without numbers', async ({ page }) => {
  await page.setViewportSize({ width: 1680, height: 800 });
  const source = 'First\n\n' + 'Long line '.repeat(30) + '\nLast';
  await setSource(page, source);
  for (const numbers of [false, true]) {
    if (numbers) {
      await openViewMenu(page);
      await page.locator('#line-numbers-toggle').click();
      await page.keyboard.press('Escape');
    }
    await page.locator('#markdown-source').press('Control+a');
    await expect.poll(() => page.locator('#source-editor-wrap').evaluate(root => {
      const line = root.querySelector('.cm-line').getBoundingClientRect();
      const highlights = [...root.querySelectorAll('.cm-selectionBackground')];
      return highlights.length > 0 && line.width <= 801 &&
        highlights.every(item => item.getBoundingClientRect().right <= line.right + 1);
    })).toBe(true);
    expect(await page.locator('#markdown-source').evaluate(el => el.sourceField.selectionEnd)).toBe(source.length);
  }
});

test('viewport width segmented toggle switches between Page (800px) and Full across all modes and persists globally', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const editorPrimary = page.locator('#editor-primary');
  await openViewMenu(page);
  const pageButton = page.getByRole('button', { name: 'Page', exact: true });
  const fullButton = page.getByRole('button', { name: 'Full', exact: true });

  await expect(editorPrimary).toHaveAttribute('data-viewport', 'page');
  await expect(pageButton).toHaveAttribute('aria-pressed', 'true');
  await expect(fullButton).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');

  await setSource(page, '# Viewport Demo\n\nCentered page reading width across Visual, Hybrid, and Source modes.');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  const visualBox = await page.locator('#visual-editor').boundingBox();
  const tiptapPageBox = await page.locator('.tiptap').boundingBox();
  expect(tiptapPageBox.width).toBeLessThanOrEqual(905);
  expect(tiptapPageBox.x).toBeGreaterThan(visualBox.x + 20);

  const paragraph = page.locator('.tiptap p').first();
  const paragraphBox = await paragraph.boundingBox();
  await paragraph.hover();
  const controlsBox = await page.locator('.block-controls').boundingBox();
  expect(controlsBox.x + controlsBox.width).toBeLessThanOrEqual(paragraphBox.x);
  await paragraph.click();
  const visualEditable = page.locator('#visual-editor .tiptap');
  await expect(visualEditable).toBeFocused();
  await expect(visualEditable).toHaveCSS('outline-style', 'none');
  await expect(visualEditable).toHaveCSS('outline-width', '0px');
  await expect(visualEditable).toHaveCSS('border-left-width', '0px');
  await expect(visualEditable).toHaveCSS('border-right-width', '0px');
  await expect(visualEditable).toHaveCSS('box-shadow', 'none');
  await page.screenshot({ path: 'test-results/viewport-page.png' });

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const hybridBox = await page.locator('#hybrid-editor').boundingBox();
  const hybridBlockPage = page.locator('.hybrid-block:not(.blank-block)').first();
  const hybridBlockPageBox = await hybridBlockPage.boundingBox();
  expect(hybridBlockPageBox.width).toBeLessThanOrEqual(805);
  expect(hybridBlockPageBox.x).toBeGreaterThan(hybridBox.x + 115);
  await hybridBlockPage.click();
  await expect(page.locator('#hybrid-editor .cm-scroller')).toHaveCSS('outline-style', 'none');
  await expect(page.locator('#hybrid-editor .cm-content')).toHaveCSS('outline-style', 'none');

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const sourceMargin = () => page.locator('#source-editor-wrap .cm-gutters').evaluate(el => el.getBoundingClientRect().width);
  const sourcePagePadding = await sourceMargin();
  expect(sourcePagePadding).toBeGreaterThan(40);

  await openViewMenu(page);
  await fullButton.click();
  await expect(editorPrimary).toHaveAttribute('data-viewport', 'full');
  await expect(fullButton).toHaveAttribute('aria-pressed', 'true');
  await expect(pageButton).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');

  const sourceFullPadding = await sourceMargin();
  expect(sourceFullPadding).toBe(22);

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const hybridBlockFullBox = await page.locator('.hybrid-block:not(.blank-block)').first().boundingBox();
  expect(hybridBlockFullBox.width).toBeGreaterThan(850);

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const tiptapFullBox = await page.locator('.tiptap').boundingBox();
  expect(tiptapFullBox.width).toBeGreaterThan(950);
  await page.screenshot({ path: 'test-results/viewport-full.png' });

  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.viewportWidth)).toBe('full');
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-viewport', 'full');
  await openViewMenu(page);
  await expect(page.getByRole('button', { name: 'Full', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('middle mouse button closes tabs on auxclick release while ignoring drag-away and right clicks', async ({ page }) => {
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.getByRole('tab')).toHaveCount(3);
  await expect(page.getByRole('tab', { name: /Untitled 3/ })).toHaveAttribute('aria-selected', 'true');

  // Middle-click inactive tab closes it while preserving the active tab.
  await page.getByRole('tab', { name: /Untitled 2/ }).click({ button: 'middle' });
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: /Untitled 3/ })).toHaveAttribute('aria-selected', 'true');

  // Dragging away before releasing middle button does not close the tab.
  const firstTab = page.getByRole('tab', { name: /Untitled 1/ });
  const firstTabBox = await firstTab.boundingBox();
  await page.mouse.move(firstTabBox.x + firstTabBox.width / 2, firstTabBox.y + firstTabBox.height / 2);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(firstTabBox.x + firstTabBox.width / 2, firstTabBox.y + firstTabBox.height + 60);
  await page.mouse.up({ button: 'middle' });
  await expect(page.getByRole('tab')).toHaveCount(2);

  // Right-click on a tab opens its menu instead of triggering middle-close.
  await firstTab.click({ button: 'right' });
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('menuitem', { name: 'Close', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  // Middle-clicking an active tab with draft content preserves it in Drafts and keeps at least one open tab.
  await page.getByRole('textbox', { name: 'Visual Markdown Editor' }).fill('Draft kept on middle close');
  await page.getByRole('tab', { name: /Untitled 3/ }).click({ button: 'middle' });
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Drafts (1)' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Untitled 1/ })).toHaveAttribute('aria-selected', 'true');

  // Middle-clicking the last open tab replaces it cleanly with a fresh tab.
  await page.getByRole('tab', { name: /Untitled 1/ }).click({ button: 'middle' });
  await expect(page.getByRole('tab')).toHaveCount(1);
});

test('dark and light modes follow shared zero-chroma neutral and Warm Amber signature tokens', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await setSource(page, [
    '# Theme Showcase',
    '',
    'Read [Markdown BBCode](https://github.com/Fuzen777/Markdown-BBCode) with ||inline spoiler|| and `inline code`.',
    '',
    '> [!warning] Load Order Note',
    '> Check conflicts before exporting.',
    '',
    '> [!tip] Quick Check',
    '> Neutral chrome keeps prose readable.',
    '',
    '> [!info] Formats',
    '> Standard Markdown stays on disk.',
  ].join('\n'));
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 17, 17)');
  await expect(page.locator('header')).toHaveCSS('background-color', 'rgb(23, 23, 23)');
  await expect(page.locator('#copy')).toHaveCSS('background-color', 'rgb(180, 83, 9)');
  await expect(page.locator('#copy')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(page.locator('.brand-mark')).toHaveCSS('color', 'rgb(244, 181, 112)');
  await expect(page.locator('#visual')).toHaveCSS('background-color', 'rgb(64, 64, 64)');
  await expect(page.locator('#visual')).toHaveCSS('color', 'rgb(245, 245, 245)');
  await expect(page.locator('#heading')).toHaveCSS('background-color', 'rgb(38, 38, 38)');
  await page.screenshot({ path: 'test-results/theme-dark-design.png' });

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(245, 245, 245)');
  await expect(page.locator('header')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('#copy')).toHaveCSS('background-color', 'rgb(180, 83, 9)');
  await expect(page.locator('#visual')).toHaveCSS('background-color', 'rgb(220, 220, 220)');
  await page.screenshot({ path: 'test-results/theme-light-design.png' });
});

test('header Nexus | Steam dialect switch renders SVGs, updates preview, persists across reload, exports Steam BBCode and fits narrow view', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const nexusButton = page.getByRole('button', { name: 'Nexus', exact: true });
  const steamButton = page.getByRole('button', { name: 'Steam', exact: true });
  await expect(page.locator('#target-classic')).toHaveAttribute('aria-pressed', 'true');
  await expect(nexusButton).toHaveAttribute('aria-pressed', 'false');
  await expect(steamButton).toHaveAttribute('aria-pressed', 'false');
  await expect(nexusButton).toHaveAttribute('data-tooltip', 'Generate Nexus Mods BBCode');
  await expect(steamButton).toHaveAttribute('data-tooltip', 'Generate Steam BBCode');
  await expect(nexusButton).not.toHaveAttribute('title');
  await expect(nexusButton.locator('svg')).toBeVisible();
  await expect(steamButton.locator('svg')).toBeVisible();
  const nexusSvgBox = await nexusButton.locator('svg').boundingBox();
  const steamSvgBox = await steamButton.locator('svg').boundingBox();
  expect(nexusSvgBox.width).toBeGreaterThanOrEqual(14);
  expect(steamSvgBox.width).toBeGreaterThanOrEqual(14);

  const markdown = '# Guide Title\n\nIntro paragraph.\n\n- Bullet one\n\nClosing paragraph.';
  await setSource(page, markdown);
  await saveDraft(page, 'C:\\Guide.md');
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();

  await expect(page.locator('#bbcode-preview-icon svg')).toBeVisible();
  await expect(page.locator('#bbcode-preview-title')).toHaveText('Nexus BBCode Preview');
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue(
    '[size=6][b]Guide Title[/b][/size]\nIntro paragraph.[list][*]Bullet one\n[/list]\nClosing paragraph.',
  );

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'test-results/dialect-icons-dark.png' });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: 'test-results/dialect-icons-light.png' });

  await steamButton.click();
  await expect(steamButton).toHaveAttribute('aria-pressed', 'true');
  await expect(nexusButton).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#bbcode-preview-icon svg')).toBeVisible();
  await expect(page.locator('#bbcode-preview-title')).toHaveText('Steam BBCode Preview');
  await page.locator('#target-extended').click();
  await expect(page.locator('#target-extended')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#bbcode-preview-title')).toHaveText('Steam BBCode Preview');
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue(
    '[h1]Guide Title[/h1]\nIntro paragraph.\n[list][*]Bullet one[/list]\nClosing paragraph.',
  );

  await page.evaluate(() => { window.testDesktop.savePath = 'C:\\Guide.txt'; });
  await page.getByRole('button', { name: 'Export BBCode…', exact: true }).click();
  await expect(page.locator('#save-status')).toHaveText('BBCode Exported');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Guide.txt'].content)).toBe(
    '[h1]Guide Title[/h1]\nIntro paragraph.\n[list][*]Bullet one[/list]\nClosing paragraph.',
  );
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Guide.md'].content)).toBe(markdown);

  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.bbcodeTarget)).toBe('steam');
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#target-extended')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session.bbcodeTarget)).toBe('steam');

  await page.setViewportSize({ width: 720, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('external non-intersecting changes auto-sync cleanly and support diff review, revert and dismiss', async ({ page }) => {
  await setSource(page, 'Line 1\nLine 2\nLine 3\nLine 4');
  await saveDraft(page, 'C:\\SyncDoc.md');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');

  // Clean reload on disk update
  await page.evaluate(() => {
    window.testDesktop.files['C:\\SyncDoc.md'] = {
      path: 'C:\\SyncDoc.md',
      content: 'Line 1\nLine 2\nLine 3\nLine 4\nDisk line 5',
      revision: 'sync-rev-1',
    };
    window.dispatchEvent(new Event('focus'));
  });

  await expect(page.locator('#notice')).toHaveClass(/sync-info/);
  await expect(page.locator('#notice')).toContainText('Reloaded external changes');
  await expect(page.getByRole('button', { name: 'Resolve Conflict', exact: true })).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('Line 1\nLine 2\nLine 3\nLine 4\nDisk line 5');

  await page.getByRole('button', { name: 'View Diff', exact: true }).click();
  const diffDialog = page.locator('#diff-dialog');
  await expect(diffDialog).toBeVisible();
  await expect(diffDialog).toContainText('Disk line 5');
  await diffDialog.getByRole('button', { name: 'Side By Side', exact: true }).click();
  await expect(diffDialog.locator('.diff-table-split')).toBeVisible();
  await diffDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(diffDialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(page.locator('#notice')).toBeHidden();

  // Non-intersecting local add (top) + disk remove (bottom) auto-merges without conflict
  await page.locator('#markdown-source').fill('Local top\nLine 1\nLine 2\nLine 3\nLine 4\nDisk line 5');
  await page.evaluate(() => {
    window.testDesktop.files['C:\\SyncDoc.md'] = {
      path: 'C:\\SyncDoc.md',
      content: 'Line 1\nLine 2\nLine 3\nLine 4',
      revision: 'sync-rev-2',
    };
    window.dispatchEvent(new Event('focus'));
  });

  await expect(page.locator('#notice')).toContainText('Auto-synced external changes');
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('Local top\nLine 1\nLine 2\nLine 3\nLine 4');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\SyncDoc.md'].content)).toBe('Local top\nLine 1\nLine 2\nLine 3\nLine 4');

  // Review and revert auto-sync
  await page.getByRole('button', { name: 'View Diff', exact: true }).click();
  await expect(diffDialog).toBeVisible();
  await diffDialog.getByRole('button', { name: 'Revert Sync', exact: true }).click();
  await expect(diffDialog).not.toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('Local top\nLine 1\nLine 2\nLine 3\nLine 4\nDisk line 5');
});

test('conflicting external changes open Diff View with per-hunk merge, context expansion, light/dark and narrow layout', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const baseLines = [
    'Line 1',
    'Conflict A base',
    'Context 1',
    'Context 2',
    'Context 3',
    'Context 4',
    'Context 5',
    'Context 6',
    'Context 7',
    'Context 8',
    'Context 9',
    'Context 10',
    'Conflict B base',
    'Tail line',
  ];
  const baseText = baseLines.join('\n');
  const localText = baseText
    .replace('Conflict A base', 'Conflict A mine')
    .replace('Conflict B base', 'Conflict B mine');
  const diskText = baseText
    .replace('Conflict A base', 'Conflict A disk')
    .replace('Conflict B base', 'Conflict B disk');

  await setSource(page, baseText);
  await saveDraft(page, 'C:\\ConflictDoc.md');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');

  await page.locator('#markdown-source').fill(localText);
  await page.evaluate(disk => {
    window.testDesktop.files['C:\\ConflictDoc.md'] = {
      path: 'C:\\ConflictDoc.md',
      content: disk,
      revision: 'conflict-rev-1',
    };
    window.dispatchEvent(new Event('focus'));
  }, diskText);

  const resolveBtn = page.getByRole('button', { name: 'Resolve Conflict', exact: true });
  await expect(resolveBtn).toBeVisible();
  await resolveBtn.click();

  const diffDialog = page.locator('#diff-dialog');
  await expect(diffDialog).toBeVisible();
  const applyMergedBtn = diffDialog.getByRole('button', { name: 'Apply Merged', exact: true });
  await expect(applyMergedBtn).toBeDisabled();
  await expect(diffDialog.locator('.diff-conflict-block')).toHaveCount(2);

  // Collapsed context expander opens middle lines cleanly
  const expandBtn = diffDialog.getByRole('button', { name: /Show \d+ unchanged lines/ });
  await expect(expandBtn).toBeVisible();
  await expandBtn.click();
  await expect(diffDialog).toContainText('Context 5');

  // Switch to Side By Side and verify light & dark appearance
  await diffDialog.getByRole('button', { name: 'Side By Side', exact: true }).click();
  await expect(diffDialog.locator('.diff-table-split')).toBeVisible();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: 'test-results/diff-split-light.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'test-results/diff-split-dark.png' });

  await diffDialog.getByRole('button', { name: 'Unified', exact: true }).click();
  await diffDialog.getByRole('button', { name: 'All Lines', exact: true }).click();
  await expect(diffDialog.getByRole('button', { name: 'All Lines', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Resolve Conflict 1 = Keep Mine, Conflict 2 = Keep Both
  const firstGroup = diffDialog.getByRole('group', { name: 'Conflict 1 Resolution' });
  const secondGroup = diffDialog.getByRole('group', { name: 'Conflict 2 Resolution' });
  await firstGroup.getByRole('button', { name: 'Keep Mine', exact: true }).click();
  await expect(applyMergedBtn).toBeDisabled();
  await secondGroup.getByRole('button', { name: 'Keep Both', exact: true }).click();
  await expect(applyMergedBtn).toBeEnabled();

  await applyMergedBtn.click();
  await expect(diffDialog).not.toBeVisible();
  await expect(resolveBtn).toBeHidden();

  const expectedMerged = baseLines
    .join('\n')
    .replace('Conflict A base', 'Conflict A mine')
    .replace('Conflict B base', 'Conflict B mine\nConflict B disk');
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(expectedMerged);
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\ConflictDoc.md'].content)).toBe(expectedMerged);

  // Trigger another conflict and verify Load Disk Version + narrow layout fit
  await page.locator('#markdown-source').fill('Local overwrite test');
  await page.evaluate(() => {
    window.testDesktop.files['C:\\ConflictDoc.md'] = {
      path: 'C:\\ConflictDoc.md',
      content: 'Fresh disk version',
      revision: 'conflict-rev-2',
    };
    window.dispatchEvent(new Event('focus'));
  });
  await expect(resolveBtn).toBeVisible();
  await resolveBtn.click();
  await expect(diffDialog).toBeVisible();

  await page.setViewportSize({ width: 720, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await diffDialog.getByRole('button', { name: 'Load Disk Version', exact: true }).click();
  await expect(diffDialog).not.toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('Fresh disk version');
});

test('pasting valid Markdown in Visual mode renders formatted blocks without backslash-escaping markers', async ({ page }) => {
  const visual = page.getByRole('textbox', { name: 'Visual Markdown Editor' });
  await visual.click();

  const fullMarkdown = [
    '# Guide Title',
    '',
    '**Bold** and *italic* and ~~struck~~ and ||spoiler||.',
    '',
    '- Bullet one',
    '- Bullet two',
    '',
    '> [!warning] Watch Out',
    '> Keep backups.',
    '',
    '| Name | Value |',
    '| --- | --- |',
    '| Alpha | Beta |',
    '',
    '```js',
    'const ok = true;',
    '```',
  ].join('\n');

  const dispatchPaste = async (text, html = '') => {
    await visual.evaluate((element, payload) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', payload.text);
      if (payload.html) dt.setData('text/html', payload.html);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, { text, html });
  };

  await dispatchPaste(fullMarkdown);
  await expect(page.locator('.tiptap h1')).toHaveText('Guide Title');
  await expect(page.locator('.tiptap strong')).toHaveText('Bold');
  await expect(page.locator('.tiptap em')).toHaveText('italic');
  await expect(page.locator('.tiptap [data-spoiler]')).toHaveText('spoiler');
  await expect(page.locator('.tiptap ul li')).toHaveCount(2);
  await expect(page.locator('.tiptap [data-callout="warning"]')).toContainText('Keep backups.');
  await expect(page.locator('.tiptap table td')).toHaveCount(2);
  await expect(page.locator('.tiptap pre code')).toHaveText('const ok = true;');

  // Atomic undo removes the entire pasted slice at once
  await visual.press('Control+z');
  await expect(page.locator('.tiptap h1')).toHaveCount(0);

  // Re-paste and confirm Source preserves markers without backslash escaping
  await dispatchPaste(fullMarkdown);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const sourceValue = await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(element => element.sourceField.value);
  expect(sourceValue).toContain('# Guide Title');
  expect(sourceValue).toContain('**Bold** and *italic* and ~~struck~~ and ||spoiler||.');
  expect(sourceValue).toContain('- Bullet one');
  expect(sourceValue).toContain('> [!warning] Watch Out');
  expect(sourceValue).not.toMatch(/\\#|\\\*|\\-|\\>|\\\|\\\|/);

  // Mid-heading inline paste keeps heading level and renders inline bold
  await setSource(page, '# My Title');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap h1').evaluate(el => {
    const textNode = el.firstChild;
    const range = document.createRange();
    range.setStart(textNode, 3);
    range.collapse(true);
    const sel = window.getSelection();
    el.closest('.tiptap').focus();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await dispatchPaste('**very** ');
  await expect(page.locator('.tiptap h1')).toHaveText('My very Title');
  await expect(page.locator('.tiptap h1 strong')).toHaveText('very');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('# My **very** Title');

  // VS Code style wrapper HTML + Markdown plain text still parses Markdown cleanly
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await visual.click();
  await dispatchPaste(
    '## From Editor\n\n*Formatted*',
    '<div style="color:#cccccc"><span style="color:#569cd6">## From Editor</span><br><br><span>*Formatted*</span></div>',
  );
  await expect(page.locator('.tiptap h2')).toHaveText('From Editor');
  await expect(page.locator('.tiptap em')).toHaveText('Formatted');
  await expect(page.locator('.tiptap h2 span')).toHaveCount(0);

  // Code block paste stays literal without turning into formatting
  await setSource(page, '```md\ncode\n```');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap pre').click();
  await dispatchPaste('**stay literal**');
  await expect(page.locator('.tiptap pre code')).toContainText('**stay literal**');
  await expect(page.locator('.tiptap pre strong')).toHaveCount(0);

  // Unsupported/unsafe HTML stays literal text without executing
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await visual.click();
  await dispatchPaste('<script>alert(1)</script>');
  await expect(page.locator('.tiptap p')).toHaveText('<script>alert(1)</script>');
  await expect(page.locator('.tiptap script')).toHaveCount(0);
});

test('externally deleted clean files can be closed, reviewed, recreated, and allow app exit', async ({ page }) => {
  await setSource(page, 'Clean doc');
  await saveDraft(page, 'C:\\GoneClean.md');

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Keep doc');
  await saveDraft(page, 'C:\\KeepMe.md');

  await page.getByRole('tab', { name: /GoneClean\.md/ }).click();
  await page.evaluate(() => {
    delete window.testDesktop.files['C:\\GoneClean.md'];
    window.dispatchEvent(new Event('focus'));
  });

  await expect(page.locator('#notice')).toContainText('Missing file');
  const reviewBtn = page.getByRole('button', { name: 'Review Missing File', exact: true });
  const closeMissingBtn = page.locator('#close-missing');
  const retryBtn = page.locator('#retry');
  await expect(reviewBtn).toBeVisible();
  await expect(closeMissingBtn).toBeVisible();
  await expect(retryBtn).toBeHidden();

  // Quitting while another tab is active succeeds without jumping to the missing clean tab.
  await page.getByRole('tab', { name: /KeepMe\.md/ }).click();
  await page.evaluate(() => window.testDesktop.emit('request-close'));
  await expect.poll(() => page.evaluate(() => window.testDesktop.closed)).toBe(true);
  await expect(page.getByRole('tab', { name: /KeepMe\.md/ })).toHaveAttribute('aria-selected', 'true');

  // Reviewing a missing clean file supports recreating it via Keep My Edits.
  await page.evaluate(() => { window.testDesktop.closed = false; });
  await page.getByRole('tab', { name: /GoneClean\.md/ }).click();
  await reviewBtn.click();
  const diffDialog = page.locator('#diff-dialog');
  await expect(diffDialog).toBeVisible();
  await expect(diffDialog).toContainText('File Missing On Disk');
  await expect(diffDialog.getByRole('button', { name: 'Close Tab', exact: true })).toBeVisible();
  await diffDialog.getByRole('button', { name: 'Keep My Edits', exact: true }).click();
  await expect(diffDialog).not.toBeVisible();
  await expect(page.locator('#notice')).toBeHidden();
  expect(await page.evaluate(() => window.testDesktop.files['C:\\GoneClean.md']?.content)).toBe('Clean doc');

  // Closing via tab close button removes the tab without recreating the deleted file.
  await page.evaluate(() => {
    delete window.testDesktop.files['C:\\GoneClean.md'];
    window.dispatchEvent(new Event('focus'));
  });
  await expect(closeMissingBtn).toBeVisible();
  const closeGoneClean = page.getByRole('button', { name: 'Close GoneClean.md', exact: true });
  await closeGoneClean.locator('..').hover();
  await closeGoneClean.click();
  await expect(page.getByRole('tab', { name: /GoneClean\.md/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\GoneClean.md'])).toBeUndefined();

  // Middle-click closes an externally deleted clean tab.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Middle close doc');
  await saveDraft(page, 'C:\\GoneMiddle.md');
  await page.evaluate(() => {
    delete window.testDesktop.files['C:\\GoneMiddle.md'];
    window.dispatchEvent(new Event('focus'));
  });
  await expect(closeMissingBtn).toBeVisible();
  await page.getByRole('tab', { name: /GoneMiddle\.md/ }).click({ button: 'middle' });
  await expect(page.getByRole('tab', { name: /GoneMiddle\.md/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\GoneMiddle.md'])).toBeUndefined();

  // Ctrl+W closes an externally deleted clean tab.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Ctrl+W close doc');
  await saveDraft(page, 'C:\\GoneCtrlW.md');
  await page.evaluate(() => {
    delete window.testDesktop.files['C:\\GoneCtrlW.md'];
    window.dispatchEvent(new Event('focus'));
  });
  await expect(closeMissingBtn).toBeVisible();
  await page.keyboard.press('Control+w');
  await expect(page.getByRole('tab', { name: /GoneCtrlW\.md/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\GoneCtrlW.md'])).toBeUndefined();

  // Notice Close Tab button on the last remaining tab replaces it with a fresh Untitled tab.
  await page.evaluate(() => {
    delete window.testDesktop.files['C:\\KeepMe.md'];
    window.dispatchEvent(new Event('focus'));
  });
  await expect(closeMissingBtn).toBeVisible();
  await closeMissingBtn.click();
  await expect(page.getByRole('tab', { name: /KeepMe\.md/ })).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.getByRole('tab', { name: /Untitled/ })).toBeVisible();
  expect(await page.evaluate(() => window.testDesktop.files['C:\\KeepMe.md'])).toBeUndefined();
});

test('externally deleted dirty files prompt before closing or quitting and recover cleanly', async ({ page }) => {
  await setSource(page, 'Initial text');
  await saveDraft(page, 'C:\\GoneDirty.md');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');

  await page.evaluate(() => {
    delete window.testDesktop.files['C:\\GoneDirty.md'];
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#close-missing')).toBeVisible();

  await page.locator('#markdown-source').fill('Unsaved local changes');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Other tab');

  // Quitting with an inactive dirty deleted file focuses that tab, keeps recovery, and stays open.
  await page.evaluate(() => window.testDesktop.emit('request-close'));
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.documents?.find(d => d.path === 'C:\\GoneDirty.md')?.content)).toBe('Unsaved local changes');
  expect(await page.evaluate(() => window.testDesktop.closed)).toBe(false);
  await expect(page.getByRole('tab', { name: /GoneDirty\.md/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#notice')).toBeVisible();

  // Closing the dirty deleted tab opens File Missing On Disk; Cancel keeps the tab and edits.
  const closeGoneDirty = page.getByRole('button', { name: 'Close GoneDirty.md', exact: true });
  await closeGoneDirty.locator('..').hover();
  await closeGoneDirty.click();
  const diffDialog = page.locator('#diff-dialog');
  await expect(diffDialog).toBeVisible();
  await expect(diffDialog).toContainText('File Missing On Disk');
  await expect(diffDialog.getByRole('button', { name: 'Keep My Edits', exact: true })).toBeVisible();
  await expect(diffDialog.getByRole('button', { name: 'Save As', exact: true })).toBeVisible();
  await expect(diffDialog.getByRole('button', { name: 'Close Without Saving', exact: true })).toBeVisible();
  await diffDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(diffDialog).not.toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource('Unsaved local changes');

  // Close Without Saving closes the tab without recreating the file and allows subsequent exit.
  await page.locator('#close-missing').click();
  await expect(diffDialog).toBeVisible();
  await diffDialog.getByRole('button', { name: 'Close Without Saving', exact: true }).click();
  await expect(diffDialog).not.toBeVisible();
  await expect(page.getByRole('tab', { name: /GoneDirty\.md/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\GoneDirty.md'])).toBeUndefined();

  await page.evaluate(() => window.testDesktop.emit('request-close'));
  await expect.poll(() => page.evaluate(() => window.testDesktop.closed)).toBe(true);

  // Closing a dirty deleted file before polling runs catches the missing file and can recreate it.
  await page.evaluate(() => { window.testDesktop.closed = false; });
  await setSource(page, 'Before delete');
  await saveDraft(page, 'C:\\PrePoll.md');
  await page.locator('#markdown-source').fill('Edited before polling');
  await page.evaluate(() => { delete window.testDesktop.files['C:\\PrePoll.md']; });
  const closePrePoll = page.getByRole('button', { name: 'Close PrePoll.md', exact: true });
  await closePrePoll.locator('..').hover();
  await closePrePoll.click();
  await expect(diffDialog).toBeVisible();
  await expect(diffDialog).toContainText('File Missing On Disk');
  await diffDialog.getByRole('button', { name: 'Keep My Edits', exact: true }).click();
  await expect(diffDialog).not.toBeVisible();
  await expect(page.getByRole('tab', { name: /PrePoll\.md/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.testDesktop.files['C:\\PrePoll.md']?.content)).toBe('Edited before polling');
});

test('contextmenu guard blocks UI chrome while allowing editable fields and selected text', async ({ page }) => {
  await setSource(page, 'Editable paragraph\n\n| Col 1 | Col 2 |\n| --- | --- |\n| Cell A | Cell B |');
  await page.evaluate(() => {
    window.__contextEvents = [];
    window.addEventListener('contextmenu', event => {
      window.__contextEvents.push({
        id: event.target?.id || '',
        tag: event.target?.tagName || '',
        defaultPrevented: event.defaultPrevented,
      });
      event.preventDefault();
    });
  });

  const lastContextPrevented = () => page.evaluate(() => window.__contextEvents.at(-1)?.defaultPrevented);

  // UI chrome suppresses native context menu.
  await page.locator('#save').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(true);
  await page.locator('#tabs').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(true);
  await page.locator('#format-toolbar').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(true);
  await page.locator('footer').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(true);
  await page.locator('#folder-sidebar .folder-sidebar-header').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(true);

  // Readonly preview blocks without selection and allows with selection.
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(page.locator('#bbcode-preview-output')).toHaveValue(/\S/);
  await page.locator('#bbcode-preview-output').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(true);
  await page.evaluate(() => {
    const out = document.querySelector('#bbcode-preview-output');
    out.focus();
    out.setSelectionRange(0, out.value.length);
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    out.dispatchEvent(ev);
  });
  expect(await lastContextPrevented()).toBe(false);
  await page.getByRole('button', { name: 'Close BBCode Preview', exact: true }).click();

  // Visual paragraph & table cell interior allow native context menu.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p').first().click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(false);
  await page.locator('.tiptap td').first().click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(false);

  // Hybrid active CodeMirror content allows native context menu.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-editor .hybrid-block').first().click();
  await page.locator('#hybrid-editor .cm-content').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(false);

  // Source textarea and Find input allow native context menu.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.locator('#markdown-source').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(false);
  await page.locator('#find-toggle').click();
  await page.locator('#find-input').click({ button: 'right' });
  expect(await lastContextPrevented()).toBe(false);
});

test('variable-length fenced code blocks work in Visual paste, input rules, BBCode preview, and Source outline', async ({ page }) => {
  const b3 = '\x60'.repeat(3);
  const b4 = '\x60'.repeat(4);
  const pastedBlock = [
    b4,
    'Code',
    `${b3}Code inside code${b3}`,
    `${b3}js`,
    'const x = 1;',
    b3,
    'More Code',
    b4,
  ].join('\n');

  const visual = page.getByRole('textbox', { name: 'Visual Markdown Editor' });
  await visual.click();
  await visual.evaluate((element, text) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, pastedBlock);

  await expect(page.locator('.tiptap pre code')).toContainText(`${b3}Code inside code${b3}`);
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(page.locator('#bbcode-preview-output')).toHaveValue(`[code]Code\n${b3}Code inside code${b3}\n${b3}js\nconst x = 1;\n${b3}\nMore Code[/code]`);
  await page.getByRole('button', { name: 'Close BBCode Preview', exact: true }).click();

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(pastedBlock);

  // Typing ```` + Space in Visual mode creates a code block and upgrades fence on inner triple backticks.
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await visual.click();
  await page.keyboard.insertText(`${b4} `);
  await expect(page.locator('.tiptap pre code')).toHaveCount(1);
  await page.keyboard.insertText(`Line\n${b3}Code inside code${b3}\nEnd`);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const typedSource = await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(element => element.sourceField.value);
  expect(typedSource).toBe(`${b4}\nLine\n${b3}Code inside code${b3}\nEnd\n${b4}`);

  // Document Outline in Source mode ignores # comments inside 4-backtick blocks and keeps later headings.
  await setSource(page, `${b4}\n${b3}Code inside code${b3}\n# Not a heading\n${b4}\n\n# Real Heading`);
  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#outline-docked-list .outline-item')).toHaveCount(1);
  await expect(page.locator('#outline-docked-list .outline-item')).toHaveText('Real Heading');
  await page.getByRole('button', { name: 'Hide Document Outline', exact: true }).click();
});

// ==> Section 9 - Properties Panel <==
const propertyRow = (panel, key) => panel.locator(`.property-row[data-path='${JSON.stringify([key])}']`);
const propertyKeys = panel => panel.locator('.property-key').evaluateAll(inputs => inputs.map(input => input.value));

test('the Properties panel edits front matter in Visual and stays out of documents without it', async ({ page }) => {
  const chunkRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('properties-panel')));
  const source = '---\ntitle: Hello\ntags: [alpha]\ndraft: false\n---\n\n# Body\n';
  const textarea = page.getByRole('textbox', { name: 'Markdown Source' });
  await setSource(page, '# Plain\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.properties-panel')).toHaveCount(0);
  expect(await chunkRequested()).toBe(false);

  await setSource(page, source);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const panel = page.locator('.properties-panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('.tiptap')).toHaveText('Body');
  await expect.poll(() => propertyKeys(panel)).toEqual(['title', 'tags', 'draft']);
  await expect(propertyRow(panel, 'title')).toHaveAttribute('data-type', 'text');
  await expect(propertyRow(panel, 'tags')).toHaveAttribute('data-type', 'list');
  await expect(propertyRow(panel, 'draft')).toHaveAttribute('data-type', 'checkbox');

  await panel.getByRole('textbox', { name: 'title Value' }).fill('Hello: World');
  await panel.getByRole('checkbox', { name: 'draft Value' }).check();
  const chips = panel.getByRole('textbox', { name: 'Add Value to tags' });
  await chips.fill('beta');
  await chips.press('Enter');
  await panel.getByRole('button', { name: 'Add Property', exact: true }).click();
  await panel.getByRole('textbox', { name: 'New Property Name' }).fill('rating');
  await panel.getByRole('textbox', { name: 'New Property Name' }).press('Enter');
  await expect(panel.getByRole('textbox', { name: 'rating Value' })).toBeFocused();
  await propertyRow(panel, 'rating').locator('.property-type').click();
  await page.getByRole('menuitemradio', { name: 'Number' }).click();
  await panel.getByRole('spinbutton', { name: 'rating Value' }).fill('4.5');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(textarea).toHaveSource('---\ntitle: "Hello: World"\ntags:\n  - alpha\n  - beta\ndraft: true\nrating: 4.5\n---\n\n# Body\n');

  // Removing goes through the row menu and can be undone.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await propertyRow(panel, 'tags').locator('.property-type').click();
  await page.getByRole('menuitem', { name: 'Remove Property' }).click();
  await expect.poll(() => propertyKeys(panel)).toEqual(['title', 'draft', 'rating']);
  await expect(panel.locator('.properties-status')).toHaveText('Removed “tags”.');
  await panel.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => propertyKeys(panel)).toEqual(['title', 'tags', 'draft', 'rating']);

  // Rename, then reorder with the keyboard.
  const key = panel.locator('.property-key').first();
  await key.fill('name');
  await key.press('Enter');
  await expect(panel.locator('.property-key').first()).toHaveValue('name');
  await panel.locator('.property-key').first().press('Alt+ArrowDown');
  await expect.poll(() => propertyKeys(panel)).toEqual(['tags', 'name', 'draft', 'rating']);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(textarea).toHaveSource('---\ntags:\n  - alpha\n  - beta\nname: "Hello: World"\ndraft: true\nrating: 4.5\n---\n\n# Body\n');
});

test('the Properties panel collapses, remembers its state and follows the setting', async ({ page }) => {
  await setSource(page, '---\na: 1\n---\nText\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const toggle = page.locator('.properties-panel .properties-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(page.locator('.properties-panel .properties-body')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.propertiesPanel)).toEqual({ behavior: 'remember', collapsed: true });
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#hybrid-editor > .properties-panel .properties-toggle')).toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.keyboard.press('Control+,');
  await page.locator('#settings-dialog').getByRole('radio', { name: 'Expanded', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.propertiesPanel?.behavior)).toBe('expanded');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

test('Hybrid slash command and Ctrl+; add properties to a document without front matter', async ({ page }) => {
  const textarea = page.getByRole('textbox', { name: 'Markdown Source' });
  await setSource(page, 'Intro\n');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .hybrid-block').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/propert');
  await page.locator('.hybrid-slash-menu').getByRole('menuitem', { name: 'Properties' }).click();
  const name = page.getByRole('textbox', { name: 'New Property Name' });
  await expect(name).toBeFocused();
  await name.fill('status');
  await name.press('Enter');
  await page.locator('.properties-panel').getByRole('textbox', { name: 'status Value' }).fill('draft');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(textarea).toHaveSource('---\nstatus: draft\n---\nIntro\n\n');

  await setSource(page, 'Other\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p').first().click();
  await page.keyboard.press('Control+;');
  await expect(page.getByRole('textbox', { name: 'New Property Name' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.properties-panel .property-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(textarea).toHaveSource('Other\n');
});

// ==> Section 10 - Source Line Delete & Quick Command Palette (F1) <==
test('Source mode Shift+Delete removes the current line while keeping trailing newlines', async ({ page }) => {
  await setSource(page, 'First line\nSecond line\nThird line\n');
  const textarea = page.getByRole('textbox', { name: 'Markdown Source' });
  await textarea.evaluate(element => {
    element.focus();
    element.sourceField.setSelectionRange(13, 13);
  });
  await textarea.press('Shift+Delete');
  await expect(textarea).toHaveSource('First line\nThird line\n');
  await textarea.press('Shift+Delete');
  await expect(textarea).toHaveSource('First line\n');
});

test('Quick Command Palette (F1) loads on demand and jumps headings, switches tabs, toggles modes/preview, and copies or exports BBCode', async ({ page }) => {
  const paletteRequested = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('command-palette')));
  expect(await paletteRequested()).toBe(false);

  await page.evaluate(() => {
    window.testDesktop.files['C:\\Guide.md'] = {
      path: 'C:\\Guide.md',
      content: '# Overview\n\nIntro\n\n## Install Steps\n\nStep text\n\n### Troubleshooting\n\nFix text\n',
      revision: '1',
    };
    window.testDesktop.files['C:\\Notes.md'] = {
      path: 'C:\\Notes.md',
      content: '# Notes Title\n\nSome notes\n',
      revision: '1',
    };
    window.testDesktop.openPaths = ['C:\\Guide.md', 'C:\\Notes.md'];
  });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Notes.md');
  await openViewMenu(page);
  await expect(page.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  expect(await paletteRequested()).toBe(false);

  // Open palette with F1 and switch to Guide.md tab.
  await page.locator('.tiptap p').click();
  await page.keyboard.press('F1');
  const palette = page.locator('#command-palette');
  await expect(palette).toBeVisible();
  expect(await paletteRequested()).toBe(true);
  const paletteBox = await palette.boundingBox();
  const viewport = page.viewportSize();
  expect(Math.abs((paletteBox.x + paletteBox.width / 2) - viewport.width / 2)).toBeLessThan(16);
  expect(Math.abs((paletteBox.y + paletteBox.height / 2) - viewport.height / 2)).toBeLessThan(16);

  const input = page.getByRole('combobox', { name: 'Filter Commands, Open Tabs, Or Headings' });
  await expect(input).toBeFocused();
  await input.fill('Guide');
  await expect(palette.locator('[role="option"]').first()).toContainText('Guide.md');
  await input.press('Enter');
  await expect(palette).toBeHidden();
  await expect(page.locator('.document-crumb-current')).toHaveAttribute('data-tooltip', 'C:\\Guide.md');

  // Jump to heading with # scope while Outline is Off (Visual -> Hybrid -> Source).
  await page.keyboard.press('F1');
  await expect(palette).toBeVisible();
  await input.fill('#trouble');
  await expect(palette.locator('[role="option"]')).toHaveCount(1);
  await expect(palette.locator('[role="option"]').first()).toContainText('Troubleshooting');
  await input.press('Enter');
  await expect(palette).toBeHidden();
  await expect.poll(async () => page.evaluate(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel?.anchorNode;
    return node?.closest?.('h1, h2, h3')?.textContent || null;
  })).toBe('Troubleshooting');

  // Switch to Hybrid mode via > scope in Command Palette.
  await page.keyboard.press('F1');
  await input.fill('>hybrid');
  await expect(palette.locator('[role="option"]').first()).toContainText('Switch to Hybrid Mode');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: 'Hybrid', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Jump to heading in Hybrid mode.
  await page.keyboard.press('F1');
  await input.fill('#install');
  await input.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown' })).toContainText('## Install Steps');

  // Switch to Source mode via palette and jump to heading in Source.
  await page.keyboard.press('F1');
  await input.fill('Source Mode');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: 'Source', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('F1');
  await input.fill('#trouble');
  await input.press('Enter');
  const sourceCaretLine = await page.getByRole('textbox', { name: 'Markdown Source' }).evaluate(ta => {
    return ta.sourceField.value.slice(0, ta.sourceField.selectionStart).split('\n').length;
  });
  expect(sourceCaretLine).toBe(9);

  // Toggle BBCode Preview pane via palette.
  await page.keyboard.press('F1');
  await input.fill('Toggle BBCode Preview');
  await input.press('Enter');
  await expect(page.locator('#bbcode-preview-pane')).toBeVisible();
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue(/\[size=6\]\[b\]Overview\[\/b\]\[\/size\]/);

  // Copy BBCode via palette.
  await page.evaluate(() => {
    window.__copiedBBCode = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async text => { window.__copiedBBCode = text; } },
    });
  });
  await page.keyboard.press('F1');
  await input.fill('Copy BBCode');
  await input.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__copiedBBCode)).toContain('[size=5][b]Install Steps[/b][/size]');
  await expect(page.locator('#save-status')).toHaveText('BBCode Copied');

  // Export BBCode via palette.
  await page.evaluate(() => { window.testDesktop.savePath = 'C:\\Guide.bbcode'; });
  await page.keyboard.press('F1');
  await input.fill('Export BBCode');
  await input.press('Enter');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Guide.bbcode']?.content || '')).toContain('[size=4][b]Troubleshooting[/b][/size]');
  await expect(page.locator('#save-status')).toHaveText('BBCode Exported');

  // Pressing F1 again or Escape closes palette and restores focus to the editor.
  await page.keyboard.press('F1');
  await expect(palette).toBeVisible();
  await page.keyboard.press('F1');
  await expect(palette).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toBeFocused();

  await page.keyboard.press('F1');
  await expect(palette).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toBeFocused();
});

test('wiki backlinks ([[Page]] and [[Page|Alias]]) render in Visual and Hybrid, preserve raw syntax, and export plain text with warning', async ({ page }) => {
  await setSource(page, 'See [[Folder/Mod_Guide]] and **[[Important_Page|Custom Alias]]** beside `[[Raw Code]]`.\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('#notice')).toBeHidden();

  const links = page.locator('.tiptap .wiki-link');
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveText('Folder/Mod_Guide');
  await expect(links.nth(0)).toHaveAttribute('title', 'Folder/Mod_Guide');
  await expect(links.nth(1)).toHaveText('Custom Alias');
  await expect(links.nth(1)).toHaveAttribute('title', 'Important_Page');
  await expect(page.locator('.tiptap code')).toHaveText('[[Raw Code]]');

  // Typing [[Target|Display Name]] triggers the Visual input rule cleanly without backslash-escaping underscores.
  await page.locator('.tiptap p').click();
  await page.locator('.tiptap').press('End');
  await page.locator('.tiptap').pressSequentially(' plus [[Typed_Page|Display Name]]!');
  await expect(links).toHaveCount(3);
  await expect(links.nth(2)).toHaveText('Display Name');

  // Hybrid renders inactive wiki links live while keeping raw delimiters on active lines.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#notice')).toBeHidden();
  await page.locator('.hybrid-block:not(.blank-block)').first().click();
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown' })).toContainText('[[Typed_Page|Display Name]]');

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(
    'See [[Folder/Mod_Guide]] and **[[Important_Page|Custom Alias]]** beside `[[Raw Code]]`. plus [[Typed_Page|Display Name]]!\n',
  );

  // Live BBCode preview converts display text cleanly and raises a non-blocking warning.
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue('See Folder/Mod_Guide and [b]Custom Alias[/b] beside [font=Courier New][[Raw Code]][/font]. plus Display Name!');
  await expect(page.locator('#bbcode-preview-notes')).toContainText('Wiki backlinks have no BBCode target');
});

test('list lint highlights only the offending item and MD041 empty-line placeholder stays horizontal', async ({ page }) => {
  await enableLinting(page, '- Parent ok\n  - Nested bad   \n- Sibling\n\n- [ ] Task ok\n- [x] Task bad   \n\nTrailing paragraph\n');
  await expect(page.locator('#lint-list .lint-code', { hasText: 'MD009' })).not.toHaveCount(0);

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap > ul.lint-block')).toHaveCount(0);
  await expect(page.locator('.tiptap li.lint-block')).toHaveCount(2);
  await expect(page.locator('.tiptap li.lint-block', { hasText: 'Nested bad' })).toHaveCount(1);
  await expect(page.locator('.tiptap li.lint-block', { hasText: 'Task bad' })).toHaveCount(1);
  await expect(page.locator('.tiptap li.lint-block', { hasText: 'Sibling' })).toHaveCount(0);
  await expect(page.locator('.tiptap li.lint-block', { hasText: 'Task ok' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-editor .hybrid-block', { hasText: 'Trailing paragraph' }).click();
  const listShell = page.locator('#hybrid-editor .hybrid-block.list-block').first();
  await expect(listShell).not.toHaveClass(/lint-(warning|error)/);
  await expect(page.locator('#hybrid-editor .hybrid-preview li.lint-block')).toHaveCount(2);

  // Blank first line followed by ## Heading with MD041 enabled keeps horizontal placeholder text.
  await page.keyboard.press('Control+,');
  const dialog = page.locator('#settings-dialog');
  await dialog.getByRole('tab', { name: 'Linting' }).click();
  await dialog.getByRole('checkbox', { name: 'Enable MD041' }).check();
  await page.keyboard.press('Escape');

  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Heading');
  const firstPara = page.locator('.tiptap > p').first();
  await firstPara.click();
  await expect(firstPara).toHaveClass(/is-empty-placeholder/);
  await expect(firstPara).toHaveClass(/lint-block/);
  const metrics = await firstPara.evaluate(el => {
    const before = getComputedStyle(el, '::before');
    const after = getComputedStyle(el, '::after');
    return {
      beforeWidth: parseFloat(before.width) || el.getBoundingClientRect().width,
      beforePos: before.position,
      afterWidth: after.width,
      afterPos: after.position,
    };
  });
  expect(metrics.beforeWidth).toBeGreaterThan(40);
  expect(metrics.beforePos).toBe('static');
  expect(metrics.afterWidth).toBe('2px');
  expect(metrics.afterPos).toBe('absolute');
  await page.screenshot({ path: 'test-results/placeholder-md041-lint.png' });
});

test('paste without formatting via Ctrl+Shift+V and Ctrl+Shift+Insert inserts plain text inside checkboxes and across modes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setSource(page, '- [ ] Task item');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const taskPara = page.locator('.tiptap ul[data-type=taskList] li p').first();
  await taskPara.click();
  await page.locator('.tiptap').press('End');

  await page.evaluate(() => navigator.clipboard.writeText('## Plain Title'));
  await page.keyboard.press('Control+Shift+v');
  await expect(page.locator('.tiptap h2')).toHaveCount(0);
  await expect(taskPara).toHaveText('Task itemPlain Title');

  await page.evaluate(() => navigator.clipboard.writeText(' **And Bold**'));
  await page.keyboard.press('Control+Shift+Insert');
  await expect(page.locator('.tiptap strong')).toHaveCount(0);
  await expect(taskPara).toHaveText('Task itemPlain Title And Bold');

  // Hybrid checkbox active line stays plain without inserting block heading formatting.
  await setSource(page, '- [ ] Item ');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .hybrid-block').first().click();
  await page.keyboard.press('End');
  await page.evaluate(() => navigator.clipboard.writeText('## Heading Strip'));
  await page.keyboard.press('Control+Shift+v');
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown' })).toContainText('- [ ] Item Heading Strip');

  // Source strips Markdown formatting cleanly too.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.locator('#markdown-source').fill('Prefix ');
  await page.locator('#markdown-source').focus();
  await page.locator('#markdown-source').press('End');
  await page.evaluate(() => navigator.clipboard.writeText('> [!note] **Callout Title**'));
  await page.keyboard.press('Control+Shift+Insert');
  await expect(page.locator('#markdown-source')).toHaveSource('Prefix Callout Title');
});

test('regex find and replace and quick-insert cheat sheet work across modes', async ({ page }) => {
  await setSource(page, 'item-10\n\nitem-205\n');
  await page.keyboard.press('Control+f');
  const findField = page.getByLabel('Find Text', { exact: true });
  const replaceField = page.getByLabel('Replace With', { exact: true });
  await expect(findField).toBeFocused();

  await findField.press('Alt+r');
  await expect(page.locator('#find-regex')).toHaveAttribute('aria-pressed', 'true');

  // Invalid regex reports clearly without crashing.
  await findField.fill('([');
  await expect(page.locator('#find-input')).toHaveClass(/find-input-error/);
  await expect(page.locator('#find-count')).toHaveText('Invalid Regex');

  // Cheat sheet inserts Find & Replace tokens cleanly.
  await page.locator('#find-regex-help').click();
  await expect(page.locator('#find-regex-sheet')).toBeVisible();
  await page.screenshot({ path: 'test-results/find-regex-sheet.png' });
  await findField.fill('(item)-(\\');
  await findField.press('End');
  // Click Digit token `\d`? Use token badge inside cheat sheet:
  await findField.fill('(item)-(');
  await page.locator('#find-regex-sheet button.find-regex-chip', { hasText: 'Digit' }).click();
  await page.locator('#find-regex-sheet button.find-regex-chip', { hasText: '1 or more' }).click();
  await expect(findField).toHaveValue('(item)-(\\d+');
  await findField.fill('(item)-(\\d+)');
  await expect(page.locator('#find-count')).toHaveText('1 / 2');

  // Clicking $1 in cheat sheet reveals Replace row and inserts capture token.
  await page.locator('#find-regex-sheet button.find-regex-chip', { hasText: 'Group 2' }).click();
  await expect(replaceField).toBeVisible();
  await expect(replaceField).toHaveValue('$2');
  await replaceField.fill('$2:$1');

  // Replace All in Source, Hybrid, and Visual.
  await page.getByRole('button', { name: 'Replace All', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('10:item\n\n205:item\n');

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await findField.fill('(\\d+):(\\w+)');
  await expect(page.locator('#find-count')).toHaveText('1 / 2');
  await replaceField.fill('$2#$1');
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(page.locator('.tiptap p').first()).toHaveText('item#10');
  await expect(page.locator('#find-count')).toHaveText('1 / 1');

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await findField.fill('(\\d+):(\\w+)');
  await expect(page.locator('#find-count')).toHaveText('1 / 1');
  await page.getByRole('button', { name: 'Replace All', exact: true }).click();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('item#10\n\nitem#205\n');
});

test('Regex cheat sheet persists state across reopen and reload while Esc closes Find and Replace', async ({ page }) => {
  await setSource(page, 'Alpha 123\n\nBeta 456\n');
  await page.keyboard.press('Control+f');
  await page.locator('#find-regex').click();
  await page.locator('#find-regex-help').click();
  await expect(page.locator('#find-regex-sheet')).toBeVisible();

  await page.locator('#find-regex').click();
  await expect(page.locator('#find-regex-sheet')).toBeHidden();
  await page.locator('#find-regex-help').click();
  await expect(page.locator('#find-regex-sheet')).toBeVisible();
  await page.locator('#find-regex-help').click();
  await page.locator('#find-regex').click();
  await expect(page.locator('#find-regex-sheet')).toBeVisible();

  await page.getByLabel('Find Text', { exact: true }).press('Escape');
  await expect(page.locator('#find-bar')).toBeHidden();

  await page.keyboard.press('Control+f');
  await expect(page.locator('#find-regex')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#find-regex-sheet')).toBeVisible();

  await expect.poll(() => page.evaluate(() => window.testDesktop.session.preferences.findRegexSheet)).toBe(true);
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await page.waitForSelector('[data-ready="true"]');
  await page.keyboard.press('Control+f');
  await expect(page.locator('#find-regex-sheet')).toBeHidden();
  await page.locator('#find-regex').click();
  await expect(page.locator('#find-regex-sheet')).toBeVisible();

  await page.locator('#find-regex-help').click();
  await expect(page.locator('#find-regex-sheet')).toBeHidden();
});

test('Keyboard Shortcuts Help opens from header icon and F1 palette and filters commands', async ({ page }) => {
  await page.getByRole('button', { name: 'Keyboard Shortcuts', exact: true }).click();
  const dialog = page.locator('#shortcuts-dialog');
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'test-results/shortcuts-dialog.png' });

  const search = dialog.getByLabel('Filter Keyboard Shortcuts', { exact: true });
  await search.fill('Plain Text');
  await expect(dialog.locator('.shortcuts-row')).toHaveCount(1);
  await expect(dialog.locator('.shortcuts-row')).toContainText('Paste Without Formatting (Plain Text)');
  await dialog.getByRole('button', { name: 'Close Keyboard Shortcuts', exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.keyboard.press('F1');
  const paletteSearch = page.getByLabel('Filter Commands, Open Tabs, Or Headings', { exact: true });
  await paletteSearch.fill('Keyboard Shortcuts');
  await paletteSearch.press('Enter');
  await expect(dialog).toBeVisible();
});

test('Online images auto-embed with no-referrer, plain paste stays text, and Retry reloads failed images', async ({ page }) => {
  let attempts = 0;
  const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://assets.example.test/retry-pic.png*', async route => {
    attempts++;
    if (attempts === 1) await route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' });
    else await route.fulfill({ status: 200, contentType: 'image/png', body: pngBytes });
  });

  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://assets.example.test/retry-pic.png');
    document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });

  const visualImg = page.locator('.tiptap img:not(.ProseMirror-separator)');
  await expect(visualImg).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect(visualImg).toHaveAttribute('data-broken', 'true');
  await visualImg.hover();
  const pill = page.locator('.image-pill');
  await expect(pill).toBeVisible();
  await expect(pill.locator('.image-pill-status')).toHaveText('Broken Image');
  const retryBtn = pill.getByRole('button', { name: 'Retry Image', exact: true });
  await expect(retryBtn).toBeVisible();
  await page.screenshot({ path: 'test-results/broken-image-retry.png' });

  await retryBtn.click();
  await expect(visualImg).not.toHaveAttribute('data-broken', 'true');
  await expect(pill.locator('.image-pill-status')).toHaveText('No Alt Text');

  // Ctrl+Shift+V keeps raw image URL as plain text instead of embedding.
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.evaluate(() => navigator.clipboard.writeText('https://assets.example.test/plain.png'));
  await page.keyboard.press('Control+Shift+v');
  await expect(page.locator('.tiptap img:not(.ProseMirror-separator)')).toHaveCount(1);
  await expect(page.locator('.tiptap p').last()).toContainText('https://assets.example.test/plain.png');

  // Hybrid image URL paste & broken image retry.
  attempts = 0;
  await setSource(page, 'Intro');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .hybrid-block').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ');
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://assets.example.test/retry-pic.png');
    document.querySelector('#hybrid-blocks .cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole('textbox', { name: 'Active Block Markdown' })).toContainText('![](https://assets.example.test/retry-pic.png)');
  await page.locator('#hybrid-blocks .cm-content').press('Escape');
  await expect(page.locator('.hybrid-preview img')).toHaveAttribute('data-broken', 'true');
  await page.getByRole('button', { name: 'Retry Image', exact: true }).click();
  await expect(page.locator('.hybrid-preview img')).not.toHaveAttribute('data-broken', 'true');
});

test('Toggle blocks support > creation, quote creation via quote mark, Shift+Enter tight headings, and BBCode preview', async ({ page }) => {
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();

  // > + Space creates Toggle block in Visual; Enter moves to body.
  await page.keyboard.type('> My Toggle');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Inside body');
  await expect(page.locator('.tiptap [data-toggle-block]')).toHaveCount(1);
  await expect(page.locator('.tiptap .toggle-summary')).toHaveText('My Toggle');
  await page.screenshot({ path: 'test-results/toggle-block-visual.png' });

  // Collapse and expand toggle via chevron button.
  const chevron = page.getByRole('button', { name: 'Toggle Section', exact: true });
  await chevron.click();
  await expect(chevron).toHaveAttribute('aria-expanded', 'false');
  await chevron.click();
  await expect(chevron).toHaveAttribute('aria-expanded', 'true');

  // Tight heading with Shift+Enter & " + Space for Quote.
  await page.locator('.tiptap .toggle-content p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# Heading Tight');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Tight text');
  await page.keyboard.press('Enter');
  await page.keyboard.type('" Quoted block');
  await expect(page.locator('.tiptap h1')).toHaveAttribute('data-tight-after', 'true');
  await expect(page.locator('.tiptap blockquote')).toContainText('Quoted block');

  // Nexus BBCode exports toggle title/body and single newline tight heading spacing.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const md = await page.locator('#markdown-source').evaluate(element => element.sourceField.value);
  expect(md).toContain('<details>\n<summary>My Toggle</summary>\n\nInside body\n\n</details>');
  expect(md).toContain('# Heading Tight\nTight text');
  expect(md).toContain('> Quoted block');

  // BBCode preview shows [spoiler][b]My Toggle[/b]\nInside body[/spoiler] and tight heading.
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  const bbPreview = page.locator('#bbcode-preview-output');
  await expect(bbPreview).toHaveValue(/\[spoiler\]\[b\]My Toggle\[\/b\]\nInside body\[\/spoiler\]/);
  await expect(bbPreview).toHaveValue(/\[size=6\]\[b\]Heading Tight\[\/b\]\[\/size\]\nTight text/);
});

test('closing active tab activates MRU tab and Settings Tab Close Button toggles On Hover vs Off', async ({ page }) => {
  await page.evaluate(() => {
    window.testDesktop.files['C:\\Alpha.md'] = { path: 'C:\\Alpha.md', content: '# Alpha', revision: '1' };
    window.testDesktop.files['C:\\Beta.md'] = { path: 'C:\\Beta.md', content: '# Beta', revision: '1' };
    window.testDesktop.files['C:\\Gamma.md'] = { path: 'C:\\Gamma.md', content: '# Gamma', revision: '1' };
    window.testDesktop.pendingPaths.push('C:\\Alpha.md', 'C:\\Beta.md', 'C:\\Gamma.md');
    window.testDesktop.emit('open-files');
  });
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(4);

  // Visit Alpha then Gamma so MRU fallback when closing Gamma is Alpha (not adjacent Beta).
  await page.getByRole('tab', { name: 'Alpha' }).click();
  await page.getByRole('tab', { name: 'Gamma' }).click();
  await page.getByRole('button', { name: 'Close Gamma.md', exact: true }).click();
  await expect(page.locator('#tabs .tab-group.active [role="tab"]')).toContainText('Alpha');

  // Default On Hover hides close button when unhovered and reveals on tab hover.
  await expect(page.locator('#tabs')).toHaveAttribute('data-tab-close', 'hover');
  const betaGroup = page.locator('#tabs .tab-group', { hasText: 'Beta' });
  const betaClose = page.getByRole('button', { name: 'Close Beta.md', exact: true });
  await page.mouse.move(10, 10);
  await expect(betaClose).toHaveCSS('opacity', '0');
  await betaGroup.hover();
  await expect(betaClose).toHaveCSS('opacity', '1');

  // Settings -> General -> Tab Close Button = Off removes close buttons cleanly while middle-click/Ctrl+W still work.
  await page.keyboard.press('Control+,');
  await page.locator('#settings-dialog').getByRole('radiogroup', { name: 'Tab Close Button' }).getByRole('radio', { name: 'Off', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#tabs')).toHaveAttribute('data-tab-close', 'off');
  await expect(page.locator('#tabs .close-tab')).toHaveCount(0);
});

test('per-file Disabled Linting Rules works from Lint panel RMB menu and Properties rule picker', async ({ page }) => {
  await enableLinting(page, '---\ntitle: RuleTest\n---\n\n# Heading\n\nTrailing spaces   \n\n#BadHeading\n');
  const md009Group = page.locator('#lint-list .lint-group', { hasText: 'MD009' });
  await expect(md009Group).toBeVisible();

  // Right-click MD009 in Lint panel and disable it for this file.
  await md009Group.locator('.lint-group-header').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Disable MD009 For This File', exact: true }).click();
  await expect(page.locator('#lint-list .lint-group', { hasText: 'MD009' })).toHaveCount(0);

  // Properties panel opens/renders chip MD009 and allows adding another rule via + Disable Rule….
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const chips = page.locator('.property-lint-disable-chips');
  await expect(chips).toContainText('MD009');
  await chips.locator('.property-lint-add-rule').click();
  const ruleMenu = page.locator('.lint-disable-menu');
  await expect(ruleMenu).toBeVisible();
  await ruleMenu.locator('.block-menu-filter').fill('MD018');
  await ruleMenu.getByRole('menuitem', { name: /MD018/ }).first().click();
  await expect(page.locator('#lint-list .lint-group', { hasText: 'MD018' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(/lintDisable: \[MD009, MD018\]/);

  // Removing chip re-enables MD009.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('button', { name: 'Enable MD009 For This File', exact: true }).click();
  await expect(page.locator('#lint-list .lint-group', { hasText: 'MD009' })).toBeVisible();
});

test('Combined Heading Toggle and Underline work across Visual, Hybrid, Source and Nexus/Steam exports', async ({ page }) => {
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();

  // Heading inside Toggle: create H2 then > + Space converts it to Heading Toggle.
  await page.keyboard.type('## Spoiler Section');
  await page.keyboard.press('Home');
  await page.keyboard.type('> ');
  await expect(page.locator('.tiptap [data-toggle-block] .toggle-summary h2')).toHaveText('Spoiler Section');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Plain ');
  await page.keyboard.press('Control+u');
  await page.keyboard.type('underlined');
  await expect(page.locator('.tiptap .toggle-content u')).toHaveText('underlined');

  // Verify Markdown serialization.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(/<details>\n<summary><h2>Spoiler Section<\/h2><\/summary>\n\nPlain <u>underlined<\/u>\n\n<\/details>/);

  // Verify Hybrid preview underline & heading rendering.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .cm-content').press('Escape');
  await expect(page.locator('.hybrid-preview summary h2')).toHaveText('Spoiler Section');
  await expect(page.locator('.hybrid-preview u')).toHaveText('underlined');

  // Verify Nexus and Steam BBCode exports.
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  const bbPreview = page.locator('#bbcode-preview-output');
  await expect(bbPreview).toHaveValue(/\[spoiler\]\[size=5\]\[b\]Spoiler Section\[\/b\]\[\/size\]\nPlain \[u\]underlined\[\/u\]\[\/spoiler\]/);
  await page.getByRole('button', { name: 'Close BBCode Preview', exact: true }).click();
  await page.getByRole('button', { name: 'Steam', exact: true }).click();
  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(bbPreview).toHaveValue(/\[spoiler\]\[h2\]Spoiler Section\[\/h2\]\nPlain \[u\]underlined\[\/u\]\[\/spoiler\]/);
});

test('Ctrl+Enter toggles tasks in block selection mode without dropping selection in Visual and Hybrid', async ({ page }) => {
  await setSource(page, '- [ ] Task alpha\n- [ ] Task beta\n');

  // Visual mode: Esc selects task item, Shift+ArrowDown extends, Ctrl+Enter checks both & keeps block selection active.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap ul[data-type="taskList"] li p', { hasText: 'Task alpha' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.tiptap ul[data-type="taskList"] li[data-checked="true"]')).toHaveCount(2);
  await expect(page.locator('.multi-block-bar')).toBeVisible();

  // Hybrid mode: Esc selects task item, Ctrl+Enter toggles checkbox while remaining in block selection mode.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .cm-content').press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('- [ ] Task alpha\n- [x] Task beta\n');
});

test('full outline always scrolls vertically in both docked and floating panels without horizontal wrap', async ({ page }) => {
  const headings = Array.from({ length: 40 }, (_, i) => `# Long Heading Title Number ${i + 1} With Extra Words\n\nParagraph ${i + 1}`).join('\n\n');
  await setSource(page, headings);

  await openViewMenu(page);
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  const dockedList = page.locator('#outline-docked-list');
  await expect(dockedList.locator('.outline-item')).toHaveCount(40);
  const dockedMetrics = await dockedList.evaluate(el => ({
    sw: el.scrollWidth,
    cw: el.clientWidth,
    sh: el.scrollHeight,
    ch: el.clientHeight,
  }));
  expect(dockedMetrics.sh).toBeGreaterThan(dockedMetrics.ch);
  expect(dockedMetrics.sw).toBeLessThanOrEqual(dockedMetrics.cw + 1);

  await openViewMenu(page);
  await page.getByRole('button', { name: 'Float', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('#outline-floating-rail').hover();
  const floatingList = page.locator('#outline-floating-list');
  await expect(floatingList).toBeVisible();
  const floatingMetrics = await floatingList.evaluate(el => ({
    sw: el.scrollWidth,
    cw: el.clientWidth,
    sh: el.scrollHeight,
    ch: el.clientHeight,
  }));
  expect(floatingMetrics.sh).toBeGreaterThan(floatingMetrics.ch);
  expect(floatingMetrics.sw).toBeLessThanOrEqual(floatingMetrics.cw + 1);
});

test('centered tight Shift+Enter headings survive Source-Visual-Save round trips and .mdbbcode MD022 lint', async ({ page }) => {
  const centeredTightDoc = [
    '<div style="text-align: center">',
    '',
    '## Header 2',
    '',
    '</div>',
    'First paragraph, tight spacing.',
    '',
    'Second paragraph, normal spacing.',
    '',
    '<div style="text-align: center">',
    '',
    '## Header 3',
    '',
    '</div>',
    '<div style="text-align: center">',
    '',
    'Centered tight body.',
    '',
    '</div>',
  ].join('\n');

  await setSource(page, centeredTightDoc);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap h2')).toHaveCount(2);
  await expect(page.locator('.tiptap h2').nth(0)).toHaveAttribute('data-tight-after', 'true');
  await expect(page.locator('.tiptap h2').nth(1)).toHaveAttribute('data-tight-after', 'true');

  // Even after an edit inside Visual + round-trip to Source, tight boundaries stay single-newline.
  await page.locator('.tiptap h2').nth(0).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Edited');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const savedSource = await page.locator('#markdown-source').evaluate(element => element.sourceField.value);
  expect(savedSource).toContain('## Header 2 Edited\n\n</div>\nFirst paragraph, tight spacing.');
  expect(savedSource).toContain('## Header 3\n\n</div>\n<div style="text-align: center">\n\nCentered tight body.');

  // Hybrid also marks centered tight heading blocks with data-tight-after.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#hybrid-blocks .hybrid-block[data-tight-after="true"]')).toHaveCount(2);
});

test('nested bullet lists inside task items render vertically with bullets and multi-checkbox conversion works cleanly', async ({ page }) => {
  // Case 1: converting top bullet with nested bullets into a task item keeps nested bullets & vertical stacking.
  await setSource(page, '- List\n  - List 1\n    - List 2\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p', { hasText: /^List$/ }).click();
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();

  const list1Li = page.locator('.tiptap li', { hasText: /^List 1/ }).first();
  const list2Li = page.locator('.tiptap li', { hasText: /^List 2$/ }).first();
  const layout1 = await list1Li.evaluate(el => {
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return { display: cs.display, listStyleType: cs.listStyleType, top: rect.top };
  });
  const layout2 = await list2Li.evaluate(el => {
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return { display: cs.display, listStyleType: cs.listStyleType, top: rect.top };
  });
  expect(layout1.display).toBe('list-item');
  expect(layout1.listStyleType).toBe('disc');
  expect(layout2.display).toBe('list-item');
  expect(layout2.top).toBeGreaterThan(layout1.top + 8);

  // Case 2: selecting two nested checkbox items and converting to bullet list renders real stacked bullets.
  await setSource(page, '- [ ] Paragraph 1\n- [ ] Paragraph 2\n  - [ ] Paragraph 2-1\n  - [ ] Paragraph 2-2\n- [ ] Paragraph 3\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p', { hasText: 'Paragraph 2-1' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');
  await page.keyboard.press('Control+/');
  await page.locator('.block-menu').getByRole('menuitem', { name: 'Bullet List', exact: true }).click();

  const p21 = page.locator('.tiptap ul:not([data-type="taskList"]) > li', { hasText: 'Paragraph 2-1' });
  const p22 = page.locator('.tiptap ul:not([data-type="taskList"]) > li', { hasText: 'Paragraph 2-2' });
  await expect(p21).toHaveCount(1);
  await expect(p22).toHaveCount(1);
  const p21Box = await p21.boundingBox();
  const p22Box = await p22.boundingBox();
  expect(p22Box.y).toBeGreaterThan(p21Box.y + 8);
  await expect(p21).toHaveCSS('display', 'list-item');
  await expect(p21).toHaveCSS('list-style-type', 'disc');
});

test('toggle header uses an enlarged icon chevron vertically centered on the heading line', async ({ page }) => {
  await setSource(page, '<details>\n<summary><h1>Heading One Toggle</h1></summary>\n\nBody text\n\n</details>');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const chevron = page.locator('.tiptap [data-toggle-block] > .toggle-chevron');
  const heading = page.locator('.tiptap [data-toggle-block] .toggle-summary > h1');
  const iconBox = await chevron.locator('.material-icon').boundingBox();
  const chevronBox = await chevron.boundingBox();
  const headingBox = await heading.boundingBox();
  expect(iconBox.width).toBeGreaterThanOrEqual(20);
  expect(iconBox.height).toBeGreaterThanOrEqual(20);
  const chevronCenterY = chevronBox.y + chevronBox.height / 2;
  const headingCenterY = headingBox.y + headingBox.height / 2;
  expect(Math.abs(chevronCenterY - headingCenterY)).toBeLessThanOrEqual(4);
});

test('tab hover close button overlays without changing tab width vs Off mode', async ({ page }) => {
  await page.evaluate(() => {
    window.testDesktop.files['C:\\LongDocumentTitle.md'] = { path: 'C:\\LongDocumentTitle.md', content: '# Long', revision: '1' };
    window.testDesktop.pendingPaths.push('C:\\LongDocumentTitle.md');
    window.testDesktop.emit('open-files');
  });
  const tabGroup = page.locator('#tabs .tab-group', { hasText: 'LongDocumentTitle' });
  await expect(tabGroup).toBeVisible();
  const idleWidth = await tabGroup.evaluate(el => el.offsetWidth);
  await tabGroup.hover();
  await expect(tabGroup.locator('.close-tab')).toHaveCSS('opacity', '1');
  const hoveredWidth = await tabGroup.evaluate(el => el.offsetWidth);
  expect(hoveredWidth).toBe(idleWidth);

  await page.keyboard.press('Control+,');
  await page.locator('#settings-dialog').getByRole('radiogroup', { name: 'Tab Close Button' }).getByRole('radio', { name: 'Off', exact: true }).click();
  await page.keyboard.press('Escape');
  const offWidth = await tabGroup.evaluate(el => el.offsetWidth);
  expect(Math.abs(idleWidth - offWidth)).toBeLessThanOrEqual(1);
});

test('Ctrl+D duplicates toggle once across Visual/Hybrid/Source, Windows path paste keeps \\--, and inline code has pill contrast', async ({ page }) => {
  await setSource(page, '<details>\n<summary>My Toggle</summary>\n\nInside toggle\n\n</details>\n');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap [data-toggle-block] summary').click();
  await page.keyboard.press('Control+d');
  await expect(page.locator('.tiptap [data-toggle-block]')).toHaveCount(2);

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(2);
  const hybridActive = page.getByRole('textbox', { name: 'Active Block Markdown', exact: true });
  await expect(hybridActive).toContainText('<summary>My Toggle</summary>');
  await hybridActive.press('Control+d');
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(3);

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const srcBefore = await page.getByLabel('Markdown Source', { exact: true }).evaluate(element => element.sourceField.value);
  expect(srcBefore.match(/<summary>My Toggle<\/summary>/g)?.length).toBe(3);

  // Pasting a Windows path with \-- into Visual keeps literal \-- instead of stripping backslash.
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'C:\\Users\\Fuzen\\Coding\\Apps\\Markdown BBCode\\-- Test Docs\\Sample.md');
    document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.tiptap')).toHaveText('C:\\Users\\Fuzen\\Coding\\Apps\\Markdown BBCode\\-- Test Docs\\Sample.md');

  // Inline code pill contrast while fenced pre code stays transparent.
  await setSource(page, 'Use `inline_var` here.\n\n```js\nconst a = 1;\n```');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const codeStyles = await page.evaluate(() => {
    const inline = getComputedStyle(document.querySelector('.tiptap p code'));
    const fenced = getComputedStyle(document.querySelector('.tiptap pre code'));
    return { inlineBg: inline.backgroundColor, inlineBorder: inline.borderTopWidth, fencedBg: fenced.backgroundColor };
  });
  expect(codeStyles.inlineBg).not.toBe('rgba(0, 0, 0, 0)');
  expect(parseFloat(codeStyles.inlineBorder)).toBeGreaterThanOrEqual(1);
  expect(codeStyles.fencedBg).toBe('rgba(0, 0, 0, 0)');
});

test('Find highlights all matches and regex groups across Visual and Source and centers active navigation', async ({ page }) => {
  const many = Array.from({ length: 45 }, (_, i) => `row-${String(i + 1).padStart(2, '0')} item`).join('\n\n');
  await setSource(page, many);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await page.getByRole('button', { name: 'Use Regular Expression', exact: true }).click();
  await page.getByLabel('Find Text', { exact: true }).fill('(row)-(\\d+)');
  await expect(page.locator('#find-groups .find-group-pill')).toHaveCount(2);
  await expect(page.locator('.tiptap .search-match-start')).toHaveCount(45);
  await expect(page.locator('.tiptap .search-match-active.search-match-start')).toHaveCount(1);
  await expect(page.locator('.tiptap .search-group-1')).toHaveCount(45);
  await expect(page.locator('.tiptap .search-group-2')).toHaveCount(45);

  await page.getByRole('button', { name: 'Previous Match', exact: true }).click();
  await expect(page.locator('#find-count')).toHaveText('45 / 45');
  const activeBox = await page.locator('.tiptap .search-match-active').first().boundingBox();
  const hostBox = await page.locator('#visual-editor').boundingBox();
  expect(activeBox.y).toBeGreaterThanOrEqual(hostBox.y);
  expect(activeBox.y + activeBox.height).toBeLessThanOrEqual(hostBox.y + hostBox.height + 2);

  // Source highlights the matches and groups it has drawn, and centers the active one.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.getByRole('button', { name: 'Previous Match', exact: true }).click();
  await expect(page.locator('#markdown-source .search-match-active.search-group-1')).toBeInViewport();
  await expect(page.locator('#markdown-source .search-match-active.search-group-2')).toBeInViewport();
  expect(await page.locator('#markdown-source .search-match-start').count()).toBeGreaterThan(5);
});

test('Ligatures support Aesthetic (default) and Replace (with Backspace revert) and exclude code', async ({ page }) => {
  await setSource(page, 'Arrow -> right and `keep -> raw`\n\n```\ncode != ligature\n```');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  // Aesthetic is active by default: renders glyph visually while raw Markdown stays ASCII.
  await expect(page.locator('.tiptap .ligature-glyph')).toHaveCount(1);
  await expect(page.locator('.tiptap .ligature-glyph')).toHaveAttribute('data-ligature', '→');

  // Moving caret inside `->` in Visual reveals raw ASCII characters.
  await page.locator('.tiptap p').first().click();
  await page.keyboard.press('Home');
  for (let step = 0; step < 7; step++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('.tiptap .ligature-glyph')).toHaveCount(0);
  await page.keyboard.press('End');
  await expect(page.locator('.tiptap .ligature-glyph')).toHaveCount(1);

  // Hybrid active and inactive blocks render Aesthetic ligatures while preserving raw Markdown.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.locator('#hybrid-blocks .ligature-glyph')).toHaveCount(1);
  await page.locator('#hybrid-blocks .cm-content').press('Home');
  for (let step = 0; step < 7; step++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#hybrid-blocks .ligature-glyph')).toHaveCount(0);
  await page.keyboard.press('End');
  await expect(page.locator('#hybrid-blocks .ligature-glyph')).toHaveCount(1);
  await page.locator('.hybrid-block:not(.blank-block)').nth(1).locator('.hybrid-preview').click();
  await expect(page.locator('.hybrid-preview .ligature-aesthetic')).toHaveCount(1);

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByLabel('Markdown Source', { exact: true })).toHaveSource('Arrow -> right and `keep -> raw`\n\n```\ncode != ligature\n```');

  // Switch to Replace in Settings > General, type <->, confirm ASCII -> unicode and Backspace reverts.
  await page.keyboard.press('Control+,');
  await page.locator('#settings-dialog').getByRole('radiogroup', { name: 'Ligatures' }).getByRole('radio', { name: 'Replace', exact: true }).click();
  await page.keyboard.press('Escape');

  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.locator('.tiptap').pressSequentially('Step <->');
  await expect(page.locator('.tiptap p')).toHaveText('Step ↔');
  await page.keyboard.press('Backspace');
  await expect(page.locator('.tiptap p')).toHaveText('Step <->');

  // Hybrid also applies Replace on active typing and Backspace reverts.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('#hybrid-blocks .cm-content').click();
  await page.keyboard.press('End');
  await page.locator('#hybrid-blocks .cm-content').pressSequentially(' !=');
  await expect(page.getByLabel('Active Block Markdown', { exact: true })).toContainText('≠');
  await page.keyboard.press('Backspace');
  await expect(page.getByLabel('Active Block Markdown', { exact: true })).toContainText('!=');
});

test('Align Right button toggles right alignment, switches cleanly with Center, and exports [right]', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await setSource(page, 'First paragraph\n\nSecond paragraph');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  const first = page.locator('.tiptap p').first();
  await first.click();
  await page.getByRole('button', { name: 'Align Right', exact: true }).click();
  await expect(page.locator('.tiptap div[style*="text-align: right"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Align Right', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Switching to Center swaps alignment without nesting right/center divs.
  await page.getByRole('button', { name: 'Center', exact: true }).click();
  await expect(page.locator('.tiptap div[style*="text-align: center"]')).toHaveCount(1);
  await expect(page.locator('.tiptap div[style*="text-align: right"]')).toHaveCount(0);

  // Switching back to Align Right swaps cleanly and exports [right] in Nexus preview.
  await page.getByRole('button', { name: 'Align Right', exact: true }).click();
  await expect(page.locator('.tiptap div[style*="text-align: right"]')).toHaveCount(1);
  await expect(page.locator('.tiptap div[style*="text-align: center"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Preview BBCode', exact: true }).click();
  await expect(page.getByLabel('Generated BBCode', { exact: true })).toHaveValue('[right]First paragraph[/right]\n\nSecond paragraph');
});

test('format filtering hides unsupported controls for Steam and Nexus, keeps Show All ephemeral, and keeps shortcuts active', async ({ page }) => {
  await setSource(page, '# Intro\n\n#### Deep Heading\n\nBody text\n');
  await saveDraft(page, 'C:\\Plain.md');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  await expect(page.locator('#target-classic')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#format-toolbar [data-format="callout"]')).toBeHidden();
  await expect(page.locator('#apply-color')).toBeHidden();
  await page.locator('#target-extended').click();
  await expect(page.locator('#format-toolbar [data-format="callout"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="underline"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="spoiler"]')).toBeHidden();
  await expect(page.locator('#font-menu')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session.formatMode)).toBe('extended');
  await page.locator('#format-show-all').click();
  await expect(page.locator('#format-toolbar [data-format="task"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="callout"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="center"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="right"]')).toBeVisible();
  await expect(page.locator('#apply-color')).toBeVisible();
  await expect(page.locator('#font-menu')).toBeVisible();

  // Steam format filters toolbar, heading dropdown, Bubble Bar, and Visual menus.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, '---\nbbcodeFormat: steam\n---\n\n# Intro\n\n#### Deep Heading\n\nSelectable words\n');
  await saveDraft(page, 'C:\\SteamGuide.md');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  const showAll = page.locator('#format-show-all');
  await expect(showAll).toBeVisible();
  await expect(showAll).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#format-toolbar [data-format="task"]')).toBeHidden();
  await expect(page.locator('#format-toolbar [data-format="callout"]')).toBeHidden();
  await expect(page.locator('#format-toolbar [data-format="center"]')).toBeHidden();
  await expect(page.locator('#format-toolbar [data-format="right"]')).toBeHidden();
  await expect(page.locator('#apply-color')).toBeHidden();
  await expect(page.locator('#font-menu')).toBeHidden();
  await expect(page.locator('#format-toolbar [data-format="image"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="code"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="spoiler"]')).toBeVisible();

  // Existing H4 remains readable in #heading while focused, then hides when moving to a paragraph.
  await page.locator('.tiptap h4').click();
  await expect(page.locator('#heading')).toHaveValue('4');
  await expect(page.locator('#heading option[value="4"]')).not.toHaveAttribute('hidden', '');
  await expect(page.locator('#heading option[value="5"]')).toHaveAttribute('hidden', '');
  await page.locator('.tiptap p').first().click();
  await expect(page.locator('#heading option[value="4"]')).toHaveAttribute('hidden', '');

  // Bubble Bar hides color controls and Steam-unsupported Turn Into items.
  await page.evaluate(() => {
    const p = document.querySelector('.tiptap p');
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, 10);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  const bubble = page.locator('.bubble-menu');
  await expect(bubble).toBeVisible();
  await expect(bubble.locator('[aria-label="Apply Color To Selection"]')).toBeHidden();
  await expect(bubble.locator('[aria-label="Inline Code"]')).toBeHidden();
  await expect(bubble.locator('.bubble-color-more')).toBeHidden();
  await bubble.locator('.bubble-turn-button').click();
  await expect(bubble.locator('.bubble-turn-menu')).toBeVisible();
  await expect(bubble.locator('.bubble-turn-menu').getByRole('menuitem', { name: 'Task List', exact: true })).toBeHidden();
  await expect(bubble.locator('.bubble-turn-menu').getByRole('menuitem', { name: 'Callout', exact: true })).toBeHidden();
  await expect(bubble.locator('.bubble-turn-menu').getByRole('menuitem', { name: 'Centered Block', exact: true })).toBeHidden();
  await expect(bubble.locator('.bubble-turn-menu').getByRole('menuitem', { name: 'Right-Aligned Block', exact: true })).toBeHidden();
  await expect(bubble.locator('.bubble-turn-menu').getByRole('menuitem', { name: 'Quote', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // Visual + Insert and Ctrl+/ Turn Into filter out Tasks, Callout, Center, Align Right (and callout promos).
  const blockMenu = page.getByRole('menu', { name: 'Block Actions' });
  await page.locator('.tiptap p').first().hover();
  await page.getByRole('button', { name: 'Insert Block After', exact: true }).click();
  await expect(blockMenu).toBeVisible();
  await expect(blockMenu.getByRole('menuitem', { name: 'Toggle', exact: true })).toBeVisible();
  await expect(blockMenu.getByRole('menuitem', { name: 'Image', exact: true })).toBeVisible();
  await expect(blockMenu.getByRole('menuitem', { name: 'Task List', exact: true })).toHaveCount(0);
  await expect(blockMenu.getByRole('menuitem', { name: 'Callout', exact: true })).toHaveCount(0);
  await expect(blockMenu.getByRole('menuitem', { name: 'Centered Block', exact: true })).toHaveCount(0);
  await blockMenu.locator('.block-menu-filter').fill('tip');
  await expect(blockMenu.locator('.callout-promo-item')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('.tiptap p').first().click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+/');
  await expect(blockMenu).toBeVisible();
  await expect(blockMenu.getByRole('menuitem', { name: 'Task List', exact: true })).toHaveCount(0);
  await expect(blockMenu.getByRole('menuitem', { name: 'Callout', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Visual Multi-Block Wrap In filters out Tasks and Callout.
  await page.locator('.tiptap h1').hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('.multi-block-bar .multi-wrap-button').click();
  await expect(page.locator('.multi-wrap-menu').getByRole('menuitem', { name: 'Task List', exact: true })).toBeHidden();
  await expect(page.locator('.multi-wrap-menu').getByRole('menuitem', { name: 'Callout', exact: true })).toBeHidden();
  await expect(page.locator('.multi-wrap-menu').getByRole('menuitem', { name: 'Toggle', exact: true })).toBeVisible();
  await page.locator('.multi-block-bar').getByRole('button', { name: 'Clear Block Selection', exact: true }).click();

  // Show All reveals all controls temporarily and resets on tab switch and format change.
  await showAll.click();
  await expect(showAll).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#format-toolbar [data-format="task"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="callout"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="center"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="right"]')).toBeVisible();
  await expect(page.locator('#apply-color')).toBeVisible();
  await expect(page.locator('#font-menu')).toBeVisible();

  await page.getByRole('tab', { name: 'Plain.md', exact: true }).click();
  await expect(showAll).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#target-extended')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('tab', { name: 'SteamGuide.md', exact: true }).click();
  await expect(showAll).toBeVisible();
  await expect(showAll).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#format-toolbar [data-format="task"]')).toBeHidden();

  // Switch to Nexus via Properties: H4-H6, Color, Font, Center, Align Right appear; Tasks & Callout stay hidden.
  await showAll.click();
  await expect(showAll).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'BBCode Format', exact: true }).getByRole('button', { name: 'Nexus', exact: true }).click();
  await expect(showAll).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#format-toolbar [data-format="center"]')).toBeVisible();
  await expect(page.locator('#format-toolbar [data-format="right"]')).toBeVisible();
  await expect(page.locator('#apply-color')).toBeVisible();
  await expect(page.locator('#font-menu')).toBeVisible();
  await expect(page.locator('#heading option[value="4"]')).not.toHaveAttribute('hidden', '');
  await expect(page.locator('#format-toolbar [data-format="task"]')).toBeHidden();
  await expect(page.locator('#format-toolbar [data-format="callout"]')).toBeHidden();

  // Shortcuts stay active even while controls are hidden (Ctrl+Alt+4 -> task list).
  await page.locator('.tiptap p').first().click();
  await page.keyboard.press('Control+Alt+4');
  await expect(page.locator('.tiptap ul[data-type="taskList"]')).toHaveCount(1);
});

test('Save As uses Markdown BBCode Documents label and puts the active extension first', async ({ page }) => {
  await setSource(page, '# Steam Guide\n');
  await saveDraft(page, 'C:\\Guide.mdbbcode');
  await page.evaluate(() => { window.testDesktop.savePath = null; });
  await page.getByRole('button', { name: 'Save As', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.lastSaveOptions?.filters?.[0]?.name)).toBe('Markdown BBCode Documents');
  const mdbbcodeFilters = await page.evaluate(() => window.testDesktop.lastSaveOptions.filters);
  expect(mdbbcodeFilters.some(filter => /legacy/i.test(filter.name))).toBe(false);
  expect(mdbbcodeFilters.map(filter => filter.extensions[0])).toEqual(['mdbbcode', 'md', 'txt']);

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Plain text notes');
  await page.evaluate(() => { window.testDesktop.savePath = 'C:\\Notes.txt'; });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean(window.testDesktop.files['C:\\Notes.txt']))).toBe(true);
  await page.evaluate(() => { window.testDesktop.savePath = null; });
  await page.getByRole('button', { name: 'Save As', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.lastSaveOptions?.filters?.[0]?.name)).toBe('Text Documents');

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, '# New Doc');
  await page.evaluate(() => { window.testDesktop.savePath = null; });
  await page.getByRole('button', { name: 'Save As', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.lastSaveOptions?.filters?.[0]?.name)).toBe('Markdown Documents');
});

test('empty open-files keeps undo state and window activation/dialog close drains missed pending paths', async ({ page }) => {
  await setSource(page, 'Initial line');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p').click();
  await page.keyboard.press('End');
  await page.locator('.tiptap').pressSequentially(' edited');
  await expect(page.locator('.tiptap p')).toHaveText('Initial line edited');

  // Empty open-files event must not reload the active editor or wipe Visual undo history.
  await page.evaluate(() => { window.testDesktop.emit('open-files'); });
  await page.waitForTimeout(100);
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap p')).toHaveText('Initial line');

  // Missed open-files event recovers immediately on window-focused activation.
  await page.evaluate(() => {
    window.testDesktop.files['C:\\QueuedFromExplorer.md'] = { path: 'C:\\QueuedFromExplorer.md', content: '# Opened Via Focus Drain', revision: '1' };
    window.testDesktop.pendingPaths.push('C:\\QueuedFromExplorer.md');
    window.testDesktop.emit('window-focused');
  });
  await expect(page.getByRole('tab', { name: 'QueuedFromExplorer.md', exact: true })).toBeVisible();
  await expect(page.locator('.tiptap h1')).toHaveText('Opened Via Focus Drain');

  // Pending paths arriving while a modal dialog is open wait safely and drain on dialog close.
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settings-dialog')).toBeVisible();
  await page.evaluate(() => {
    window.testDesktop.files['C:\\QueuedWhileModal.md'] = { path: 'C:\\QueuedWhileModal.md', content: '# Opened After Modal', revision: '1' };
    window.testDesktop.pendingPaths.push('C:\\QueuedWhileModal.md');
    window.testDesktop.emit('open-files');
  });
  await page.waitForTimeout(80);
  await expect(page.getByRole('tab', { name: 'QueuedWhileModal.md', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'QueuedWhileModal.md', exact: true })).toBeVisible();
});

test('MDBB-006: Visual mode disables spellcheck on links, wikilinks, inline code, code blocks, and raw inline HTML', async ({ page }) => {
  await setSource(page, [
    'Text with [external](https://example.com), [local](Sub/Guide.md), [[WikiPage]], `inlineCode`, and <kbd>Ctrl</kbd>.',
    '',
    '```js',
    'const x = 1;',
    '```',
    '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap')).toHaveAttribute('spellcheck', 'true');
  await expect(page.locator('.tiptap a[href="https://example.com"]')).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.tiptap a[href="Sub/Guide.md"]')).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.tiptap .wiki-link')).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.tiptap p code')).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.tiptap .raw-inline-html').first()).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.tiptap .raw-inline-html').nth(1)).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.tiptap pre')).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.tiptap pre code')).toHaveAttribute('spellcheck', 'false');
});

test('MDBB-013 & MDBB-014: toolbar, bubble bar, and dialog share 12 named swatches and user-saved colors with tooltips and removal', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await setSource(page, 'First Target\n\nSecond Target\n\nThird Target');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  // 1. Toolbar #choose-color opens swatch dropdown with named swatches & custom data-tooltip (no native title).
  await selectText(page, '.tiptap p:nth-child(1)', true);
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  const toolbarMenu = page.locator('#toolbar-color-menu');
  await expect(toolbarMenu).toBeVisible();
  const redSwatch = toolbarMenu.getByRole('button', { name: 'Red', exact: true });
  await expect(redSwatch).toHaveAttribute('data-tooltip', 'Red');
  await expect(redSwatch).not.toHaveAttribute('title', /.+/);
  await redSwatch.click();
  await expect(toolbarMenu).toBeHidden();
  await expect(page.locator('.tiptap p:nth-child(1) span')).toHaveCSS('color', 'rgb(220, 76, 76)');

  // 2. Save a custom color in the Text Color window -> appears there, toolbar dropdown, and Bubble Bar, and persists across reload.
  await selectText(page, '.tiptap p:nth-child(2)', true);
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await toolbarMenu.getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  const dialog = page.locator('.color-window');
  await expect(dialog).toBeVisible();
  await page.getByLabel('Hex Color', { exact: true }).fill('#2a6f97');
  await page.getByLabel('Swatch Name', { exact: true }).fill('Ocean');
  await page.getByRole('button', { name: 'Save Swatch', exact: true }).click();
  await expect(dialog.locator('.color-saved-grid .color-swatch[aria-label="Ocean"]')).toHaveAttribute('data-tooltip', 'Ocean');
  await expect(dialog.locator('.color-saved-grid .color-swatch[aria-label="Ocean"]')).toHaveAttribute('data-color', '#2a6f97');
  await page.getByRole('button', { name: 'Apply Color', exact: true }).click();
  await expect(page.locator('.tiptap p:nth-child(2) span')).toHaveCSS('color', 'rgb(42, 111, 151)');

  // Reload and confirm saved swatch persists across toolbar dropdown & Bubble Bar.
  await page.evaluate(() => localStorage.setItem('seedSession', JSON.stringify(window.testDesktop.session)));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#format-show-all')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#format-show-all').click();
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await expect(toolbarMenu.locator('.color-saved-grid .color-swatch[aria-label="Ocean"]')).toBeVisible();
  await page.keyboard.press('Escape');

  await selectText(page, '.tiptap p:nth-child(3)', true);
  const bubble = page.locator('.bubble-menu');
  await expect(bubble).toBeVisible();
  await bubble.getByRole('button', { name: 'Selection Color Options', exact: true }).click();
  const bubbleSaved = bubble.locator('.color-saved-grid .color-swatch[aria-label="Ocean"]');
  await expect(bubbleSaved).toHaveAttribute('data-tooltip', 'Ocean');
  await bubbleSaved.click();
  await expect(page.locator('.tiptap p:nth-child(3) span')).toHaveCSS('color', 'rgb(42, 111, 151)');

  // 3. Enforce 12-swatch limit there, then remove via right-click menu and hover remove button.
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await toolbarMenu.getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  for (let i = 1; i <= 11; i++) {
    await page.getByLabel('Hex Color', { exact: true }).fill(`#${(i * 17).toString(16).padStart(2, '0')}6688`);
    await page.getByLabel('Swatch Name', { exact: true }).fill(`Tone ${i}`);
    await page.getByRole('button', { name: 'Save Swatch', exact: true }).click();
  }
  await expect(dialog.locator('.color-saved-grid .color-swatch')).toHaveCount(12);
  await page.getByLabel('Hex Color', { exact: true }).fill('#aa5522');
  await page.getByLabel('Swatch Name', { exact: true }).fill('Overflow');
  await page.getByRole('button', { name: 'Save Swatch', exact: true }).click();
  await expect(page.locator('#color-error')).toContainText('Maximum 12');

  // Right-click Remove Saved Color shows over the window and removes swatch cleanly.
  await dialog.locator('.color-saved-grid .color-swatch[aria-label="Ocean"]').click({ button: 'right' });
  const removeItem = page.locator('.popup-menu').getByRole('menuitem', { name: 'Remove Saved Color', exact: true });
  await expect(removeItem).toBeVisible();
  await removeItem.click();
  await expect(dialog.locator('.color-saved-grid .color-swatch[aria-label="Ocean"]')).toHaveCount(0);
  await expect(dialog.locator('.color-saved-grid .color-swatch')).toHaveCount(11);

  // Hover remove × also deletes a saved swatch.
  await dialog.locator('.color-saved-item').first().hover();
  await dialog.locator('.color-saved-item .color-swatch-remove').first().click();
  await expect(dialog.locator('.color-saved-grid .color-swatch')).toHaveCount(10);
  await page.keyboard.press('Escape');
});

test('MDBB-012: Ctrl+/ opens searchable inline commands for Visual text selections and falls back to Turn Into otherwise', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await setSource(page, 'Apply inline formatting here\n\nSecond block\n\n```js\nconst codeText = 1;\n```');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  // Save a custom swatch so Ctrl+/ also indexes saved colors.
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.getByLabel('Hex Color', { exact: true }).fill('#2a6f97');
  await page.getByLabel('Swatch Name', { exact: true }).fill('Cerulean');
  await page.getByRole('button', { name: 'Save Swatch', exact: true }).click();
  await page.keyboard.press('Escape');

  // Select text in Visual and press Ctrl+/.
  await selectText(page, '.tiptap p:first-child', true);
  await expect(page.locator('.bubble-menu')).toBeVisible();
  await page.keyboard.press('Control+/');

  const menu = page.locator('.block-menu:not(.table-edge-menu)');
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('aria-label', 'Format Selection');
  await expect(page.locator('.bubble-menu')).toBeHidden();
  await expect(page.locator('.tiptap .block-menu-target')).toHaveCount(0);

  // Filter by color name -> applies Blue (#3d7be6) only to selected text.
  const filter = menu.locator('.block-menu-filter');
  await filter.fill('Blue');
  await expect(menu.getByRole('menuitem', { name: 'Blue', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Bold', exact: true })).toHaveCount(0);
  await filter.press('Enter');
  await expect(menu).toBeHidden();
  await expect(page.locator('.tiptap p').first().locator('span[style*="color"]')).toHaveCSS('color', 'rgb(61, 123, 230)');

  // Saved color & font searchable too.
  await selectText(page, '.tiptap p:first-child', true);
  await page.keyboard.press('Control+/');
  await menu.locator('.block-menu-filter').fill('Cerulean');
  await expect(menu.getByRole('menuitem', { name: 'Cerulean', exact: true })).toBeVisible();
  await menu.locator('.block-menu-filter').press('Enter');
  await expect(page.locator('.tiptap p').first().locator('span[style*="color"]')).toHaveCSS('color', 'rgb(42, 111, 151)');

  await selectText(page, '.tiptap p:first-child', true);
  await page.keyboard.press('Control+/');
  await menu.locator('.block-menu-filter').fill('Georgia');
  await menu.locator('.block-menu-filter').press('Enter');
  await expect(page.locator('.tiptap p').first().locator('span[style*="font-family"]')).toHaveCSS('font-family', 'Georgia');

  // Escape closes inline menu and keeps selection focused in Visual.
  await selectText(page, '.tiptap p:first-child', true);
  await page.keyboard.press('Control+/');
  await expect(menu).toHaveAttribute('aria-label', 'Format Selection');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.locator('.tiptap')).toBeFocused();

  // Collapsed caret -> block Turn Into; inside codeBlock -> block Turn Into.
  await page.locator('.tiptap p').nth(1).click();
  await page.keyboard.press('Control+/');
  await expect(menu.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await selectText(page, '.tiptap pre code', true);
  await page.keyboard.press('Control+/');
  await expect(menu.getByRole('menuitem', { name: 'Paragraph', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // Steam format hides Colors and Fonts from Ctrl+/ inline menu.
  await setSource(page, '---\nbbcodeFormat: steam\n---\n\nSteam words here');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await selectText(page, '.tiptap p:first-child', true);
  await page.keyboard.press('Control+/');
  await expect(menu).toHaveAttribute('aria-label', 'Format Selection');
  await expect(menu.getByRole('menuitem', { name: 'Bold', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Inline Code', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Blue', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Georgia', exact: true })).toHaveCount(0);
});

test('MDBB-017: Enter in nested bullet list with trailing whitespace never inserts literal &nbsp; across MD009 cleanup or mode switches', async ({ page }) => {
  await setSource(page, '- Parent \n  - Child 1 ');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const visual = page.locator('.tiptap');
  await visual.locator('li > ul > li > p', { hasText: 'Child 1' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');

  // Wait past lint debounce & MD009 auto-cleanup on departed Child 1 line.
  await page.waitForTimeout(700);
  await expect(visual).not.toContainText('&nbsp;');
  await expect(visual.locator('li > ul > li')).toHaveCount(2);

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const src = await page.locator('#markdown-source').evaluate(element => element.sourceField.value);
  expect(src).not.toContain('&nbsp;');

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(visual).not.toContainText('&nbsp;');
  await expect(visual.locator('li > ul > li')).toHaveCount(2);
});

test('MDBB-026: holding a dirty file-backed tab drag past external poll and autosave intervals stays active until drop', async ({ page }) => {
  await setSource(page, 'First body');
  await saveDraft(page, 'C:\\FirstTab.md');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Second body');
  await saveDraft(page, 'C:\\SecondTab.md');

  await page.locator('#tabs .tab-group .tab', { hasText: 'FirstTab.md' }).click();
  await page.locator('#markdown-source').fill('First body edited');
  await expect(page.locator('#tabs .tab-group .tab').first()).toHaveText('FirstTab.md •');

  const firstTab = page.locator('#tabs .tab-group').first();
  const secondTab = page.locator('#tabs .tab-group').nth(1);
  const firstBox = await firstTab.boundingBox();
  const secondBox = await secondTab.boundingBox();

  await page.mouse.move(firstBox.x + 18, firstBox.y + firstBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstBox.x + 28, firstBox.y + firstBox.height / 2, { steps: 3 });
  await expect(page.locator('#title-tabs-area')).toHaveClass(/reorder-dragging/);
  await expect(page.locator('.reorder-drag-ghost')).toBeVisible();

  // Hold in place past 750ms autosave flush AND >3000ms external poll interval.
  await page.waitForTimeout(3600);
  await expect(page.locator('#title-tabs-area')).toHaveClass(/reorder-dragging/);
  await expect(page.locator('.reorder-drag-ghost')).toBeVisible();

  await page.mouse.move(secondBox.x + secondBox.width - 10, secondBox.y + secondBox.height / 2, { steps: 5 });
  await page.mouse.up();

  await expect(page.locator('#title-tabs-area')).not.toHaveClass(/reorder-dragging/);
  await expect(page.locator('#tabs .tab-group .tab').first()).toHaveText('SecondTab.md');
  await expect(page.locator('#tabs .tab-group .tab').nth(1)).toHaveText('FirstTab.md');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\FirstTab.md'].content)).toBe('First body edited');
});

test('MDBB-007: single and multi-block Turn Into Code Block preserves raw Markdown/HTML in one code block across Visual and Hybrid', async ({ page }) => {
  const sample = '## Title **Bold**\n\nKeep me untouched\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n<div class="card">Raw</div>';
  await setSource(page, sample);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const visual = page.locator('.tiptap');

  // Single table -> Turn Into -> Code Block in Visual (previously disallowed on tables).
  await visual.locator('table td').first().click();
  await page.keyboard.press('Control+/');
  const menu = page.locator('.block-menu:not(.table-edge-menu)');
  await menu.getByRole('menuitem', { name: 'Code Block', exact: true }).click();
  await expect(visual.locator('pre code')).toHaveCount(1);
  await expect(visual.locator('pre code')).toContainText('| A | B |');
  await page.keyboard.press('Control+z');
  await expect(visual.locator('table')).toHaveCount(1);

  // Non-contiguous Ctrl+Click selection (Heading + HTML block) -> Turn Into -> Code Block combines into ONE code block.
  const heading = visual.locator('h2');
  await heading.hover();
  await page.locator('.block-handle').click();
  await page.keyboard.press('Escape');
  const htmlBlock = visual.locator('.html-block');
  await htmlBlock.hover();
  await page.locator('.block-handle').click({ modifiers: ['Control'] });
  await page.keyboard.press('Control+/');
  await menu.getByRole('menuitem', { name: 'Code Block', exact: true }).click();

  await expect(visual.locator('pre code')).toHaveCount(1);
  await expect(visual.locator('pre code')).toContainText('## Title **Bold**');
  await expect(visual.locator('pre code')).toContainText('<div class="card">Raw</div>');
  await expect(visual.locator('p', { hasText: 'Keep me untouched' })).toHaveCount(1);

  // Single undo restores both blocks cleanly.
  await page.keyboard.press('Control+z');
  await expect(visual.locator('h2')).toHaveText('Title Bold');
  await expect(visual.locator('.html-block')).toHaveCount(1);
  await expect(visual.locator('pre code')).toHaveCount(0);

  // Hybrid multi-block (Ctrl+Click) Turn Into -> Code Block merges into ONE code block with raw Markdown.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const hHeading = page.locator('#hybrid-blocks .hybrid-block').first();
  await hHeading.hover();
  await hHeading.locator('.block-handle').click();
  await page.keyboard.press('Escape');
  const hTable = page.locator('#hybrid-blocks .hybrid-block:has(table)');
  await hTable.hover();
  await hTable.locator('.block-handle').click({ modifiers: ['Control'] });
  await page.keyboard.press('Control+/');
  await page.locator('.block-dropdown-menu.hybrid-turn-menu').getByRole('menuitem', { name: 'Code Block', exact: true }).click();

  const codePreview = page.locator('#hybrid-blocks .hybrid-preview pre code');
  await expect(codePreview).toHaveCount(1);
  await expect(codePreview).toContainText('## Title **Bold**');
  await expect(codePreview).toContainText('| A | B |');
  await expect(page.locator('#hybrid-blocks .hybrid-block', { hasText: 'Keep me untouched' })).toHaveCount(1);

  await page.keyboard.press('Control+z');
  await expect(page.locator('#hybrid-blocks .hybrid-preview h2')).toHaveCount(1);
  await expect(page.locator('#hybrid-blocks .hybrid-preview table')).toHaveCount(1);
});

test('MDBB-011: #heading autocomplete, Ctrl+K #anchor, toggle auto-expand, and duplicate disambiguation work across modes', async ({ page }) => {
  const doc = [
    '# Setup',
    '',
    '## Details',
    '',
    '<details>',
    '<summary>Deep Notes</summary>',
    '',
    '### Hidden Target',
    '',
    'Nested content',
    '',
    '</details>',
    '',
    '# Fixes',
    '',
    '## Details',
    '',
    'Jump link line ',
  ].join('\n');

  await setSource(page, doc);

  // Mid-line # opens heading autocomplete; choosing Hidden Target inserts [Hidden Target](#hidden-target).
  const sourceField = page.locator('#markdown-source');
  await sourceField.click();
  await sourceField.evaluate(el => { el.sourceField.setSelectionRange(el.sourceField.length, el.sourceField.length); });
  await sourceField.type('#hid');
  const picker = page.locator('.file-link-picker');
  await expect(picker).toBeVisible();
  await expect(picker.locator('.file-link-item')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(sourceField).toHaveSource(/\[Hidden Target\]\(#hidden-target\)/);

  // Add duplicate anchor link and non-matching line-start # check.
  await sourceField.type(' and ');
  await sourceField.type('@#details');
  await expect(picker).toBeVisible();
  await expect(picker.locator('.file-link-item')).toHaveCount(2);
  await page.keyboard.press('Enter');
  await expect(sourceField).toHaveSource(/\[Details\]\(#details\)/);

  // Ctrl+K accepts #anchor in Visual mode.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const visual = page.locator('.tiptap');
  await expect(visual.locator('a[data-anchor-link="true"]')).toHaveCount(2);

  // Ctrl+Click on [Hidden Target](#hidden-target) auto-expands the closed toggle and focuses the heading!
  const closedToggle = visual.locator('.toggle-block[data-open="false"]');
  await expect(closedToggle).toHaveCount(1);
  await visual.locator('a[href="#hidden-target"]').click({ modifiers: ['Control'] });
  await expect(visual.locator('.toggle-block[data-open="true"]')).toHaveCount(1);

  // Ctrl+Click on duplicate [Details](#details) opens the disambiguation popup menu and jumps on choice.
  await visual.locator('a[href="#details"]').click({ modifiers: ['Control'] });
  const disambigMenu = page.locator('.popup-menu.heading-disambig-menu');
  await expect(disambigMenu).toBeVisible();
  await expect(disambigMenu.locator('[role="menuitem"]')).toHaveCount(2);
  await disambigMenu.locator('[role="menuitem"]').nth(1).click();
  await expect(disambigMenu).toBeHidden();
});

test('MDBB-005: lazy syntax highlighting colors JS and BBCode code blocks in Visual and Hybrid while leaving plain blocks unstyled', async ({ page }) => {
  const highlighterLoaded = () => page.evaluate(() =>
    performance.getEntriesByType('resource').some(entry => /\/code-highlight(?:\.js|-(?!loader\.js)[^/]+\.js)(?:\?|$)/.test(entry.name)));

  // No code blocks on open -> lazy chunk stays unloaded at startup.
  await setSource(page, '# Intro\n\nJust text');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  expect(await highlighterLoaded()).toBe(false);

  const md = [
    '```javascript',
    'const x = 42; // answer',
    '```',
    '',
    '```bbcode',
    '[b]Bold[/b] [url=https://a.b]Link[/url]',
    '```',
    '',
    '```',
    'plain unlabeled code',
    '```',
  ].join('\n');

  await setSource(page, md);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const visual = page.locator('.tiptap');
  await expect(visual.locator('pre').first().locator('.tok-keyword', { hasText: 'const' })).toBeVisible();
  expect(await highlighterLoaded()).toBe(true);
  await expect(visual.locator('pre').first().locator('.tok-number', { hasText: '42' })).toBeVisible();
  await expect(visual.locator('pre').nth(1).locator('.tok-tag', { hasText: 'b' }).first()).toBeVisible();
  await expect(visual.locator('pre').nth(1).locator('.tok-attr', { hasText: 'https://a.b' })).toBeVisible();
  await expect(visual.locator('pre').nth(2).locator('[class*="tok-"]')).toHaveCount(0);

  // Switch to Hybrid: block 0 starts active in CodeMirror (showing tokens), while BBCode/plain siblings show previews.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const previews = page.locator('#hybrid-blocks .hybrid-block:not(.blank-block) .hybrid-preview');
  await expect(page.locator('#hybrid-blocks .hybrid-source .tok-keyword', { hasText: 'const' })).toBeVisible();
  await expect(previews.nth(0).locator('pre .tok-tag', { hasText: 'b' }).first()).toBeVisible();
  await expect(previews.nth(1).locator('pre [class*="tok-"]')).toHaveCount(0);

  // Move focus to the plain block so the JS block becomes an inactive highlighted preview too.
  await previews.nth(1).click();
  await expect(previews.first().locator('pre .tok-keyword', { hasText: 'const' })).toBeVisible();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(md);
});

test('MDBB-004: undo and redo survive tab switches, Source programmatic edits, and Visual <-> Hybrid <-> Source mode switches', async ({ page }) => {
  // Tab A starts in Visual mode with edits.
  await setSource(page, 'Tab A initial');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' edited');
  await expect.poll(() => savedContent(page)).toBe('Tab A initial edited');

  // Switch to Tab B and edit independently in Source mode (including programmatic Ctrl+D).
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const sourceField = page.locator('#markdown-source');
  await sourceField.fill('Tab B line');
  await page.keyboard.press('Control+d');
  await expect(sourceField).toHaveSource('Tab B line\nTab B line');

  // Switch back to Tab A (still Visual): Ctrl+Z undoes Tab A edit without affecting Tab B, Ctrl+Y redoes it!
  await page.locator('#tabs .tab-group .tab').first().click();
  await expect(page.locator('.tiptap')).toContainText('Tab A initial edited');
  await page.keyboard.press('Control+z');
  await expect.poll(() => savedContent(page)).toBe('Tab A initial');
  await page.keyboard.press('Control+y');
  await expect.poll(() => savedContent(page)).toBe('Tab A initial edited');

  // Cross-mode: switch Tab A Visual -> Source -> Ctrl+Z undoes Visual edit; 2nd Ctrl+Z undoes initial fill; 3rd Ctrl+Z stays empty without leaking Tab B; switch -> Hybrid -> Ctrl+Y twice redoes both steps!
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(sourceField).toHaveSource('Tab A initial edited');
  await page.keyboard.press('Control+z');
  await expect(sourceField).toHaveSource('Tab A initial');
  await page.keyboard.press('Control+z');
  await expect(sourceField).toHaveSource('');
  // Pressing Ctrl+Z when Source undo stack is empty never leaks Tab B's text.
  await page.keyboard.press('Control+z');
  await expect(sourceField).toHaveSource('');

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.keyboard.press('Control+y');
  await expect(page.locator('#hybrid-blocks')).toContainText('Tab A initial');
  await page.keyboard.press('Control+y');
  await expect(page.locator('#hybrid-blocks')).toContainText('Tab A initial edited');

  // Switch back to Tab B (Source) -> Ctrl+Z undoes duplicate line, leaving single 'Tab B line'.
  await page.locator('#tabs .tab-group .tab').nth(1).click();
  await expect(sourceField).toHaveSource('Tab B line\nTab B line');
  await page.keyboard.press('Control+z');
  await expect(sourceField).toHaveSource('Tab B line');

  // Undo history stays in memory only and is never written to session.json.
  const sessionHasUndo = await page.evaluate(() => JSON.stringify(window.testDesktop.session || {}).includes('undoStack'));
  expect(sessionHasUndo).toBe(false);
});

test('MDBB-030: signed-URL retry preserves query params, Rust proxy rescues hotlink failures, extensionless CDN URLs auto-embed, and Hybrid image pill edits/deletes', async ({ page }) => {
  const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const pngBase64 = pngBytes.toString('base64');
  const seenUrls = [];
  let allowSigned = false;
  await page.route('https://signed.example.test/**', async route => {
    seenUrls.push(route.request().url());
    if (!allowSigned) await route.fulfill({ status: 403, contentType: 'text/plain', body: 'expired' });
    else await route.fulfill({ status: 200, contentType: 'image/png', body: pngBytes });
  });
  await page.route('https://hotlink.example.test/**', route => route.fulfill({ status: 403, contentType: 'text/plain', body: 'hotlink blocked' }));
  await page.route('https://images.steamusercontent.com/ugc/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: pngBytes }));

  // 1) Signed URL retry never appends _mbb_retry and keeps exact signature query params.
  const signedUrl = 'https://signed.example.test/media/photo.png?sig=abc123&expires=999';
  await setSource(page, `![Signed](${signedUrl})`);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const img = page.locator('.tiptap img:not(.ProseMirror-separator)');
  await expect(img).toHaveAttribute('data-broken', 'true');
  allowSigned = true;
  await img.hover();
  const pill = page.locator('.image-pill').first();
  await pill.getByRole('button', { name: 'Retry Image', exact: true }).click();
  await expect(img).not.toHaveAttribute('data-broken', 'true');
  expect(seenUrls.every(url => !url.includes('_mbb_retry'))).toBe(true);
  expect(seenUrls.some(url => url === signedUrl)).toBe(true);

  // 2) Hotlink-blocked image falls back to Rust fetch_remote_image proxy while keeping the original https:// Markdown untouched.
  const blockedUrl = 'https://hotlink.example.test/secret/banner.png';
  await page.evaluate(b64 => {
    window.testDesktop.fetchRemoteImage = async () => ({ mime: 'image/png', dataBase64: b64 });
  }, pngBase64);
  await setSource(page, `![Blocked](${blockedUrl})`);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const proxiedImg = page.locator('.tiptap img:not(.ProseMirror-separator)');
  await expect(proxiedImg).not.toHaveAttribute('data-broken', 'true');
  await expect(proxiedImg).toHaveAttribute('src', /^blob:|^data:/);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(`![Blocked](${blockedUrl})`);

  // 3) Extensionless Steam UGC CDN URL auto-embeds on empty-selection paste in Visual.
  const ugcUrl = 'https://images.steamusercontent.com/ugc/2484385094933417632/4215D3C2B049A0522A9E/';
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.evaluate(url => {
    const dt = new DataTransfer();
    dt.setData('text/plain', url);
    document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, ugcUrl);
  await expect(page.locator(`.tiptap img[src="${ugcUrl}"]`)).toBeVisible();

  // 4) Hybrid image pill Edit & Delete update raw Markdown cleanly in one undo step.
  await setSource(page, 'Intro\n\n![OldAlt](https://images.steamusercontent.com/ugc/2484385094933417632/4215D3C2B049A0522A9E/)');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const hybridImg = page.locator('#hybrid-blocks .hybrid-preview img');
  await hybridImg.hover();
  const hybridPill = page.locator('.hybrid-image-pill');
  await expect(hybridPill).toBeVisible();
  await hybridPill.getByRole('button', { name: 'Edit Image', exact: true }).click();
  const dialog = page.locator('#image-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Alt Text', { exact: true }).fill('NewAlt');
  await dialog.getByRole('button', { name: 'Save Image', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.documents?.[0]?.content)).toContain('![NewAlt](https://images.steamusercontent.com/ugc/2484385094933417632/4215D3C2B049A0522A9E/)');

  await hybridImg.hover();
  await expect(hybridPill).toBeVisible();
  await hybridPill.getByRole('button', { name: 'Delete Image', exact: true }).click();
  await expect(page.locator('#hybrid-blocks .hybrid-preview img')).toHaveCount(0);
});

test('MDBB-001: 270 KB Markdown file loads and edits cleanly across Source, Visual, and lazy-hydrated Hybrid modes', async ({ page }) => {
  const unit = '## Entry Heading -> Detail\n\nBody paragraph with **bold** and [Link](https://example.com) plus `code` and arrows -> !=.\n\n- Bullet item\n\n';
  const hugeDoc = '# Huge Document\n\n' + Array.from({ length: Math.ceil(270_000 / unit.length) }, (_, idx) => `<!-- b${idx} -->\n\n${unit}`).join('');
  expect(hugeDoc.length).toBeGreaterThan(270_000);

  await page.evaluate(content => {
    window.testDesktop.files['C:\\Huge.md'] = { path: 'C:\\Huge.md', content, revision: '1' };
    window.testDesktop.pendingPaths.push('C:\\Huge.md');
    window.testDesktop.emit('open-files');
  }, hugeDoc);
  await expect(page.locator('.tab', { hasText: 'Huge.md' })).toBeVisible();

  // Visual: loads cleanly and marks tab dirty immediately while typing on 270 KB doc, settling on capture.
  const h1 = page.locator('.tiptap h1').first();
  await expect(h1).toHaveText('Huge Document');
  await h1.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Visual');
  await expect(page.locator('.tab', { hasText: 'Huge.md' })).toContainText('•');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.documents?.at(-1)?.content?.startsWith('# Huge Document Visual'))).toBe(true);

  // Source: edit near start and verify undo/dirty state stays responsive.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const sourceField = page.locator('#markdown-source');
  await expect(sourceField).toBeVisible();
  await sourceField.click();
  await sourceField.evaluate(el => { el.sourceField.setSelectionRange(22, 22); });
  await page.keyboard.type(' Source');
  await expect(sourceField).toHaveSource(/^# Huge Document Visual Source\n/);
  await page.keyboard.press('Control+z');
  await expect(sourceField).toHaveSource(/^# Huge Document Visual\n/);

  // Hybrid: mounts with off-screen lazy preview placeholders and hydrates approaching blocks on scroll.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const lazyPreviews = page.locator('#hybrid-blocks .hybrid-preview[data-lazy-preview="true"]');
  const initialLazyCount = await lazyPreviews.count();
  expect(initialLazyCount).toBeGreaterThan(50);

  // Scrolling down hydrates blocks near the new viewport position.
  await page.locator('#hybrid-editor').evaluate(el => { el.scrollTop = Math.round(el.scrollHeight * 0.5); });
  await expect.poll(async () => page.locator('#hybrid-blocks .hybrid-preview[data-lazy-preview="true"]').count()).toBeLessThan(initialLazyCount);
});

test('MDBB-044: Toggle Line Numbers works across Source, Hybrid, and Visual modes with front-matter offsets, soft-wrap sync, and persistence', async ({ page }) => {
  const longLine = 'Wrapped line content '.repeat(14).trim();
  const doc = [
    '---',
    'title: Line Demo',
    '---',
    '',
    '# Title',
    '',
    longLine,
    '',
    'Line A',
    'Line B',
    '',
    '- Bullet 1',
    '- [ ] Task 1',
  ].join('\n');

  await openViewMenu(page);
  const toggle = page.locator('#line-numbers-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveAttribute('data-tooltip', 'Show Line Numbers');
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-line-numbers', 'off');
  await expect(page.locator('.hybrid-line-number, .cm-lineNumbers, .visual-line-num')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await setSource(page, doc);

  // Turn on via View popover toggle.
  await openViewMenu(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveAttribute('data-tooltip', 'Hide Line Numbers');
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-line-numbers', 'on');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lineNumbers)).toBe(true);

  // Source mode: exact 1-based physical lines, soft wrap does not add extra numbers.
  const rows = page.locator('#source-editor-wrap .cm-lineNumbers .cm-gutterElement').filter({ visible: true });
  await expect(rows).toHaveCount(13);
  await expect(rows.nth(0)).toHaveText('1');
  await expect(rows.nth(4)).toHaveText('5');
  await expect(rows.nth(12)).toHaveText('13');
  const wrappedBox = await rows.nth(6).boundingBox();
  const afterWrappedBox = await rows.nth(7).boundingBox();
  expect(wrappedBox.height).toBeGreaterThan(30);
  expect(afterWrappedBox.y).toBeGreaterThanOrEqual(wrappedBox.y + wrappedBox.height - 1);

  // Verify Page and Full widths keep source numbers visible without clipping.
  const sourceNumPage = await rows.nth(4).boundingBox();
  expect(sourceNumPage.x).toBeGreaterThanOrEqual(0);
  await openViewMenu(page);
  await page.locator('#viewport-full').click();
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-viewport', 'full');
  const sourceNumFull = await rows.nth(4).boundingBox();
  expect(sourceNumFull.x).toBeGreaterThanOrEqual(0);
  await page.locator('#viewport-page').click();
  await page.keyboard.press('Escape');

  // Settings > General reflects the toggle cleanly.
  await page.keyboard.press('Control+,');
  const settingsDialog = page.locator('#settings-dialog');
  await expect(settingsDialog.getByRole('switch', { name: 'Line Numbers' })).toBeChecked();
  await page.keyboard.press('Escape');

  // Hybrid mode: inactive previews show front-matter-offset block start lines; active block uses CM6 offset lineNumbers().
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const hybridNumbers = page.locator('#hybrid-blocks .hybrid-line-number');
  await expect.poll(() => hybridNumbers.allTextContents()).toEqual(['5', '7', '9', '12']);
  const firstInactiveBlock = page.locator('#hybrid-blocks .hybrid-block:not(.blank-block):not(.active)').first();
  const firstInactiveNum = await firstInactiveBlock.locator('.hybrid-line-number').boundingBox();
  const firstInactiveRect = await firstInactiveBlock.boundingBox();
  expect(firstInactiveNum.x + firstInactiveNum.width).toBeLessThan(firstInactiveRect.x);

  // Activating the multi-line paragraph (lines 9-10) shows CM6 gutter numbers 9 and 10; adding a newline shifts line 12 -> 13 live.
  await page.locator('#hybrid-blocks .hybrid-preview', { hasText: 'Line A' }).click();
  const cmNumbers = page.locator('.hybrid-source .cm-lineNumbers .cm-gutterElement');
  await expect.poll(() => cmNumbers.evaluateAll(els => els.filter(el => el.getBoundingClientRect().height > 0).map(el => el.textContent.trim()).filter(Boolean))).toEqual(['9', '10']);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await page.locator('#hybrid-blocks .hybrid-block:not(.blank-block):not(.active) .hybrid-line-number').allTextContents())).toEqual(['5', '7', '13']);

  // Visual mode: block-start line numbers offset past front matter, clear of .tiptap text and drag controls, in Page and Full widths.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const visualNums = page.locator('#visual-editor .visual-line-num');
  await expect.poll(() => visualNums.allTextContents()).toEqual(['5', '7', '9', '13', '14']);
  const visualPageNum = await visualNums.first().boundingBox();
  const h1Rect = await page.locator('.tiptap h1').boundingBox();
  expect(visualPageNum.x + visualPageNum.width).toBeLessThan(h1Rect.x - 40);
  await openViewMenu(page);
  await page.locator('#viewport-full').click();
  await page.keyboard.press('Escape');
  await expect.poll(async () => {
    const n = await visualNums.first().boundingBox();
    const h = await page.locator('.tiptap h1').boundingBox();
    return Boolean(n && h && n.x + n.width < h.x - 40);
  }).toBe(true);
  await openViewMenu(page);
  await page.locator('#viewport-page').click();
  await page.keyboard.press('Escape');

  // Command Palette (F1) toggles Line Numbers off and removes all line-number DOM nodes.
  await page.keyboard.press('F1');
  const paletteInput = page.locator('#command-palette-input');
  await expect(paletteInput).toBeVisible();
  await paletteInput.fill('>Toggle Line Numbers');
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-line-numbers', 'off');
  await expect(page.locator('.hybrid-line-number, .cm-lineNumbers, .visual-line-num')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.lineNumbers)).toBe(false);
});

test('MDBB-042: Properties Sync Output configures targets, syncs on edit/autosave/save, and never blocks on warnings', async ({ page }) => {
  await setSource(page, '---\nbbcodeFormat: steam\n---\n\n# Mod\n\nUse `code` here\n');
  await saveDraft(page, 'C:\\Mod\\description.mdbbcode');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const panel = page.locator('.properties-panel');
  await expect(panel).toBeVisible();

  // Add sibling .txt (BBCode) target; Steam inline code warning stays non-blocking.
  await panel.getByRole('button', { name: '+ Add Target', exact: true }).click();
  await panel.getByRole('textbox', { name: 'New Sync Target Path' }).fill('.txt');
  await panel.getByRole('textbox', { name: 'New Sync Target Path' }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\description.txt']?.content)).toBe('[h1]Mod[/h1]\nUse code here');
  await expect(page.locator('#choice-dialog')).not.toHaveAttribute('open');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved · Synced (Warnings)');

  // Add plain text and markdown body targets.
  await panel.getByRole('button', { name: '+ Add Target', exact: true }).click();
  await panel.getByRole('textbox', { name: 'New Sync Target Path' }).fill('plain.txt');
  await panel.getByRole('combobox', { name: 'New Sync Output Format' }).selectOption('plain');
  await panel.getByRole('combobox', { name: 'New Sync Output Format' }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\plain.txt']?.content)).toBe('Mod\nUse code here');

  await panel.getByRole('button', { name: '+ Add Target', exact: true }).click();
  await panel.getByRole('textbox', { name: 'New Sync Target Path' }).fill('body.md');
  await panel.getByRole('combobox', { name: 'New Sync Output Format' }).selectOption('markdown');
  await panel.getByRole('combobox', { name: 'New Sync Output Format' }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\body.md']?.content)).toBe('# Mod\n\nUse `code` here\n');

  // Verify YAML serialization and 750 ms autosave syncing all three targets.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const textarea = page.getByRole('textbox', { name: 'Markdown Source' });
  await expect(textarea).toHaveSource(/syncTo:\n\s+- path: \.txt\n\s+format: bbcode\n\s+- path: plain\.txt\n\s+format: plain\n\s+- path: body\.md\n\s+format: markdown/);
  const updatedSource = (await textarea.evaluate(element => element.sourceField.value)).replace('Use `code` here', 'Updated **line**');
  await textarea.fill(updatedSource);
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\description.txt']?.content)).toBe('[h1]Mod[/h1]\nUpdated [b]line[/b]');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\plain.txt']?.content)).toBe('Mod\nUpdated line');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\body.md']?.content)).toBe('# Mod\n\nUpdated **line**\n');

  // One-way overwrite via Sync Now restores an externally modified target.
  await page.evaluate(() => { window.testDesktop.files['C:\\Mod\\description.txt'].content = 'manual edit'; window.testDesktop.files['C:\\Mod\\description.txt'].revision = 'ext-99'; });
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await panel.getByRole('button', { name: 'Sync Now', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\description.txt']?.content)).toBe('[h1]Mod[/h1]\nUpdated [b]line[/b]');
});

test('MDBB-042: Settings Auto-Sync .mdbbcode To .txt defaults off, persists, and blocks protected targets non-blockingly', async ({ page }) => {
  await setSource(page, '# Auto');
  await saveDraft(page, 'C:\\Mod\\default.mdbbcode');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Mod\\default.txt'])).toBeUndefined();

  await page.keyboard.press('Control+,');
  const settingsDialog = page.locator('#settings-dialog');
  const autoSync = settingsDialog.getByRole('switch', { name: 'Auto-Sync .mdbbcode To .txt' });
  await expect(autoSync).not.toBeChecked();
  await autoSync.click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.autoSyncMdbbcodeTxt)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Mod\\default.txt']?.content)).toBe('[size=6][b]Auto[/b][/size]');

  // Plain .md files do not trigger the global .mdbbcode -> .txt rule.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, '# Plain Note');
  await saveDraft(page, 'C:\\Mod\\notes.md');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Mod\\notes.txt'])).toBeUndefined();

  // Open a protected target file in another tab, then try syncing onto source and that open tab.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await setSource(page, 'Keep Me');
  await page.evaluate(() => { window.testDesktop.savePath = 'C:\\Mod\\open-target.txt'; });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean(window.testDesktop.files['C:\\Mod\\open-target.txt']))).toBe(true);
  await page.getByRole('tab', { name: 'default.mdbbcode', exact: true }).click();
  await setSource(page, '---\nsyncTo:\n  - C:\\Mod\\default.mdbbcode\n  - C:\\Mod\\open-target.txt\n---\n\n# Safe Save\n');
  await page.keyboard.press('Control+s');
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved · Sync Error');
  await expect(page.locator('#notice')).toHaveClass(/error/);
  await expect(page.locator('#notice-text')).toContainText('source file itself');
  await expect(page.locator('#notice-text')).toContainText('open in another tab');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Mod\\open-target.txt']?.content)).toBe('Keep Me');
  expect(await page.evaluate(() => window.testDesktop.files['C:\\Mod\\default.mdbbcode']?.content)).toContain('# Safe Save');
  await page.locator('#dismiss-sync').click();
  await expect(page.locator('#notice')).toBeHidden();
});

// ==> Visual Editing Fixes <==
test('arrow keys step out of inline code and back in', async ({ page }) => {
  await setSource(page, 'Use `code`');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap code').click();
  await page.keyboard.press('End');
  await expect(page.locator('.code-exit-caret')).toHaveCount(0);
  await page.keyboard.type('X');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.code-exit-caret')).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('Y');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' out');
  await expect(page.locator('.code-exit-caret')).toHaveCount(0);
  await expect(page.locator('.tiptap code')).toHaveText('codeXY');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByLabel('Markdown Source', { exact: true })).toHaveSource('Use `codeXY` out');
});

test('typed addresses and Markdown links become links in their own undo step', async ({ page }) => {
  await setSource(page, 'Start');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const paragraph = page.locator('.tiptap p').first();
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' https://example.com/a. ');
  await expect(page.locator('.tiptap a')).toHaveText('https://example.com/a');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.tiptap a')).toHaveCount(0);
  await expect(paragraph).toHaveText('Start https://example.com/a.');
  await page.keyboard.type('[label](page.md)');
  await expect(page.locator('.tiptap a')).toHaveText('label');
  await expect(page.locator('.tiptap a')).toHaveAttribute('href', 'page.md');
  await page.keyboard.type(' after');
  await expect(page.locator('.tiptap a')).toHaveText('label');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.tiptap a')).toHaveCount(0);
  await expect(paragraph).toHaveText('Start https://example.com/a. [label](page.md)');
  await page.keyboard.press('Control+z');

  await setSource(page, '```\ncode\n```');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap pre').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' https://example.com ');
  await expect(page.locator('.tiptap a')).toHaveCount(0);
});

test('typing after pasted inline code or a pasted link stays plain', async ({ page }) => {
  await setSource(page, 'Start');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p').first().click();
  await page.keyboard.press('End');
  const paste = text => page.locator('.tiptap').evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
  await paste('`pasted`');
  await page.keyboard.type('x');
  await expect(page.locator('.tiptap code')).toHaveText('pasted');
  await paste('[site](https://example.com)');
  await page.keyboard.type('y');
  await expect(page.locator('.tiptap a')).toHaveText('site');
  await expect(page.locator('.tiptap p').first()).toHaveText('Startpastedxsitey');
});

test('ArrowDown and ArrowUp cross line breaks beside an image', async ({ page }) => {
  const pixel = 'https://example.com/pixel.png';
  await page.route(pixel, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>' }));
  await setSource(page, `![a](${pixel})  \n![b](${pixel})  \nlast`);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.tiptap img[src]')).toHaveCount(2);
  await page.locator('.tiptap').press('Control+Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('2');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
  await page.keyboard.type('3');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  await page.keyboard.type('1');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByLabel('Markdown Source', { exact: true })).toHaveSource(`1![a](${pixel})  \n2![b](${pixel})  \n3last`);
});

test('Enter goes down a table column and adds a row at the end, and Tab adds one after the last cell', async ({ page }) => {
  const rows = page.locator('.tiptap tr');
  await setSource(page, '| A | B |\n| --- | --- |\n| 1 | 2 |');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap th').nth(1).click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await expect(rows).toHaveText(['AB', '1x2']);
  await page.keyboard.press('Enter');
  await page.keyboard.type('new');
  await expect(rows).toHaveText(['AB', '1x2', 'new']);
  await expect(rows.nth(2).locator('td').nth(1)).toHaveText('new');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveText(['AB', '1x2']);
  await page.locator('.tiptap td').nth(1).click();
  await page.keyboard.press('Tab');
  await page.keyboard.type('tab');
  await expect(rows).toHaveText(['AB', '1x2', 'tab']);
});

// ==> Editor Chrome <==
test('footer counts the selection in every mode', async ({ page }) => {
  const stats = page.locator('#document-stats');
  await setSource(page, 'One **two** three\n\nfour');
  await expect(stats).toHaveText('4 Words · 23 Characters');
  await page.getByLabel('Markdown Source', { exact: true }).evaluate(field => field.sourceField.setSelectionRange(0, 11));
  await expect(stats).toHaveText('2 of 4 Words · 11 of 23 Characters');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(stats).toHaveText('4 Words · 23 Characters');
  await page.locator('.tiptap strong').dblclick();
  await expect(stats).toHaveText('1 of 4 Words · 3 of 23 Characters');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('.hybrid-preview', { hasText: 'four' }).click();
  await page.getByLabel('Active Block Markdown', { exact: true }).press('Control+a');
  await expect(stats).toHaveText('1 of 4 Words · 4 of 23 Characters');
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-selected')).toHaveCount(1);
  await page.keyboard.press('Shift+ArrowUp');
  await expect(stats).toHaveText('4 of 4 Words · 22 of 23 Characters');
});

test('hovering a heading offers a button that copies its link', async ({ page }) => {
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copiedText = text; } } }); });
  await setSource(page, '# Load Order & Rules\n\nText\n\n## Second');
  const button = page.getByRole('button', { name: 'Copy Heading Link', exact: true });
  for (const mode of ['Visual', 'Hybrid']) {
    await page.getByRole('button', { name: mode, exact: true }).click();
    await page.locator('#editor-primary').getByText('Text', { exact: true }).filter({ visible: true }).click();
    await expect(button).toBeHidden();
    await page.locator('#editor-primary h1:visible').hover();
    await button.click();
    await expect.poll(() => page.evaluate(() => window.copiedText)).toBe('#load-order-rules');
    await expect(button).toHaveClass(/copied/);
    await page.evaluate(() => { window.copiedText = ''; });
    await page.locator('#format-toolbar').hover();
    await expect(button).toBeHidden();
  }
});

test('highlights and emoji work while typing in Visual and Hybrid', async ({ page }) => {
  await setSource(page, 'Start');
  const source = () => page.getByLabel('Markdown Source', { exact: true }).evaluate(field => field.sourceField.value.trim());
  const picker = page.getByRole('listbox', { name: 'Insert Emoji' });
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap p').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ==big== news :tad');
  await expect(page.locator('.tiptap mark')).toHaveText('big');
  await expect(picker.getByRole('option').first()).toContainText('🎉');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tiptap p')).toHaveText('Start big news 🎉');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/emoji');
  await page.keyboard.press('Enter');
  await expect(picker).toBeVisible();
  await page.keyboard.type('rocket');
  await expect(picker.getByRole('option').first()).toContainText('🚀');
  await page.keyboard.press('Enter');
  await page.keyboard.type(' go');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+Shift+h');
  await expect(page.locator('.tiptap mark')).toHaveCount(2);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  expect(await source()).toBe('Start ==big== news 🎉\n\n==🚀 go==');

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.locator('.hybrid-block', { hasText: 'go' }).click();
  const active = page.getByLabel('Active Block Markdown', { exact: true });
  await active.press('Control+a');
  await page.keyboard.type('/emoji');
  await page.keyboard.press('Enter');
  await expect(picker).toBeVisible();
  await page.keyboard.type('fire');
  await page.keyboard.press('Enter');
  await page.keyboard.type(' ==hot==');
  await expect(page.locator('.hybrid-live-highlight')).toHaveText('hot');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  expect(await source()).toBe('Start ==big== news 🎉\n\n🔥 ==hot==');
});

// ==> Rich Text Paste <==
const RICH_PASTES = {
  'Google Docs': [
    `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-77"><h1 dir="ltr"><span style="font-family:Arial,sans-serif;color:#000000;font-weight:400;">Guide</span></h1><p dir="ltr"><span style="font-family:Arial,sans-serif;color:#000000;font-weight:400;">Plain </span><span style="font-family:Arial,sans-serif;color:#000000;font-weight:700;">bold</span><span style="font-family:Arial,sans-serif;color:#ff0000;font-weight:400;"> red</span><span style="font-family:Georgia,serif;color:#000000;"> serif</span> <a href="https://www.google.com/url?q=https://example.com/a&amp;sa=D" style="text-decoration:none;"><span style="color:#1155cc;text-decoration:underline;">site</span></a></p><br><ul><li dir="ltr"><p role="presentation"><span style="color:#000000">One</span></p></li><ul><li dir="ltr"><p role="presentation"><span>Nested</span></p></li></ul><li><p><span>Two</span></p></li></ul></b>`,
    '# Guide\n\nPlain **bold** <span style="color: #ff0000">red</span> <span style="font-family: Georgia">serif</span> [site](https://example.com/a)\n\n- One\n  - Nested\n- Two',
  ],
  Word: [
    `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{color:red}</style></head><body><!--StartFragment--><p class=MsoTitle><span style='mso-fareast-language:EN'>Notes</span></p><p class=MsoNormal><b>Steps</b><o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p><p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>First<o:p></o:p></p><p class=MsoListParagraphCxSpMiddle style='mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span>&nbsp;</span></span><![endif]>Inner</p><p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>2.<span>&nbsp;</span></span><![endif]>Second</p><!--EndFragment--></body></html>`,
    '# Notes\n\n**Steps**\n\n1. First\n   - Inner\n2. Second',
  ],
  Slack: [
    `<meta charset='utf-8'><span class="c-mrkdwn__x">Hi <b data-stringify-type="bold">team</b> <img class="c-emoji" data-stringify-emoji=":tada:" alt=":tada:" src="https://a.slack-edge.com/x.png"></span><ul data-stringify-type="unordered-list" data-indent="0" class="p-rich_text_list"><li>One</li></ul><ul data-stringify-type="unordered-list" data-indent="1" class="p-rich_text_list"><li>Deep</li></ul><ul data-stringify-type="unordered-list" data-indent="0" class="p-rich_text_list"><li>Two</li></ul>`,
    'Hi **team** :tada:\n\n- One\n  - Deep\n- Two',
  ],
  GitHub: [
    `<div class="markdown-heading"><h2 class="heading-element">Install</h2><a class="anchor" href="#install"><svg class="octicon"></svg></a></div><ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked disabled> Done</li><li class="task-list-item"><input type="checkbox" disabled> Todo</li></ul><div class="highlight highlight-source-json"><pre>{ <span class="pl-c1">"a"</span>: 1 }</pre></div><div class="markdown-alert markdown-alert-warning"><p class="markdown-alert-title"><svg></svg>Warning</p><p>Back up.</p></div>`,
    '## Install\n\n- [x] Done\n- [ ] Todo\n\n```json\n{ "a": 1 }\n```\n\n> [!warning]\n> Back up.',
  ],
  'Google Sheets': [
    `<google-sheets-html-origin><style>td{border:1px}</style><table><colgroup><col width="100"></colgroup><tbody><tr><td data-sheets-value="{}">Mod</td><td>Version</td></tr><tr><td style="color:#000000">SkyUI</td><td>5.2</td></tr></tbody></table></google-sheets-html-origin>`,
    '| Mod | Version |\n| --- | --- |\n| SkyUI | 5.2 |',
  ],
  Notion: [
    `<meta charset='utf-8'><!-- notionvc: 1 --><p>Intro</p><aside>Mind the gap</aside><ul><li>[ ] Open</li><li>[x] Closed</li></ul>`,
    'Intro\n\n> [!note]\n> Mind the gap\n\n- [ ] Open\n- [x] Closed',
  ],
  Gmail: [
    `<div class="gmail_default" style="font-family:verdana,sans-serif;color:#202124">Hello&nbsp;<b>you</b></div><div class="gmail_default"><br></div><div class="gmail_default">Bye</div>`,
    'Hello **you**\n\nBye',
  ],
  'Apple Notes': [
    `<html><head><meta name="Generator" content="Cocoa HTML Writer"><style>p.p1{}</style></head><body><p class="p1"><span class="s1"><b>List</b></span></p><p class="p2"><span class="s1"></span><br></p><ul class="ul1"><li class="li1"><span class="s2"></span><span class="s1">Milk<span class="Apple-converted-space">&nbsp;</span></span></li></ul></body></html>`,
    '**List**\n\n- Milk',
  ],
};

for (const mode of ['Visual', 'Hybrid']) test(`rich text from other apps pastes as clean Markdown in ${mode}`, async ({ page }) => {
  const squeeze = text => text.trim().replace(/[ \t]+$/gm, '').replace(/^(\|.*)$/gm, row => row.replace(/ {2,}/g, ' ').replace(/-{3,}/g, '---'));
  const paste = (locator, html) => locator.evaluate((element, payload) => {
    const data = new DataTransfer();
    data.setData('text/html', payload);
    data.setData('text/plain', new DOMParser().parseFromString(payload, 'text/html').body.textContent);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, html);
  const results = {};
  for (const [app, [html]] of Object.entries(RICH_PASTES)) {
    await setSource(page, '');
    await page.getByRole('button', { name: mode, exact: true }).click();
    const target = mode === 'Visual' ? page.locator('.tiptap') : page.getByLabel('Active Block Markdown', { exact: true });
    await target.click();
    await paste(target, html);
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    results[app] = squeeze(await page.getByLabel('Markdown Source', { exact: true }).evaluate(element => element.sourceField.value));
  }
  expect(results).toEqual(Object.fromEntries(Object.entries(RICH_PASTES).map(([app, [, markdown]]) => [app, markdown])));
});

test('code from VS Code pastes as a code block, and pasted HTML never runs', async ({ page }) => {
  await setSource(page, '');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.locator('.tiptap').evaluate(element => {
    const send = entries => {
      const data = new DataTransfer();
      for (const [type, value] of Object.entries(entries)) data.setData(type, value);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    };
    send({ 'text/plain': '# note\nx = 1\n', 'text/html': '<div style="color: #ccc;font-family: Consolas, monospace;white-space: pre;"><div>x</div></div>', 'vscode-editor-data': '{"mode":"python"}' });
  });
  await expect(page.locator('.tiptap pre code')).toHaveText('# note\nx = 1');
  await page.keyboard.press('Control+z');
  await page.locator('.tiptap').evaluate(element => {
    const data = new DataTransfer();
    data.setData('text/html', '<div class="gmail_default"><b>Hi</b><img src="x" onerror="window.pwned = 1"><script>window.pwned = 1</script></div>');
    data.setData('text/plain', 'Hi');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.tiptap strong')).toHaveText('Hi');
  await expect(page.locator('.tiptap img[src]')).toHaveCount(0);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
});

test('Windows File Associations are strictly opt-in, support presets, persist, refresh on focus, and open Default Apps', async ({ page }) => {
  // Never auto-registers on startup.
  expect(await page.evaluate(() => window.testDesktop.fileAssocApplies?.length || 0)).toBe(0);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.locator('#settings-dialog');
  await expect(dialog).toBeVisible();
  const picker = dialog.locator('.fui-fa');
  await expect(picker).toBeVisible();
  for (const ext of ['.md', '.markdown', '.mdbbcode', '.bbcode', '.txt']) {
    await expect(picker.locator('.fui-fa-ext', { hasText: new RegExp(`^\\${ext}$`) })).toBeVisible();
  }
  await expect(picker.getByRole('button', { name: 'Open Windows Default Apps' })).toBeDisabled();

  // Clicking Markdown preset opts into .md, .markdown, and .mdbbcode and persists in session.json.
  await picker.getByRole('button', { name: 'Markdown', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.preferences?.fileAssociations))
    .toEqual(['.markdown', '.md', '.mdbbcode']);
  await expect(picker.getByRole('button', { name: 'Open Windows Default Apps' })).toBeEnabled();

  await picker.getByRole('button', { name: 'Open Windows Default Apps' }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.openedDefaultApps || 0)).toBe(1);

  // Manual Refresh and window focus refresh live association status.
  const callsBeforeRefresh = await page.evaluate(() => window.testDesktop.fileAssocStatusCalls || 0);
  await picker.getByRole('button', { name: 'Refresh Association Status' }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.fileAssocStatusCalls || 0)).toBeGreaterThan(callsBeforeRefresh);

  const callsBeforeFocus = await page.evaluate(() => window.testDesktop.fileAssocStatusCalls || 0);
  await page.evaluate(() => window.testDesktop.emit('window-focused'));
  await expect.poll(() => page.evaluate(() => window.testDesktop.fileAssocStatusCalls || 0)).toBeGreaterThan(callsBeforeFocus);

  // All and None presets work cleanly.
  await picker.getByRole('button', { name: 'All', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.preferences?.fileAssociations))
    .toEqual(['.bbcode', '.markdown', '.md', '.mdbbcode', '.txt']);
  await picker.getByRole('button', { name: 'None', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.preferences?.fileAssociations)).toEqual([]);
  await expect(picker.getByRole('button', { name: 'Open Windows Default Apps' })).toBeDisabled();
});

test('MDBB-068: Smart Bar code header, inline title, global Wrap toggle, tall block collapse/auto-expand, and Hybrid parity', async ({ page }) => {
  const tallLines = Array.from({ length: 55 }, (_, i) => `const line${i + 1} = ${i + 1};`).join('\n');
  const doc = [
    '# Header',
    '',
    '```javascript title="app.js"',
    tallLines,
    '```',
    '',
    '```',
    'bare plain block',
    '```',
  ].join('\n');
  await setSource(page, doc);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  const labeledShell = page.locator('.code-block-shell').first();
  const bareShell = page.locator('.code-block-shell').nth(1);
  await expect(labeledShell).toHaveAttribute('data-smart-bar', 'attached');
  await expect(bareShell).toHaveAttribute('data-smart-bar', 'floating');
  await expect(labeledShell.getByRole('button', { name: 'Code Block Title', exact: true })).toHaveText('app.js');

  // Inline title rename persists to fence metadata.
  await labeledShell.getByRole('button', { name: 'Code Block Title', exact: true }).click();
  const titleInput = labeledShell.locator('.code-title-input');
  await titleInput.fill('boot.js');
  await titleInput.press('Enter');
  await expect(labeledShell.getByRole('button', { name: 'Code Block Title', exact: true })).toHaveText('boot.js');

  // Global Word Wrap toggle persists and updates #editor-primary[data-code-wrap].
  const wrapBtn = labeledShell.getByRole('button', { name: 'Toggle Code Block Word Wrap', exact: true });
  await expect(wrapBtn).toHaveAttribute('aria-pressed', 'true');
  await wrapBtn.click();
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-code-wrap', 'off');
  await expect.poll(() => page.evaluate(() => window.testDesktop.session?.preferences?.codeBlockWrap)).toBe(false);

  // Tall 55-line code block collapses at default 40 lines with Show More / Show Less.
  await expect(labeledShell).toHaveAttribute('data-collapsed', 'true');
  const toggleBtn = labeledShell.locator('.code-collapse-toggle');
  await expect(toggleBtn).toHaveText('Show More');
  await toggleBtn.click();
  await expect(labeledShell).toHaveAttribute('data-collapsed', 'false');
  await expect(toggleBtn).toHaveText('Show Less');
  await toggleBtn.click();
  await expect(labeledShell).toHaveAttribute('data-collapsed', 'true');

  // Find/Replace match navigation auto-expands collapsed code blocks.
  await page.keyboard.press('Control+f');
  await page.getByPlaceholder('Find').fill('line52');
  await expect(labeledShell).toHaveAttribute('data-collapsed', 'false');
  await page.keyboard.press('Escape');

  // Source keeps title metadata intact.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/```javascript title="boot\.js"/);

  // Hybrid inactive preview parity.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const hybridShell = page.locator('.hybrid-preview .code-block-shell').first();
  await expect(hybridShell).toHaveAttribute('data-smart-bar', 'attached');
  await expect(hybridShell.getByRole('button', { name: 'Code Block Title', exact: true })).toHaveText('boot.js');
  await expect(hybridShell).toHaveAttribute('data-collapsed', 'true');
  await hybridShell.locator('.code-collapse-toggle').click();
  await expect(hybridShell).toHaveAttribute('data-collapsed', 'false');
});

test('MDBB-069: image alignment icon pill, side-edge resize/reset, and lazy 3B lightbox gallery across Visual and Hybrid', async ({ page }) => {
  await page.locator('#format-show-all').click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('https://img.test/**', route => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="#4f46e5"/></svg>';
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg });
  });
  await setSource(page, '# Gallery\n\n![First Shot](https://img.test/one.svg)\n\nCaption between images.\n\n![Second Shot](https://img.test/two.svg)');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();

  const imgs = page.locator('.tiptap img:not(.ProseMirror-separator)');
  await expect(imgs).toHaveCount(2);

  // Single-click selects image without opening Lightbox.
  await imgs.first().click();
  await expect(page.locator('dialog.image-lightbox')).toHaveCount(0);

  // Hover shows unified pill with icon buttons for Align L/C/R, Zoom, Edit, Copy, Delete.
  await imgs.first().hover();
  const pill = page.locator('.image-pill');
  await expect(pill).toBeVisible();
  await expect(pill.getByRole('button', { name: 'Align Center', exact: true })).toBeVisible();
  await expect(pill.getByRole('button', { name: 'Reset Image Size', exact: true })).toBeHidden();

  // Drag right-edge resize handle commits <img ... width="N"> and shows Reset Image Size.
  const rightHandle = page.locator('.image-resize-handle-right');
  await expect(rightHandle).toBeVisible();
  const handleBox = await rightHandle.boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x - 160, handleBox.y + handleBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(imgs.first()).toHaveAttribute('width', /^\d+$/);

  await imgs.first().hover();
  await expect(pill.getByRole('button', { name: 'Reset Image Size', exact: true })).toBeVisible();
  await pill.getByRole('button', { name: 'Align Center', exact: true }).click();

  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/<div style="text-align: center">[\s\S]*<img src="https:\/\/img\.test\/one\.svg" alt="First Shot" width="\d+">/);

  // Switch back to Visual, Reset size back to plain ![alt](url), and double-click to open 3B Lightbox.
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await imgs.first().hover();
  await pill.getByRole('button', { name: 'Reset Image Size', exact: true }).click();
  await expect(imgs.first()).not.toHaveAttribute('width');
  await pill.getByRole('button', { name: 'Align Left', exact: true }).click();

  await imgs.first().dblclick();
  const lightbox = page.locator('dialog.image-lightbox');
  await expect(lightbox).toBeVisible();
  await expect(lightbox.locator('.image-lightbox-counter')).toHaveText('1 / 2');
  await expect(lightbox.locator('.image-lightbox-caption')).toHaveText('First Shot');
  await expect(lightbox.locator('.image-lightbox-thumb')).toHaveCount(2);
  await expect(lightbox.locator('.image-lightbox-thumb.loading')).toHaveCount(0);
  expect(await lightbox.evaluate(el => getComputedStyle(el, '::backdrop').backdropFilter)).toBe('blur(4px)');
  await expect(lightbox.locator('.image-lightbox-stage')).toHaveCSS('animation-duration', '0.2s');
  await expect(lightbox.locator('.image-lightbox-thumb img').first()).toHaveCSS('transition-duration', '0.22s');

  await lightbox.press('ArrowRight');
  await expect(lightbox.locator('.image-lightbox-counter')).toHaveText('2 / 2');
  await expect(lightbox.locator('.image-lightbox-caption')).toHaveText('Second Shot');
  await lightbox.getByRole('button', { name: 'Zoom In', exact: true }).click();
  await expect(lightbox.locator('.image-lightbox-zoom')).toHaveText('125%');
  await lightbox.press('0');
  await expect(lightbox.locator('.image-lightbox-zoom')).toHaveText('100%');
  await lightbox.press('Escape');
  await expect(lightbox).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Hybrid inactive preview parity: Zoom icon opens Lightbox and Align Right wraps block.
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const hybridImg = page.locator('.hybrid-preview img:not(.ProseMirror-separator)').first();
  await hybridImg.hover();
  const hybridPill = page.locator('.hybrid-image-pill');
  await expect(hybridPill).toBeVisible();
  await hybridPill.getByRole('button', { name: 'Zoom Image', exact: true }).click();
  await expect(page.locator('dialog.image-lightbox')).toBeVisible();
  await expect(lightbox.locator('.image-lightbox-stage')).toHaveCSS('animation-name', 'none');
  await expect(lightbox.locator('.image-lightbox-img')).toHaveCSS('transition-duration', '0s');
  await page.keyboard.press('Escape');
  await hybridImg.hover();
  await hybridPill.getByRole('button', { name: 'Align Right', exact: true }).click();
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(/<div style="text-align: right">[\s\S]*!\[Second Shot\]\(https:\/\/img\.test\/two\.svg\)/);
});

// ==> React Windows <==
test('a React window keeps typing out of the document, and Escape closes an open dropdown before the window', async ({ page }) => {
  await setSource(page, 'Untouched');
  await page.keyboard.press('Control+,');
  const dialog = page.locator('#settings-dialog');
  await dialog.getByRole('combobox', { name: 'Prose Font', exact: true }).click();
  const fonts = page.locator('.fui-select-option');
  await page.keyboard.type('Geor');
  await expect(fonts).toHaveText(['Georgia']);
  await page.keyboard.press('Escape');
  await expect(fonts).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#markdown-source')).toHaveSource('Untouched');

  await page.locator('#format-show-all').click();
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await expect(page.getByLabel('Hex Color', { exact: true })).toBeFocused();
  await page.keyboard.type('123');
  await page.keyboard.press('Escape');
  await expect(page.locator('.color-window')).toBeHidden();
  await expect(page.locator('#markdown-source')).toHaveSource('Untouched');
});

test('a React window that fails closes by itself, and the document still saves', async ({ page }) => {
  await setSource(page, 'Before');
  await saveDraft(page, 'C:\\Safe.md');
  // The General page can't draw this answer, which stands for any bug in it.
  await page.evaluate(() => {
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, options) => command === 'get_file_associations_status' ? Promise.resolve({}) : original(command, options);
  });
  await page.keyboard.press('Control+,');
  await expect(page.locator('#notice-text')).toBeVisible();
  await expect(page.locator('#settings-dialog')).toBeHidden();
  await expect(page.locator('#notice-text')).toContainText('That window had a problem and closed');
  await page.locator('#markdown-source').fill('After');
  await expect.poll(() => page.evaluate(() => window.testDesktop.files['C:\\Safe.md'].content)).toBe('After');
  // The other windows still open.
  await page.locator('#format-show-all').click();
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await expect(page.locator('.color-window')).toBeVisible();
});
