// ==> Section 1 - 2-Pane Split Editor Playwright Suite (MDBB-071) <==
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let callbackId = 0;
    const files = {
      'C:\\Docs\\Alpha.md': { path: 'C:\\Docs\\Alpha.md', content: '# Alpha Heading\n\nAlpha body paragraph.', revision: 'rev-1' },
      'C:\\Docs\\Beta.md': { path: 'C:\\Docs\\Beta.md', content: '# Beta Heading\n\nBeta body paragraph.', revision: 'rev-2' },
    };
    let session = {
      version: 2,
      activeId: 'doc-alpha',
      documents: [
        { id: 'doc-alpha', name: 'Alpha.md', path: 'C:\\Docs\\Alpha.md', content: files['C:\\Docs\\Alpha.md'].content, savedContent: files['C:\\Docs\\Alpha.md'].content, revision: 'rev-1', mode: 'visual', open: true },
        { id: 'doc-beta', name: 'Beta.md', path: 'C:\\Docs\\Beta.md', content: files['C:\\Docs\\Beta.md'].content, savedContent: files['C:\\Docs\\Beta.md'].content, revision: 'rev-2', mode: 'visual', open: true },
      ],
    };
    window.splitDesktop = {
      session: () => session,
      files: () => files,
    };
    window.__TAURI_INTERNALS__ = {
      transformCallback() { return ++callbackId; },
      unregisterCallback() {},
      async invoke(command, options = {}) {
        if (command === 'plugin:event|listen') return ++callbackId;
        if (command === 'load_session') return structuredClone(session);
        if (command === 'save_session') { session = structuredClone(options.session); return; }
        if (command === 'read_file') {
          const hit = files[options.path];
          if (!hit) throw { kind: 'missing', message: 'Missing file' };
          return { ...hit };
        }
        if (command === 'save_file') {
          const next = { path: options.path, content: options.content, revision: `rev-${Date.now()}` };
          files[options.path] = next;
          return { ...next };
        }
        if (command === 'take_pending_paths') return [];
        if (command === 'app_runtime_info') return { version: '0.3.26', isPortable: true, executablePath: '', installStatus: 'portable', dataLocation: 'local', dataFolder: 'D:\\Apps\\Markdown BBCode\\data', otherDataFolder: '', canUseLocalData: true };
        if (command === 'plugin:fuzen-updater|get_state') return { phase: 'upToDate', mode: 'notify', copyKind: 'portable', canSelfUpdate: true, currentVersion: '0.3.26', targetVersion: null, downloadedBytes: 0, lastCheckedAt: null, idleTimeoutSecs: 30 };
        if (command.startsWith('plugin:fuzen-updater|')) return null;
        if (command === 'set_updater_busy' || command === 'open_data_folder' || command === 'move_data_location') return null;
        if (command === 'get_theme_preference') return 'auto';
        if (command === 'list_directory') return { path: options.path, entries: [], truncated: false };
        if (command === 'search_directory' || command === 'index_workspace_files') return [];
        if (command === 'path_info') {
          const hit = files[options.path];
          return hit ? { exists: true, isDir: false, isFile: true, path: hit.path, canonicalPath: hit.path, kind: 'markdown' } : { exists: false, isDir: false, isFile: false };
        }
        return null;
      },
    };
  });
  await page.goto('/');
  await expect(page.locator('#editor-primary .tiptap')).toBeVisible();
});

test('Split Right opens same-file Visual + Source views with live sync, active bar, and sync scroll toggle', async ({ page }) => {
  await page.locator('#split-right-btn').click();

  const splitArea = page.locator('#editor-split-area');
  await expect(splitArea).toHaveAttribute('data-split', 'true');
  await expect(page.locator('#title-bar .header-content')).toHaveClass(/is-split/);
  await expect(page.locator('#editor-secondary')).toBeVisible();
  await expect(page.locator('#editor-secondary')).toHaveAttribute('data-focused', 'true');
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-focused', 'false');
  await expect(page.locator('#format-pane-badge')).toHaveText('Right · Source');
  await expect(page.locator('#split-sync-scroll-left')).toBeVisible();
  await expect(page.locator('#split-sync-scroll-right')).toBeVisible();

  // Edit in Right (Source) and verify debounced live sync into Left (Visual).
  const rightSource = page.locator('#editor-secondary .cm-content[contenteditable="true"]');
  await rightSource.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' LiveSync');
  await expect(page.locator('#editor-primary .tiptap')).toContainText('LiveSync');

  // Toggle Sync Scroll lock off and back on.
  await page.locator('#split-sync-scroll-right').click();
  await expect(page.locator('#split-sync-scroll-left')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#split-sync-scroll-right')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#split-sync-scroll-left').click();
  await expect(page.locator('#split-sync-scroll-right')).toHaveAttribute('aria-pressed', 'true');

  // Click Left pane to shift focus & badge, then verify shared Ctrl+Z undo reverts the Right Source edit in both panes.
  await page.locator('#editor-primary .tiptap p').click();
  await expect(page.locator('#editor-primary')).toHaveAttribute('data-focused', 'true');
  await expect(page.locator('#format-pane-badge')).toHaveText('Left · Visual');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#editor-primary .tiptap')).not.toContainText('LiveSync');
  await expect(page.locator('#editor-secondary .cm-content')).not.toContainText('LiveSync');

  // Closing the Right pane's tab keeps Alpha.md open in Left and collapses split cleanly.
  await page.locator('#tabs-right .tab-group').first().hover();
  await page.locator('#tabs-right .close-tab').first().click();
  await expect(splitArea).toHaveAttribute('data-split', 'false');
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(2);
  await expect(page.locator('#editor-primary .tiptap')).toContainText('Alpha Heading');

  // Ctrl+\ toggles split back open and closed cleanly.
  await page.keyboard.press('Control+\\');
  await expect(splitArea).toHaveAttribute('data-split', 'true');
  await page.keyboard.press('Control+\\');
  await expect(splitArea).toHaveAttribute('data-split', 'false');
});

test('Two-file split supports Swap Panes, clamped splitter resize + double-click reset, persistence, and Close Split', async ({ page }) => {
  // Move Beta.md to Right Pane from tab context menu.
  await page.locator('#tabs [role="tab"]', { hasText: 'Beta.md' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Split Right', exact: true }).click();
  await expect(page.locator('#editor-split-area')).toHaveAttribute('data-split', 'true');

  // Click Alpha.md in Left pane so Left shows Alpha and Right shows Beta.
  await page.locator('#tabs [role="tab"]', { hasText: 'Alpha.md' }).click();
  await expect(page.locator('#editor-primary .tiptap')).toContainText('Alpha Heading');
  await expect(page.locator('#editor-secondary .cm-content')).toContainText('Beta Heading');

  // Swap Panes flips left/right content and active pane focus.
  await page.locator('#split-swap').click();
  await expect(page.locator('#editor-secondary .tiptap')).toContainText('Alpha Heading');
  await expect(page.locator('#editor-primary .cm-content')).toContainText('Beta Heading');
  await expect(page.locator('#editor-secondary')).toHaveAttribute('data-focused', 'true');

  // Drag splitter far right; ratio clamps at 0.70 and persists in session.json.
  const resizer = page.locator('#split-resizer');
  const splitBox = await page.locator('#editor-split-area').boundingBox();
  const rBox = await resizer.boundingBox();
  await page.mouse.move(rBox.x + rBox.width / 2, rBox.y + rBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(splitBox.x + splitBox.width * 0.92, rBox.y + rBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.splitDesktop.session().splitPanes.ratio)).toBeCloseTo(0.7, 2);

  // Double-click splitter resets to 0.50.
  await resizer.dblclick();
  await expect.poll(() => page.evaluate(() => window.splitDesktop.session().splitPanes.ratio)).toBeCloseTo(0.5, 2);

  // Close Split merges all tabs cleanly into single pane.
  await page.locator('#split-close').click();
  await expect(page.locator('#editor-split-area')).toHaveAttribute('data-split', 'false');
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(2);
});

test('Dragging tab to right-edge drop zone opens split and dragging last tab back auto-closes split', async ({ page }) => {
  const betaTab = page.locator('#tabs .tab-group').filter({ hasText: 'Beta.md' });
  const betaBox = await betaTab.boundingBox();
  const areaBox = await page.locator('#editor-split-area').boundingBox();

  await page.mouse.move(betaBox.x + betaBox.width / 2, betaBox.y + betaBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(areaBox.x + areaBox.width - 60, areaBox.y + 120, { steps: 8 });
  await expect(page.locator('#split-drop-zone')).toBeVisible();
  await page.mouse.up();

  await expect(page.locator('#editor-split-area')).toHaveAttribute('data-split', 'true');
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(1);
  await expect(page.locator('#tabs-right [role="tab"]')).toHaveCount(1);

  // Drag Beta.md back over Left tab strip to auto-close split.
  const rightBeta = page.locator('#tabs-right .tab-group').first();
  const leftStrip = page.locator('#title-tabs-left');
  // The split aligns its tab strips on the next frame. Hover waits for stable geometry.
  await rightBeta.hover();
  const lsBox = await leftStrip.boundingBox();
  await page.mouse.down();
  await page.mouse.move(lsBox.x + lsBox.width * 0.7, lsBox.y + lsBox.height / 2, { steps: 8 });
  await expect(leftStrip).toHaveAttribute('data-drop-pane', 'true');
  await page.mouse.up();

  await expect(page.locator('#editor-split-area')).toHaveAttribute('data-split', 'false');
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(2);
});
