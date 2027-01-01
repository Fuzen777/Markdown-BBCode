// ==> Section 1 - Isolated Desktop Fixture <==
import { test } from '@playwright/test';
import { expect } from './source-field.js';

async function openDocument(page, source, mode = 'hybrid', filePath = 'C:\\Hybrid Test.md') {
  await page.addInitScript(({ source, mode, filePath }) => {
    let callbackId = 0;
    let revision = 1;
    const path = filePath;
    const files = { [path]: { path, content: source, revision: '1' } };
    let session = { version: 2, activeId: 'hybrid-test', documents: [{ id: 'hybrid-test', path, content: source, savedContent: source, revision: '1', mode, open: true }] };
    window.hybridDesktop = { files, path, saveCount: 0, openedUrls: [] };
    window.__TAURI_INTERNALS__ = {
      transformCallback() { return ++callbackId; },
      unregisterCallback() {},
      async invoke(command, options = {}) {
        if (command === 'plugin:event|listen') return ++callbackId;
        if (command === 'plugin:event|unlisten') return;
        if (command === 'load_session') return structuredClone(session);
        if (command === 'save_session') { session = structuredClone(options.session); return; }
        if (command === 'take_pending_paths') return [];
        if (command === 'open_external_url') { window.hybridDesktop.openedUrls.push(options.url); return; }
        if (command === 'app_runtime_info') return { version: '0.2.12', isPortable: true, executablePath: '', installStatus: 'portable', dataLocation: 'local', dataFolder: 'D:\\Apps\\Markdown BBCode\\data', otherDataFolder: '', canUseLocalData: true };
        if (command === 'plugin:fuzen-updater|get_state') return { phase: 'upToDate', mode: 'notify', copyKind: 'portable', canSelfUpdate: true, currentVersion: '0.2.12', targetVersion: null, downloadedBytes: 0, lastCheckedAt: null, idleTimeoutSecs: 30 };
        if (command.startsWith('plugin:fuzen-updater|')) return null;
        if (command === 'set_updater_busy' || command === 'open_data_folder' || command === 'move_data_location') return null;
        if (command === 'path_info') {
          const clean = String(options.path || '').replace(/^\\\\\?\\/, '').replace(/[\\/]+$/, '');
          const existsFile = Object.keys(files).some(p => p.toLowerCase() === clean.toLowerCase());
          const prefix = clean.toLowerCase() + '\\';
          const existsDir = /^[A-Za-z]:\\?$/.test(clean) || Object.keys(files).some(p => p.toLowerCase().startsWith(prefix));
          return { path: clean, exists: existsFile || existsDir, isDir: !existsFile && existsDir };
        }
        if (command === 'list_directory') {
          const cleanRoot = String(options.path || '').replace(/^\\\\\?\\/, '').replace(/[\\/]+$/, '') || 'C:\\';
          const rootLower = (cleanRoot.endsWith('\\') ? cleanRoot : `${cleanRoot}\\`).toLowerCase();
          const entries = Object.keys(files)
            .filter(filePath => {
              const lower = filePath.toLowerCase();
              const idx = lower.lastIndexOf('\\');
              const parentLower = idx === 2 ? lower.slice(0, 3) : idx > 2 ? lower.slice(0, idx + 1) : '';
              return parentLower === rootLower;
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
        if (command === 'read_file') {
          if (!files[options.path]) throw { kind: 'missing', message: 'Missing file' };
          return structuredClone(files[options.path]);
        }
        if (command === 'save_file') {
          if (options.path.endsWith('.bbcode')) throw new Error('Hybrid editing must not generate an automatic BBCode copy.');
          if ((files[options.path]?.revision ?? null) !== options.expectedRevision) throw { kind: 'conflict', message: 'Changed outside editor' };
          files[options.path] = { path: options.path, content: options.content, revision: String(++revision) };
          window.hybridDesktop.saveCount++;
          return structuredClone(files[options.path]);
        }
        if (command === 'finish_close') return;
        if (command === 'load_style_presets') return structuredClone(window.hybridDesktop.stylePresets ?? { version: 1, presets: [] });
        if (command === 'save_style_presets') { window.hybridDesktop.stylePresets = structuredClone(options.presets); return; }
        throw new Error('Unexpected desktop command: ' + command);
      },
    };
  }, { source, mode, filePath });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('button', { name: 'Hybrid', exact: true })).toHaveAttribute('aria-pressed', String(mode === 'hybrid'));
}

async function blockAction(page, index, action) {
  const block = page.locator('.hybrid-block:not(.blank-block)').nth(index - 1);
  await block.hover();
  await block.getByRole('button', { name: / Actions$/ }).click();
  const items = block.locator('.hybrid-action-menu > [role="menuitem"]');
  await expect(items.locator('svg')).toHaveCount(await items.count());
  await block.getByRole('menuitem', { name: { up: 'Move Up', down: 'Move Down', duplicate: 'Duplicate', delete: 'Delete' }[action], exact: true }).click();
}
function activeBlock(page) { return page.getByRole('textbox', { name: 'Active Block Markdown', exact: true }); }
async function activateBlock(page, index) {
  await page.locator('.hybrid-block:not(.blank-block)').nth(index - 1).locator('.hybrid-preview').press('Enter');
  await expect(activeBlock(page)).toBeFocused();
}
async function replaceActiveBlock(page, source) {
  await activeBlock(page).press('Control+a');
  await page.keyboard.insertText(source);
}
async function savedSource(page) {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#save-status')).toHaveText('Markdown Saved');
  return page.evaluate(() => window.hybridDesktop.files[window.hybridDesktop.path].content);
}

// ==> Section 2 - Block Boundaries And Source Integrity <==
test('Hybrid reveals raw Markdown on active lines while keeping sibling lines rendered live and preserving source', async ({ page }) => {
  const source = '# Heading\n\n- Parent\n  - Nested child\n- Second item\n\n> [!warning]- Caution\n> First paragraph\n>\n> Second paragraph\n>\n> > [!tip] Nested\n> > Inner body\n\nTail paragraph';
  await openDocument(page, source);
  await expect(page.locator('.hybrid-preview h1')).toHaveText('Heading');
  await activateBlock(page, 2);
  await expect(activeBlock(page)).toContainText('- Parent');
  await expect(activeBlock(page)).toContainText('Nested child');
  await expect(activeBlock(page)).toContainText('Second item');
  await expect(page.locator('.hybrid-live-bullet')).toHaveCount(2);
  await activeBlock(page).press('ArrowDown');
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toContainText('- Second item');
  await expect(page.locator('.hybrid-preview h1')).toHaveText('Heading');
  await activateBlock(page, 3);
  await expect(activeBlock(page)).toContainText('> [!warning]- Caution');
  await expect(activeBlock(page)).toContainText('Second paragraph');
  await expect(page.locator('.hybrid-live-callout-badge')).toHaveText('Tip');
  await expect(activeBlock(page)).toContainText('Inner body');
  for (let step = 0; step < 5; step++) await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toContainText('> > [!tip] Nested');
  await expect(page.locator('.hybrid-preview ul').first()).toBeVisible();
  expect(await savedSource(page)).toBe(source);
  await page.screenshot({ path: 'test-results/hybrid.png', fullPage: true });
});

test('editing a heading marker preserves frontmatter and all untouched whitespace', async ({ page }) => {
  const prefix = '\uFEFF---\r\ntitle: Keep This\r\nversion: 2026\r\n---\r\n\r\n';
  const before = '  **Keep this spacing**  \r\n\r\n\r\n';
  const heading = '## Change Me\r\n\r\n';
  const after = 'After with  two spaces\r\n\r\n';
  await openDocument(page, prefix + before + heading + after);
  await activateBlock(page, 2);
  await activeBlock(page).press('Control+Home');
  await activeBlock(page).press('Delete');
  const saved = await savedSource(page);
  expect(saved.startsWith(prefix + before)).toBe(true);
  expect(saved.endsWith(after)).toBe(true);
  expect(saved).toContain('# Change Me');
  expect(saved).not.toContain('## Change Me');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Markdown Source' })).toHaveSource(saved.replaceAll('\r\n', '\n'));
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  // The caret keeps its place, so the heading comes back as the active block.
  await expect(page.locator('.hybrid-block.active')).toContainText('# Change Me');
});

test('unsupported HTML is displayed safely and preserved when another block changes', async ({ page }) => {
  const raw = '<script>window.hybridUnexpectedExecution = true</script>\n\n';
  await openDocument(page, raw + '# Heading\n\nTail');
  // Nothing in a script block is renderable, so its preview shows the source.
  await expect(page.locator('#hybrid-blocks .html-block-source')).toHaveText(raw.trim());
  expect(await page.evaluate(() => window.hybridUnexpectedExecution)).toBeUndefined();
  await activateBlock(page, 2);
  await activeBlock(page).press('Control+Home');
  await page.keyboard.insertText('#');
  const saved = await savedSource(page);
  expect(saved.startsWith(raw)).toBe(true);
  expect(saved).toContain('## Heading');
  await activateBlock(page, 1);
  await expect(activeBlock(page)).toContainText('<script>');
});

test('splitting an active block keeps subsequent block activation correct', async ({ page }) => {
  await openDocument(page, 'First\n\nSecond\n\nThird');
  await activateBlock(page, 1);
  await replaceActiveBlock(page, 'First\n\nNew middle');
  await activateBlock(page, 2);
  await expect(activeBlock(page)).toContainText('Second');
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(4);
  await activateBlock(page, 2);
  await expect(activeBlock(page)).toContainText('New middle');
  expect(await savedSource(page)).toBe('First\n\nNew middle\n\nSecond\n\nThird');
});

// ==> Section 3 - Navigation, Block Actions And Formatting <==
test('keyboard navigation skips only the first blank line in a run while extra blanks stay reachable and Escape selects item', async ({ page }) => {
  await openDocument(page, '# First\n\n- One\n- Two\n\n\nThird\n\n\n\nFourth');
  await activateBlock(page, 1);
  await activeBlock(page).press('Control+End');
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toContainText('- One');
  await expect(activeBlock(page)).toContainText('Two');
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toContainText('- Two');
  // Two blank lines: skips the first separator, lands on the one intentional blank.
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toHaveText('');
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toContainText('Third');
  // Three blank lines: skips the first separator, visits both intentional blanks.
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toHaveText('');
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toHaveText('');
  await activeBlock(page).press('ArrowDown');
  await expect(activeBlock(page)).toContainText('Fourth');
  // Moving up mirrors the same single-separator skip.
  await activeBlock(page).press('Control+Home');
  await activeBlock(page).press('ArrowUp');
  await expect(activeBlock(page)).toHaveText('');
  await activeBlock(page).press('ArrowUp');
  await expect(activeBlock(page)).toHaveText('');
  await activeBlock(page).press('ArrowUp');
  await expect(activeBlock(page)).toContainText('Third');
  await activeBlock(page).press('ArrowUp');
  await expect(activeBlock(page)).toHaveText('');
  await activeBlock(page).press('ArrowUp');
  await expect(activeBlock(page)).toContainText('- Two');
  await activeBlock(page).press('Control+Home');
  await activeBlock(page).press('ArrowUp');
  await expect(activeBlock(page)).toContainText('# First');
  await activeBlock(page).press('Escape');
  await expect(page.locator('.hybrid-block.multi-selected')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(activeBlock(page)).toHaveCount(0);
  await expect(page.locator('.hybrid-preview h1')).toHaveText('First');
});

test('duplicate, delete, move and undo operate on entire Markdown blocks', async ({ page }) => {
  await openDocument(page, 'First\n\n- One\n- Two\n\nLast');
  await blockAction(page, 2, 'duplicate');
  expect(await savedSource(page)).toBe('First\n\n- One\n- Two\n\n- One\n- Two\n\nLast');
  await activateBlock(page, 1);
  await activeBlock(page).press('Control+z');
  expect(await savedSource(page)).toBe('First\n\n- One\n- Two\n\nLast');
  await blockAction(page, 3, 'duplicate');
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(4);
  await blockAction(page, 4, 'delete');
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(3);
  const beforeMove = await savedSource(page);
  await blockAction(page, 2, 'up');
  let source = await savedSource(page);
  expect(source).toBe('First\n- One\n- Two\n\n\nLast\n\n');
  expect(source).toContain('First');
  expect(source.trimEnd().endsWith('Last')).toBe(true);
  await activateBlock(page, 1);
  await activeBlock(page).press('Control+z');
  source = await savedSource(page);
  expect(source).toBe(beforeMove);
});

test('color formatting restores the active Hybrid selection after the picker', async ({ page }) => {
  await openDocument(page, 'Before ColorMe After\n\nOther paragraph');
  await page.locator('#format-show-all').click();
  await activateBlock(page, 1);
  await activeBlock(page).press('Control+Home');
  for (let index = 0; index < 7; index++) await activeBlock(page).press('ArrowRight');
  for (let index = 0; index < 7; index++) await activeBlock(page).press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Choose Text Color', exact: true }).click();
  await page.locator('#toolbar-color-menu').getByRole('menuitem', { name: 'Choose Color…', exact: true }).click();
  await page.getByLabel('Hex Color', { exact: true }).fill('f00');
  await page.getByRole('button', { name: 'Apply Color', exact: true }).click();
  expect(await savedSource(page)).toBe('Before <span style="color: #ff0000">ColorMe</span> After\n\nOther paragraph');
});

test('moving blocks preserves raw spacing and line endings', async ({ page }) => {
  const first = 'First with  spacing  \r\n\r\n\r\n';
  const list = '- One\r\n- Two\r\n\r\n';
  const last = 'Last  \r\n';
  await openDocument(page, first + list + last);
  await blockAction(page, 2, 'up');
  expect(await savedSource(page)).toBe('First with  spacing  \r\n\r\n- One\r\n- Two\r\n\r\n\r\nLast  \r\n');
});


test('blank lines are independent editable rows and content has no phantom lines', async ({ page }) => {
  const source = '# Heading\n\n\nParagraph\n\nTail';
  await openDocument(page, source);
  await expect(page.locator('.blank-block')).toHaveCount(3);
  await activateBlock(page, 1);
  await expect(activeBlock(page)).toHaveText('# Heading');
  await expect(page.locator('.cm-line')).toHaveCount(1);
  const blank = page.locator('.blank-block').first();
  const height = (await blank.boundingBox()).height;
  expect(height).toBeLessThan(28);
  await blank.locator('.hybrid-preview').press('Enter');
  await expect(page.locator('.cm-line')).toHaveCount(1);
  await page.keyboard.insertText('New paragraph');
  expect(await savedSource(page)).toBe('# Heading\nNew paragraph\n\nParagraph\n\nTail');
  await page.getByRole('button', { name: 'New', exact: true }).focus();
  await expect(page.getByRole('tooltip')).toContainText('New Document');
  // Custom tooltips replace native ones: no element carries both, so hovering never shows two.
  await expect.poll(() => page.locator('[data-tooltip][title]').count()).toBe(0);
  await expect(page.getByRole('button', { name: 'New', exact: true }).locator('svg')).toBeVisible();
  await page.screenshot({ path: 'test-results/hybrid-spacing-icons.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'test-results/hybrid-spacing-icons-dark.png' });
  await page.setViewportSize({ width: 720, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});


test('Hybrid hides blank lines like Visual: one paragraph gap per separator, extra blanks take no height', async ({ page }) => {
  await openDocument(page, '\nFirst\n\n\n\nSecond\n\nThird\n\n');
  const heights = await page.locator('.blank-block').evaluateAll(blocks => blocks.map(block => Math.round(block.getBoundingClientRect().height)));
  expect(heights).toEqual([0, 15, 0, 0, 15, 0]);
});

test('switching between Visual and Hybrid keeps the block at the top of the view', async ({ page }) => {
  const paragraphs = Array.from({ length: 80 }, (_, index) => `Paragraph ${index + 1} with enough words to read like real text.`);
  await openDocument(page, paragraphs.join('\n\n'), 'visual');
  const topParagraph = selector => page.evaluate(scrollerSelector => {
    const scroller = document.querySelector(scrollerSelector);
    const top = scroller.getBoundingClientRect().top;
    const blocks = [...scroller.querySelectorAll(scrollerSelector === '#visual-editor' ? '.tiptap > *' : '.hybrid-block:not(.blank-block)')];
    const block = blocks.find(element => element.getBoundingClientRect().bottom > top + 1);
    return { text: block?.textContent.trim(), offset: Math.round(block.getBoundingClientRect().top - top) };
  }, selector);
  await page.locator('#visual-editor').evaluate(element => { element.scrollTop = 1200; });
  const visualTop = await topParagraph('#visual-editor');
  expect(visualTop.text).not.toBe(paragraphs[0]);
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Hybrid', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const hybridTop = await topParagraph('#hybrid-editor');
  expect(hybridTop.text).toBe(visualTop.text);
  expect(Math.abs(hybridTop.offset - visualTop.offset)).toBeLessThanOrEqual(2);
  await expect(page.locator('.hybrid-block.active')).toContainText(visualTop.text.split(' with')[0]);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Visual', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect((await topParagraph('#visual-editor')).text).toBe(visualTop.text);
});

test('blank line actions delete or duplicate only the actual separator and undo exactly', async ({ page }) => {
  const source = 'Before\r\n \r\n\r\nAfter';
  await openDocument(page, source);
  const blank = page.locator('.blank-block').first();
  await blank.hover();
  await blank.getByRole('button', { name: / Actions$/ }).click();
  await blank.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
  expect(await savedSource(page)).toBe('Before\r\n \r\n \r\n\r\nAfter');
  await blank.hover();
  await blank.getByRole('button', { name: / Actions$/ }).click();
  await blank.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  expect(await savedSource(page)).toBe(source);
  await activateBlock(page, 1);
  await activeBlock(page).press('Control+z');
  expect(await savedSource(page)).toBe('Before\r\n \r\n \r\n\r\nAfter');
});

test('Hybrid menus handle outside clicks, boundary states, active formatting, shortcuts and Clear', async ({ page }) => {
  await openDocument(page, '# Heading\n\n**Bold** plain');
  const firstBlock = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  const secondBlock = page.locator('.hybrid-block:not(.blank-block)').nth(1);

  await firstBlock.hover();
  await firstBlock.getByRole('button', { name: / Actions$/ }).click();
  await expect(firstBlock.getByRole('menuitem', { name: 'Move Up', exact: true })).toBeDisabled();
  await expect(firstBlock.getByRole('menuitem', { name: 'Move Down', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');

  await secondBlock.hover();
  await secondBlock.getByRole('button', { name: / Actions$/ }).click();
  await expect(secondBlock.getByRole('menuitem', { name: 'Move Down', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');

  await firstBlock.hover();
  await firstBlock.getByRole('button', { name: /^Insert After Block/ }).click();
  await expect(firstBlock.locator('.hybrid-insert-menu')).toBeVisible();
  await page.locator('#document-path').click();
  await expect(firstBlock.locator('.hybrid-insert-menu')).toHaveCount(0);

  await activateBlock(page, 1);
  await expect(page.getByLabel('Paragraph Style')).toHaveValue('1');

  await activateBlock(page, 2);
  await activeBlock(page).press('Control+Home');
  await activeBlock(page).press('ArrowRight');
  await activeBlock(page).press('ArrowRight');
  await activeBlock(page).press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await activeBlock(page).press('Control+End');
  for (let count = 0; count < 5; count++) await activeBlock(page).press('Shift+ArrowLeft');
  await activeBlock(page).press('Control+b');
  expect(await savedSource(page)).toBe('# Heading\n\n**Bold** **plain**');
  await activeBlock(page).press('Control+b');
  expect(await savedSource(page)).toBe('# Heading\n\n**Bold** plain');

  await activeBlock(page).press('Control+a');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  expect(await savedSource(page)).toBe('# Heading\n\nBold plain');
});

test('Hybrid pointer drag reorders blocks and Ctrl+D duplicates active block', async ({ page }) => {
  await openDocument(page, 'First\n\nSecond\n\nThird');
  const first = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  const third = page.locator('.hybrid-block:not(.blank-block)').nth(2);
  await first.hover();
  const handle = first.getByRole('button', { name: 'Drag Block 1', exact: true });
  const handleBox = await handle.boundingBox();
  const thirdBox = await third.boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(thirdBox.x + 20, thirdBox.y + thirdBox.height - 2, { steps: 6 });
  await expect(page.locator('.block-drop-indicator')).toBeVisible();
  await page.mouse.up();
  expect(await savedSource(page)).toBe('\nSecond\n\nThird\nFirst\n');

  await activateBlock(page, 1);
  await activeBlock(page).press('Control+d');
  expect(await savedSource(page)).toBe('\nSecond\n\nSecond\n\nThird\nFirst\n');
});

test('Hybrid supports Smart URL Paste, cross-mode shortcuts and Alt+Up/Down block movement', async ({ page }) => {
  await openDocument(page, 'First line\n\nSecond word here\n\nThird line');
  await activateBlock(page, 2);
  await activeBlock(page).press('Control+Home');
  for (let i = 0; i < 6; i++) await activeBlock(page).press('Shift+ArrowRight');
  await activeBlock(page).evaluate(element => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://example.com');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  expect(await savedSource(page)).toBe('First line\n\n[Second](https://example.com) word here\n\nThird line');

  await activateBlock(page, 1);
  await activeBlock(page).press('Control+End');
  for (let i = 0; i < 4; i++) await activeBlock(page).press('Shift+ArrowLeft');
  await page.keyboard.press('Control+e');
  expect(await savedSource(page)).toContain('First `line`');

  await page.keyboard.press('Control+Shift+x');
  await page.keyboard.press('Alt+ArrowDown');
  const reordered = await savedSource(page);
  expect(reordered.indexOf('Second')).toBeLessThan(reordered.indexOf('First'));
});

test('Hybrid Shift+Click and marquee select multiple blocks for batch Move, Duplicate and Delete', async ({ page }) => {
  await openDocument(page, 'Alpha\n\nBeta\n\nGamma');
  const first = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  const second = page.locator('.hybrid-block:not(.blank-block)').nth(1);

  await first.hover();
  await first.getByRole('button', { name: 'Drag Block 1', exact: true }).click({ modifiers: ['Shift'] });
  await second.hover();
  await second.getByRole('button', { name: 'Drag Block 3', exact: true }).click({ modifiers: ['Shift'] });
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');

  await page.getByRole('button', { name: 'Move Selected Down', exact: true }).click();
  expect(await savedSource(page)).toBe('Gamma\n\nAlpha\n\nBeta');

  await page.getByRole('button', { name: 'Duplicate Selected', exact: true }).click();
  expect(await savedSource(page)).toBe('Gamma\n\nAlpha\n\nBeta\n\nAlpha\n\nBeta');

  const hybridRect = await page.locator('#hybrid-editor').boundingBox();
  const topBlockRect = await page.locator('.hybrid-block:not(.blank-block)').nth(0).boundingBox();
  await page.mouse.move(hybridRect.x + 10, topBlockRect.y + 4);
  await page.mouse.down();
  await page.mouse.move(hybridRect.x + 12, topBlockRect.y + 20, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Delete Selected', exact: true }).click();
  expect(await savedSource(page)).toBe('Alpha\n\nBeta\n\nAlpha\n\nBeta');
});

test('Hybrid marquee keeps blocks that scroll out of view and follows scrolling', async ({ page }) => {
  // More than 60 blocks, so the ones off screen are drawn while scrolling.
  await openDocument(page, Array.from({ length: 80 }, (_, index) => `Paragraph ${index + 1}`).join('\n\n'));
  const selected = () => page.locator('.hybrid-block.multi-selected').evaluateAll(items => items.map(item => Number(item.textContent.match(/Paragraph (\d+)/)?.[1])).filter(Boolean));
  const expectRange = async () => {
    const numbers = await selected();
    expect(numbers).toEqual(Array.from({ length: numbers.length }, (_, index) => index + 1));
    return numbers.length;
  };
  const box = await page.locator('#hybrid-editor').boundingBox();
  const firstBox = await page.locator('.hybrid-block:not(.blank-block)').first().boundingBox();
  await page.mouse.move(box.x + 3, firstBox.y - 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 4, box.y + 250, { steps: 4 });
  const beforeScroll = await expectRange();
  expect(beforeScroll).toBeGreaterThan(2);

  await page.mouse.wheel(0, 900);
  await expect.poll(async () => (await selected()).length).toBeGreaterThan(beforeScroll + 8);
  await page.mouse.move(box.x + 4, box.y + 253);
  const scrolled = await expectRange();
  await page.mouse.wheel(0, -900);
  await expect.poll(async () => (await selected()).length).toBeLessThan(scrolled);
  expect(await expectRange()).toBeLessThanOrEqual(beforeScroll + 1);
  await page.mouse.up();
});

test('Hybrid aligns divider handles, places cursor near click, toggles tasks directly and opens links', async ({ page }) => {
  await openDocument(page, 'Above line\n\n---\n\nAlpha beta **gamma** delta\n\n- [ ] Task one\n- [ ] Task two\n\nSee [Nexus](https://nexusmods.com) link');

  const hrBlock = page.locator('.hybrid-block:not(.blank-block)').nth(1);
  await hrBlock.hover();
  const hrBox = await hrBlock.locator('hr').boundingBox();
  const hrHandleBox = await hrBlock.getByRole('button', { name: 'Drag Block 3', exact: true }).boundingBox();
  expect(Math.abs((hrHandleBox.y + hrHandleBox.height / 2) - (hrBox.y + hrBox.height / 2))).toBeLessThanOrEqual(4);

  const linkBlock = page.locator('.hybrid-block:not(.blank-block)').nth(4);
  await linkBlock.locator('.hybrid-preview a').hover();
  const popover = page.locator('.hybrid-link-popover');
  await expect(popover).toBeVisible();
  await popover.getByRole('button', { name: 'Open Link', exact: true }).click();
  expect(await page.evaluate(() => window.hybridDesktop.openedUrls)).toEqual(['https://nexusmods.com']);

  const taskBlock = page.locator('.hybrid-block:not(.blank-block)').nth(3);
  await taskBlock.locator('.hybrid-preview input[type="checkbox"]').nth(1).click();
  expect(await savedSource(page)).toContain('- [ ] Task one\n- [x] Task two');
  await activateBlock(page, 4);
  await taskBlock.locator('.hybrid-live-checkbox').click();
  expect(await savedSource(page)).toContain('- [ ] Task one\n- [ ] Task two');

  const paraBlock = page.locator('.hybrid-block:not(.blank-block)').nth(2);
  const paraBox = await paraBlock.locator('.hybrid-preview').boundingBox();
  await page.mouse.click(paraBox.x + 80, paraBox.y + paraBox.height / 2);
  await expect(activeBlock(page)).toBeFocused();
  await page.keyboard.insertText('|');
  const edited = await savedSource(page);
  expect(edited.indexOf('|')).toBeGreaterThan(edited.indexOf('Alpha'));
});

test('Hybrid supports Enter list/callout continuation, Tab indent, slash filtering, incremental DOM and Turn Into/Wrap/Bubble', async ({ page }) => {
  await openDocument(page, '- Item one\n\nStay untouched\n\nFinal block');
  await page.locator('#format-show-all').click();

  await activateBlock(page, 1);
  await activeBlock(page).press('Control+End');
  await activeBlock(page).press('Enter');
  await page.keyboard.insertText('Child');
  await activeBlock(page).press('Tab');
  await expect(activeBlock(page)).toContainText('  - Child');
  await activeBlock(page).press('Shift+Tab');
  await expect(activeBlock(page)).toContainText('- Child');
  await activeBlock(page).press('Enter');
  await activeBlock(page).press('Enter');

  // Record middle block DOM reference and switch in place without splitting to verify incremental stability
  await activateBlock(page, 3);
  await page.evaluate(() => {
    window.__middleShell = document.querySelectorAll('.hybrid-block:not(.blank-block)')[1];
  });
  await activeBlock(page).press('Control+End');
  await page.keyboard.insertText(' edited');
  await activateBlock(page, 1);
  expect(await page.evaluate(() => document.querySelectorAll('.hybrid-block:not(.blank-block)')[1] === window.__middleShell)).toBe(true);

  // Slash alias filter inside block
  await activateBlock(page, 3);
  await activeBlock(page).press('Control+End');
  await activeBlock(page).press('Enter');
  await page.keyboard.insertText('/h2');
  await expect(page.locator('.hybrid-slash-menu')).toBeVisible();
  await activeBlock(page).press('Enter');
  expect(await savedSource(page)).toContain('## Heading');

  // Bubble bar formatting + Turn Into from Block Actions
  await activateBlock(page, 2);
  await activeBlock(page).press('Control+a');
  const bubble = page.locator('.bubble-menu');
  await expect(bubble).toBeVisible();
  await bubble.getByRole('button', { name: 'Strikethrough Selection', exact: true }).click();
  expect(await savedSource(page)).toContain('~~Stay untouched~~');

  const midBlock = page.locator('.hybrid-block:not(.blank-block)').nth(1);
  await midBlock.hover();
  await midBlock.getByRole('button', { name: / Actions$/ }).click();
  await midBlock.getByRole('menuitem', { name: 'Turn Into ▸', exact: true }).click();
  await page.locator('.hybrid-turn-menu').getByRole('menuitem', { name: 'Quote', exact: true }).click();
  expect(await savedSource(page)).toContain('> ~~Stay untouched~~');

  // Multi-block Wrap In + Delete key
  const b1 = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  const b2 = page.locator('.hybrid-block:not(.blank-block)').nth(1);
  await b1.hover();
  await b1.getByRole('button', { name: /^Drag Block/ }).click({ modifiers: ['Shift'] });
  await b2.hover();
  await b2.getByRole('button', { name: /^Drag Block/ }).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Wrap Selected Blocks', exact: true }).click();
  await page.locator('.multi-wrap-menu').getByRole('menuitem', { name: 'Callout', exact: true }).click();
  expect(await savedSource(page)).toContain('> [!note]');

  const wrapped = page.locator('.hybrid-block:not(.blank-block)').first();
  await wrapped.hover();
  await wrapped.getByRole('button', { name: /^Drag Block/ }).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  expect(await savedSource(page)).not.toContain('> [!note]');
});

test('Hybrid Alt+Up and Alt+Down move the active block past a divider', async ({ page }) => {
  await openDocument(page, 'P1\n\n---\n\nP2\n\nP3\n');
  await activateBlock(page, 1);
  await activeBlock(page).press('Alt+ArrowDown');
  expect(await savedSource(page)).toBe('---\n\nP1\n\nP2\n\nP3\n');
  await activateBlock(page, 3);
  await activeBlock(page).press('Alt+ArrowUp');
  expect(await savedSource(page)).toBe('---\n\nP2\n\nP1\n\nP3\n');
});

test('Hybrid Wrap In Centered Block gives each selected block its own wrapper', async ({ page }) => {
  await openDocument(page, 'Alpha\n\nBeta\n\nGamma\n');
  await page.locator('#format-show-all').click();
  for (const index of [0, 1]) {
    const block = page.locator('.hybrid-block:not(.blank-block)').nth(index);
    await block.hover();
    await block.getByRole('button', { name: /^Drag Block/ }).click({ modifiers: ['Shift'] });
  }
  await page.getByRole('button', { name: 'Wrap Selected Blocks', exact: true }).click();
  await page.locator('.multi-wrap-menu').getByRole('menuitem', { name: 'Centered Block', exact: true }).click();
  expect(await savedSource(page)).toBe('<div style="text-align: center">\n\nAlpha\n\n</div>\n\n<div style="text-align: center">\n\nBeta\n\n</div>\n\nGamma\n');
});

test('Hybrid Turn Into keeps a centered block centered inside a quote, and centers a quote inside it', async ({ page }) => {
  await openDocument(page, 'Alpha\n\n<div style="text-align: center">\n\n*Centered* [***Link***](https://example.com)\n\n</div>\n\n> Quoted\n');
  await page.locator('#format-show-all').click();
  const turnInto = async (index, name) => {
    const block = page.locator('.hybrid-block:not(.blank-block)').nth(index);
    await block.hover();
    await block.getByRole('button', { name: / Actions$/ }).click();
    await block.getByRole('menuitem', { name: 'Turn Into ▸', exact: true }).click();
    await page.locator('.hybrid-turn-menu').getByRole('menuitem', { name, exact: true }).click();
  };
  await turnInto(1, 'Quote');
  await turnInto(2, 'Centered Block');
  expect(await savedSource(page)).toBe('Alpha\n\n> <div style="text-align: center">\n>\n> *Centered* [***Link***](https://example.com)\n>\n> </div>\n\n> <div style="text-align: center">\n>\n> Quoted\n>\n> </div>\n');
});

test('Hybrid handles 4-backtick code blocks containing triple backticks and hash comments without breaking live preview', async ({ page }) => {
  const b3 = '\x60'.repeat(3);
  const b4 = '\x60'.repeat(4);
  const doc = [
    b4,
    'Code',
    `${b3}Code inside code${b3}`,
    b3,
    '# Not a heading',
    'More Code',
    b4,
    '',
    '# Real Heading',
  ].join('\n');

  await openDocument(page, doc);
  await expect(page.locator('.hybrid-block:not(.blank-block)')).toHaveCount(2);
  await expect(page.locator('.hybrid-preview pre code')).toContainText(`${b3}Code inside code${b3}`);
  await expect(page.locator('.hybrid-preview h1')).toHaveText('Real Heading');

  // Activate the 4-backtick code block and verify interior lines stay styled as code, not fences or headings.
  await activateBlock(page, 1);
  await expect(activeBlock(page)).toContainText(`${b3}Code inside code${b3}`);
  await expect(page.locator('.hybrid-line-code')).toHaveCount(7);
  await expect(page.locator('.hybrid-live-fence')).toHaveCount(1);
  await expect(page.locator('.hybrid-line-h1')).toHaveCount(0);

  await activeBlock(page).press('Escape');
  await expect(page.locator('.hybrid-preview pre code')).toContainText('More Code');
});

test('Hybrid Shift+Delete deletes active block, Esc navigates items, and marquee Alt+Up/Down moves blocks and lists', async ({ page }) => {
  await openDocument(page, 'First\n\n- Item A\n- Item B\n\nSecond\n\nThird\n');

  // Shift+Delete removes active block and puts caret into the next block.
  await activateBlock(page, 1);
  await activeBlock(page).press('Shift+Delete');
  expect(await savedSource(page)).toBe('- Item A\n- Item B\n\nSecond\n\nThird\n');

  // Esc selects only the current list item (not the whole list); ArrowDown steps item-by-item; Enter returns to edit mode.
  await activeBlock(page).click();
  await expect(activeBlock(page)).toBeFocused();
  await activeBlock(page).press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
  const listBlock = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  await expect(listBlock).not.toHaveClass(/multi-selected/);
  await expect(listBlock.locator('li').nth(0)).toHaveClass(/block-multi-selected/);
  await expect(listBlock.locator('li').nth(1)).not.toHaveClass(/block-multi-selected/);

  await page.keyboard.press('ArrowDown');
  await expect(listBlock.locator('li').nth(1)).toHaveClass(/block-multi-selected/);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.hybrid-block:not(.blank-block)').nth(1)).toHaveClass(/multi-selected/);
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
  await expect(page.locator('.hybrid-block:not(.blank-block)').nth(1)).toHaveClass(/multi-selected/);
  await page.keyboard.press('Enter');
  await expect(activeBlock(page)).toBeFocused();
  await expect(activeBlock(page)).toContainText('Second');
  await activeBlock(page).press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeHidden();

  // Left-gutter marquee across Item A + Item B + Second, then move down and back up via Alt+ArrowDown / Alt+ArrowUp.
  const hybridRect = await page.locator('#hybrid-editor').boundingBox();
  const listRect = await listBlock.boundingBox();
  const secondRect = await page.locator('.hybrid-block:not(.blank-block)').nth(1).boundingBox();
  await page.mouse.move(hybridRect.x + 8, listRect.y + 4);
  await page.mouse.down();
  await page.mouse.move(hybridRect.x + 10, secondRect.y + 10, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.multi-block-count')).toHaveText('3 Blocks');

  await page.keyboard.press('Alt+ArrowDown');
  expect(await savedSource(page)).toBe('Third\n\n- Item A\n- Item B\n\nSecond\n');
  await expect(page.locator('.multi-block-count')).toHaveText('3 Blocks');

  await page.keyboard.press('Alt+ArrowUp');
  expect(await savedSource(page)).toBe('- Item A\n- Item B\n\nSecond\n\nThird\n');
});

test('Hybrid highlights only current item across checkboxes, bullet lists, and numbered lists and supports Ctrl+/ Turn Into', async ({ page }) => {
  await openDocument(page, '- [ ] Task A\n- [ ] Task B\n\n- Bullet A\n- Bullet B\n\n1. Num A\n2. Num B\n');

  for (const [blockIdx, secondText] of [[1, 'Task B'], [2, 'Bullet B'], [3, 'Num B']]) {
    const shell = page.locator('.hybrid-block:not(.blank-block)').nth(blockIdx - 1);
    await activateBlock(page, blockIdx);
    await activeBlock(page).press('ArrowDown');
    await expect(shell).toHaveClass(/list-block/);
    await expect(shell).toHaveCSS('box-shadow', 'none');
    await expect(shell.locator('.cm-line.hybrid-active-item')).toHaveCount(1);
    await expect(shell.locator('.cm-line.hybrid-active-item')).toContainText(secondText);

    await activeBlock(page).press('Escape');
    await expect(shell).not.toHaveClass(/multi-selected/);
    await expect(shell.locator('li').nth(0)).not.toHaveClass(/block-multi-selected/);
    await expect(shell.locator('li').nth(1)).toHaveClass(/block-multi-selected/);
    await page.keyboard.press('Escape');
  }

  // Per-item Alt+Up, Shift+Delete, and Ctrl+/ Turn Into inside the task list.
  await activateBlock(page, 1);
  await activeBlock(page).press('ArrowDown');
  await activeBlock(page).press('Alt+ArrowUp');
  expect(await savedSource(page)).toBe('- [ ] Task B\n- [ ] Task A\n\n- Bullet A\n- Bullet B\n\n1. Num A\n2. Num B\n');

  await activeBlock(page).press('Control+/');
  const turnMenu = page.locator('.hybrid-turn-standalone');
  await expect(turnMenu).toBeVisible();
  await turnMenu.getByRole('menuitem', { name: 'Heading 2', exact: true }).click();
  expect(await savedSource(page)).toBe('## Task B\n\n- [ ] Task A\n\n- Bullet A\n- Bullet B\n\n1. Num A\n2. Num B\n');

  // Ctrl+/ on the remaining task item turns it via Shift+Delete on Bullet B.
  await activateBlock(page, 2);
  await activeBlock(page).press('Shift+Delete');
  expect(await savedSource(page)).toBe('## Task B\n\n- Bullet A\n- Bullet B\n\n1. Num A\n2. Num B\n');
});

test('Hybrid multi-block Turn Into preserves scroll position, slash filterbar works, Ctrl+U underlines, and Ctrl+Z keeps block selection', async ({ page }) => {
  const many = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n\n') + '\n';
  await openDocument(page, many);

  await page.evaluate(() => { document.querySelector('#hybrid-editor').scrollTop = 950; });
  const scrollBefore = await page.evaluate(() => document.querySelector('#hybrid-editor').scrollTop);
  expect(scrollBefore).toBeGreaterThan(200);

  // Multi-block Turn Into preserves scrollTop and updates all selected blocks.
  const line25 = page.locator('.hybrid-block:not(.blank-block)').nth(24);
  await line25.locator('.hybrid-preview').click();
  await activeBlock(page).press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');
  await page.keyboard.press('Control+/');
  const turnFilter = page.locator('.hybrid-turn-standalone .block-menu-filter');
  await expect(turnFilter).toBeFocused();
  await turnFilter.fill('Heading 3');
  await turnFilter.press('Enter');

  const scrollAfter = await page.evaluate(() => document.querySelector('#hybrid-editor').scrollTop);
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(80);
  const srcAfterTurn = await savedSource(page);
  expect(srcAfterTurn).toContain('### Line 25\n\n### Line 26');

  // Ctrl+Z undoing block action preserves block selection mode.
  await page.keyboard.press('Control+z');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.keyboard.press('Escape');

  // Ctrl+U underlines text and renders both live preview mark and inactive <u> HTML.
  await openDocument(page, 'First line\nSecond line\n\nAlpha\n');
  await activateBlock(page, 1);
  await activeBlock(page).press('Home');
  await activeBlock(page).press('Shift+End');
  await activeBlock(page).press('Control+u');
  await expect(activeBlock(page)).toContainText('<u>First line</u>');
  await activeBlock(page).press('ArrowDown');
  await expect(page.locator('#hybrid-blocks .cm-line .hybrid-live-underline')).toHaveText('First line');
  await activeBlock(page).press('Escape');
  await expect(page.locator('.hybrid-preview u').first()).toHaveText('First line');

  // Hybrid slash menu has synced filter searchbar.
  await openDocument(page, 'Alpha\n\nBeta\n');
  await activateBlock(page, 2);
  await activeBlock(page).press('Control+a');
  await activeBlock(page).pressSequentially('/quote');
  const slashMenu = page.locator('.hybrid-slash-menu');
  await expect(slashMenu).toBeVisible();
  await expect(slashMenu.locator('.block-menu-filter')).toHaveValue('quote');
  await expect(slashMenu.getByRole('menuitem', { name: 'Quote', exact: true })).toBeVisible();
  await activeBlock(page).press('Enter');
  await expect(activeBlock(page)).toContainText('> ');
});

test('Hybrid supports drag handle Escape block selection, Shift+Alt container skip, Callout submenu, and search highlights', async ({ page }) => {
  await openDocument(page, 'Mover\n\n> [!note]\n> Inside\n\nAfter');
  await page.locator('#format-show-all').click();

  // Click drag handle -> Escape selects block.
  const first = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  await first.hover();
  await first.getByRole('button', { name: 'Drag Block 1', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');

  // Alt+Down steps Mover into Callout; Shift+Alt+Up/Down skips containers.
  await page.keyboard.press('Enter');
  await activeBlock(page).press('Alt+ArrowDown');
  expect(await savedSource(page)).toContain('> [!note]\n> Mover\n>\n> Inside');
  await activeBlock(page).press('Alt+ArrowUp');
  expect(await savedSource(page)).toContain('Mover\n\n> [!note]\n> Inside');
  await activeBlock(page).click();
  await activeBlock(page).press('Shift+Alt+ArrowDown');
  const skipped = await savedSource(page);
  expect(skipped.indexOf('> [!note]')).toBeLessThan(skipped.indexOf('Mover'));

  // Insert menu Callout submenu + filtered Callout: Danger.
  const targetBlock = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  await targetBlock.hover();
  await targetBlock.getByRole('button', { name: /^Insert After Block/ }).click();
  const calloutOpt = page.locator('.hybrid-insert-menu').getByRole('menuitem', { name: 'Callout', exact: true });
  await calloutOpt.hover();
  await expect(page.locator('.callout-submenu')).toBeVisible();
  await page.locator('.callout-submenu').getByRole('menuitem', { name: 'Danger', exact: true }).click();
  expect(await savedSource(page)).toContain('> [!danger] Danger\n> Callout text');

  // Regex capture group highlighting across inactive preview and active CodeMirror block.
  await activateBlock(page, 1);
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await page.getByRole('button', { name: 'Use Regular Expression', exact: true }).click();
  await page.getByLabel('Find Text', { exact: true }).fill('(Callout) (text)');
  await expect(page.locator('#find-groups .find-group-pill')).toHaveCount(2);
  await expect(page.locator('#hybrid-blocks .search-match')).toHaveCount(1);
  await expect(page.locator('#hybrid-blocks .search-group-1')).toHaveText('Callout');
  await expect(page.locator('#hybrid-blocks .search-group-2')).toHaveText('text');
});

// ==> Section 4 - Style Presets <==
test('style presets save a heading style and apply it to one or every block of that type in Visual and Hybrid', async ({ page }) => {
  const styled = '### **<span style="color: #e6a050"><span style="font-family: Comic Sans MS">Door Modes</span></span>**';
  const source = `${styled}

Body text.

### Secret Doors

> ### Quoted

### Settings
`;
  await openDocument(page, source, 'visual');
  await page.locator('#format-show-all').click();
  await page.locator('.tiptap h3').first().hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Style Presets…', exact: true }).click();
  await page.locator('.style-presets-menu').getByRole('menuitem', { name: 'Save Style as Preset…' }).click();
  await expect(page.locator('#dialog-input')).toHaveValue('Comic Sans MS H3');
  await page.locator('#dialog-input').fill('Enshrouded H3');
  await page.getByRole('button', { name: 'Save for Any', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.hybridDesktop.stylePresets?.presets.map(preset => [preset.name, preset.blockType, preset.flavor]))).toEqual([['Enshrouded H3', 'h3', 'any']]);

  await page.locator('.tiptap h3').nth(1).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Style Presets…', exact: true }).click();
  await page.locator('.style-presets-menu').getByRole('menuitem', { name: 'Apply Enshrouded H3', exact: true }).click();
  await expect(page.locator('.tiptap h3').nth(1).locator('strong span[style*="Comic Sans MS"]')).toHaveText('Secret Doors');
  await expect(page.locator('.tiptap h3').nth(3)).not.toContainText('Comic', { useInnerText: true });
  expect((await savedSource(page)).split(/\n/)[4]).toBe(styled.replace('Door Modes', 'Secret Doors'));
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap h3').nth(1).locator('strong')).toHaveCount(0);

  // Applying clears the block's formatting first, its quote included.
  await page.locator('.tiptap blockquote h3').hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Style Presets…', exact: true }).click();
  await page.locator('.style-presets-menu').getByRole('menuitem', { name: 'Apply Enshrouded H3', exact: true }).click();
  await expect(page.locator('.tiptap blockquote')).toHaveCount(0);
  await expect(page.locator('.tiptap h3').nth(2).locator('strong span[style*="Comic Sans MS"]')).toHaveText('Quoted');
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap blockquote h3')).toHaveText('Quoted');

  // A selected block (handle, then Escape) offers presets in its handle menu and in the selection bar.
  await page.locator('.tiptap h3').nth(1).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.locator('.multi-block-bar .multi-wrap-button').click();
  await expect(page.locator('.multi-wrap-menu [role="menuitem"]').first()).toHaveText('Toggle');
  await expect(page.locator('.multi-wrap-menu [role="menuitem"]').first().locator('svg')).toHaveCount(1);
  await page.locator('.multi-block-bar .multi-wrap-button').click();
  await page.locator('.tiptap h3').nth(1).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Style Presets…', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.multi-block-bar').getByRole('button', { name: 'Style Presets', exact: true }).click();
  await page.locator('.style-presets-menu').getByRole('menuitem', { name: 'Apply Enshrouded H3', exact: true }).click();
  await expect(page.locator('.tiptap h3').nth(1).locator('strong span[style*="Comic Sans MS"]')).toHaveText('Secret Doors');
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap h3').nth(1).locator('strong')).toHaveCount(0);

  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  const secret = page.locator('.hybrid-block:not(.blank-block)').nth(2);
  await secret.hover();
  await secret.locator('.hybrid-block-controls button').first().click();
  await page.keyboard.press('Escape');
  await page.locator('.multi-block-bar').getByRole('button', { name: 'Style Presets', exact: true }).click();
  await expect(page.locator('.style-presets-menu').getByRole('menuitem', { name: 'Apply Enshrouded H3', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.hybrid-block:not(.blank-block)').nth(2).hover();
  await page.locator('.hybrid-block:not(.blank-block)').nth(2).getByRole('button', { name: / Actions$/ }).click();
  await page.getByRole('menuitem', { name: 'Style Presets…', exact: true }).click();
  await page.locator('.style-presets-menu').getByRole('menuitem', { name: 'Apply Enshrouded H3 to All H3', exact: true }).click();
  // The preset was saved from an unquoted heading, so the quoted one loses its quote.
  await expect(page.locator('.fui-toast-card').last()).toContainText('3 H3 blocks restyled');
  expect(await savedSource(page)).toBe(`${styled}

Body text.

${styled.replace('Door Modes', 'Secret Doors')}

${styled.replace('Door Modes', 'Quoted')}

${styled.replace('Door Modes', 'Settings')}
`);

  await page.locator('#settings-open').click();
  await page.getByRole('tab', { name: 'Style Presets', exact: true }).click();
  const row = page.locator('.settings-preset-row');
  await expect(row.locator('.settings-preset-name')).toHaveValue('Enshrouded H3');
  await expect(row.locator('.settings-hint')).toHaveText('Bold · #e6a050 · Comic Sans MS');
  await row.getByRole('radio', { name: 'Steam', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.hybridDesktop.stylePresets.presets[0].flavor)).toBe('steam');
  await page.keyboard.press('Escape');
  await page.locator('.hybrid-block:not(.blank-block)').nth(2).hover();
  await page.locator('.hybrid-block:not(.blank-block)').nth(2).getByRole('button', { name: / Actions$/ }).click();
  await page.getByRole('menuitem', { name: 'Style Presets…', exact: true }).click();
  // A plain .md file has no BBCode format, so the Steam-only preset is not offered.
  await expect(page.locator('.style-presets-menu [role="menuitem"]')).toHaveCount(2);
  await expect(page.locator('.style-presets-menu')).not.toContainText('Apply');
  await expect(page.locator('.style-presets-menu')).toContainText('Manage Style Presets…');
});

test('Hybrid menus filter by BBCode format and headerless .mdbbcode does not force Nexus presets', async ({ page }) => {
  await openDocument(page, '---\nbbcodeFormat: steam\n---\n\nFirst block\n\nSecond block\n', 'hybrid', 'C:\\HybridSteam.mdbbcode');
  await page.evaluate(() => {
    window.hybridDesktop.stylePresets = {
      version: 1,
      presets: [{ id: 'p1', name: 'NexusOnly', blockType: 'paragraph', flavor: 'nexus', style: { bold: true } }],
    };
  });

  // Hybrid slash menu hides Steam-unsupported items while keeping Toggle and Image.
  await activateBlock(page, 1);
  await activeBlock(page).press('End');
  await activeBlock(page).press('Enter');
  await activeBlock(page).pressSequentially('/');
  await expect(page.locator('.hybrid-slash-menu')).toBeVisible();
  await expect(page.locator('.hybrid-slash-menu').getByRole('menuitem', { name: 'Toggle', exact: true })).toBeVisible();
  await expect(page.locator('.hybrid-slash-menu').getByRole('menuitem', { name: 'Task List', exact: true })).toHaveCount(0);
  await expect(page.locator('.hybrid-slash-menu').getByRole('menuitem', { name: 'Callout', exact: true })).toHaveCount(0);
  await expect(page.locator('.hybrid-slash-menu').getByRole('menuitem', { name: 'Centered Block', exact: true })).toHaveCount(0);
  await expect(page.locator('.hybrid-slash-menu').getByRole('menuitem', { name: 'Right-Aligned Block', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Hybrid Ctrl+/ Turn Into hides unsupported items, and Show All reveals them.
  await page.keyboard.press('Control+/');
  await expect(page.locator('.hybrid-turn-standalone')).toBeVisible();
  await expect(page.locator('.hybrid-turn-standalone').getByRole('menuitem', { name: 'Task List', exact: true })).toHaveCount(0);
  await expect(page.locator('.hybrid-turn-standalone').getByRole('menuitem', { name: 'Callout', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('#format-show-all').click();
  await expect(page.locator('#format-show-all')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+/');
  await expect(page.locator('.hybrid-turn-standalone').getByRole('menuitem', { name: 'Task List', exact: true })).toBeVisible();
  await expect(page.locator('.hybrid-turn-standalone').getByRole('menuitem', { name: 'Callout', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // Turning BBCode Format Off on a .mdbbcode file restores Markdown filtering and does not offer Nexus-only presets.
  await page.getByRole('group', { name: 'BBCode Format', exact: true }).getByRole('button', { name: 'Off', exact: true }).click();
  await expect(page.locator('#format-show-all')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.hybrid-block:not(.blank-block)').first().hover();
  await page.locator('.hybrid-block:not(.blank-block)').first().getByRole('button', { name: / Actions$/ }).click();
  await page.getByRole('menuitem', { name: 'Style Presets…', exact: true }).click();
  await expect(page.locator('.style-presets-menu')).not.toContainText('Apply NexusOnly');
});

test('MDBB-006 & MDBB-024: Hybrid excludes links/code/HTML from spellcheck and switches block selection on handle click + Esc', async ({ page }) => {
  const source = [
    'See [ext](https://example.com), [[WikiTarget|Alias]], `codeVal`, and <kbd>Tag</kbd> https://bare.example.com',
    '',
    '```js',
    'const codeLine = 1;',
    '```',
  ].join('\n');
  await openDocument(page, source, 'hybrid');

  // Inactive preview keeps spellcheck="false" on links, wikilinks, inline code, raw HTML, and code block.
  const firstBlock = page.locator('.hybrid-block:not(.blank-block)').nth(0);
  await expect(firstBlock.locator('.hybrid-preview a').nth(0)).toHaveAttribute('spellcheck', 'false');
  await expect(firstBlock.locator('.hybrid-preview a').nth(1)).toHaveAttribute('spellcheck', 'false');
  await expect(firstBlock.locator('.hybrid-preview .wiki-link')).toHaveAttribute('spellcheck', 'false');
  await expect(firstBlock.locator('.hybrid-preview code')).toHaveAttribute('spellcheck', 'false');
  await expect(firstBlock.locator('.hybrid-preview .raw-inline-html').nth(0)).toHaveAttribute('spellcheck', 'false');
  await expect(firstBlock.locator('.hybrid-preview .raw-inline-html').nth(1)).toHaveAttribute('spellcheck', 'false');

  // Active CodeMirror block attaches spellcheck="false" to live links, wikilinks, markers, inline code, bare URLs, and raw HTML.
  await activateBlock(page, 1);
  const cm = activeBlock(page);
  await expect(cm.locator('.hybrid-live-link')).toHaveAttribute('spellcheck', 'false');
  await expect(cm.locator('.hybrid-live-wiki-link')).toHaveAttribute('spellcheck', 'false');
  await expect(cm.locator('.hybrid-live-code')).toHaveAttribute('spellcheck', 'false');
  await expect(cm.locator('span[spellcheck="false"]', { hasText: /^<kbd>$/ })).toHaveCount(1);
  await expect(cm.locator('span[spellcheck="false"]', { hasText: 'https://bare.example.com' })).toHaveCount(1);
  const markerSpellchecks = await cm.locator('.hybrid-marker').evaluateAll(els => els.map(el => [el.textContent, el.getAttribute('spellcheck')]));
  expect(markerSpellchecks).toContainEqual(['](https://example.com)', 'false']);
  expect(markerSpellchecks).toContainEqual(['[[WikiTarget|', 'false']);
  expect(markerSpellchecks).toContainEqual(['`', 'false']);

  await activateBlock(page, 2);
  await expect(activeBlock(page).locator('.hybrid-line-code').first()).toHaveAttribute('spellcheck', 'false');

  // MDBB-024: Handle-click + Esc switches selection from block 0 to block 1, then second Esc exits cleanly.
  const secondBlock = page.locator('.hybrid-block:not(.blank-block)').nth(1);
  await firstBlock.hover();
  await firstBlock.getByRole('button', { name: 'Drag Block 1', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(firstBlock).toHaveClass(/multi-selected/);
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');

  await secondBlock.hover();
  await secondBlock.locator('.hybrid-block-controls > button.block-handle').click();
  await page.keyboard.press('Escape');
  await expect(firstBlock).not.toHaveClass(/multi-selected/);
  await expect(secondBlock).toHaveClass(/multi-selected/);
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');

  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeHidden();
});

test('MDBB-012: Ctrl+/ opens inline command menu when text is selected in Hybrid and keeps Turn Into on collapsed carets', async ({ page }) => {
  await openDocument(page, 'Hybrid Sample Text\n\nSecond Block');
  await page.locator('#format-show-all').click();
  await activateBlock(page, 1);
  await activeBlock(page).press('Control+Home');
  for (let i = 0; i < 6; i++) await activeBlock(page).press('Shift+ArrowRight');

  await expect(page.locator('.bubble-menu')).toBeVisible();
  await activeBlock(page).press('Control+/');
  const inlineMenu = page.locator('.hybrid-inline-menu');
  await expect(inlineMenu).toBeVisible();
  await expect(inlineMenu).toHaveAttribute('aria-label', 'Format Selection');
  await expect(page.locator('.bubble-menu')).toBeHidden();

  await inlineMenu.locator('.block-menu-filter').fill('Red');
  await inlineMenu.locator('.block-menu-filter').press('Enter');
  expect(await savedSource(page)).toBe('<span style="color: #dc4c4c">Hybrid</span> Sample Text\n\nSecond Block');

  // Collapsed caret falls back to block Turn Into.
  await activateBlock(page, 2);
  await activeBlock(page).press('Control+Home');
  await activeBlock(page).press('Control+/');
  await expect(page.locator('.hybrid-turn-standalone')).toBeVisible();
  await expect(page.locator('.hybrid-inline-menu')).toHaveCount(0);
  await expect(page.locator('.hybrid-turn-standalone').getByRole('menuitem', { name: 'Heading 2', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
});

// ==> Caret Across Modes <==
for (const [ending, newline] of [['Unix', '\n'], ['Windows', '\r\n']]) test(`the caret stays on the same word through every mode, and View In Source selects the passage (${ending} line endings)`, async ({ page }) => {
  const paragraphs = Array.from({ length: 60 }, (_, index) => `Paragraph ${index + 1} has **bold${index + 1}** words and a [link](https://example.com/${index + 1}) inside.`);
  const source = `---\ntitle: Test\n---\n${paragraphs.join('\n\n')}\n`.replaceAll('\n', newline);
  await openDocument(page, source, 'visual');
  await page.locator('.tiptap p').nth(40).scrollIntoViewIfNeeded();
  await page.locator('.tiptap strong', { hasText: 'bold41' }).dblclick();
  await page.keyboard.press('ArrowRight');
  const field = page.getByLabel('Markdown Source', { exact: true });
  const mode = name => page.getByRole('button', { name, exact: true }).click();
  const lines = source.replaceAll('\r\n', '\n');
  const sourceCaret = () => field.evaluate(element => ({ before: element.sourceField.value.slice(0, element.sourceField.selectionStart), focused: document.activeElement === element }));
  const expected = lines.slice(0, lines.indexOf('bold41') + 6);

  await mode('Source');
  await expect.poll(async () => (await sourceCaret()).focused).toBe(true);
  expect((await sourceCaret()).before).toBe(expected);
  expect(await field.evaluate(element => element.sourceField.scrollTop)).toBeGreaterThan(200);

  await mode('Hybrid');
  await expect(page.locator('.hybrid-block.active')).toContainText('Paragraph 41');
  await expect(page.locator('.hybrid-block.active')).toBeInViewport();
  await mode('Source');
  expect((await sourceCaret()).before).toBe(expected);

  await mode('Visual');
  await page.keyboard.type('!');
  await expect(page.locator('.tiptap p').nth(40)).toHaveText('Paragraph 41 has bold41! words and a link inside.');
  await expect(page.locator('.tiptap p').nth(40)).toBeInViewport();

  await page.locator('.tiptap a', { hasText: 'link' }).nth(40).dblclick();
  await page.locator('.bubble-menu').getByRole('button', { name: 'View Selection In Source', exact: true }).click();
  await expect(field).toBeVisible();
  expect(await field.evaluate(element => element.sourceField.value.slice(element.sourceField.selectionStart, element.sourceField.selectionEnd))).toBe('link');

  await mode('Hybrid');
  const block = page.locator('.hybrid-block.active');
  await block.hover();
  await block.getByRole('button', { name: / Actions$/ }).click();
  await block.getByRole('menuitem', { name: 'View In Source', exact: true }).click();
  expect((await sourceCaret()).before.endsWith('.\n\n')).toBe(true);
});

// ==> Table Layout <==
const tableMarkdown = (columns, rows) => {
  const row = make => `| ${Array.from({ length: columns }, (_, index) => make(index + 1)).join(' | ')} |`;
  return ['Intro', '', row(column => `Head ${column}`), row(() => '---'), ...Array.from({ length: rows }, (_, index) => row(column => `R${index + 1}C${column}`)), '', 'End', ''].join('\n');
};

for (const mode of ['visual', 'hybrid']) test(`table headers stay in view and wide tables use the page margins in ${mode}`, async ({ page }) => {
  const scroller = page.locator(`#${mode}-editor`);
  const read = () => scroller.evaluate(element => {
    const table = element.querySelector('table');
    const scroll = table.parentElement;
    const top = element.getBoundingClientRect().top;
    return {
      header: Math.round(table.rows[0].cells[0].getBoundingClientRect().top - top) || 0, tableTop: Math.round(table.getBoundingClientRect().top - top),
      visible: scroll.clientWidth, table: table.offsetWidth, scrolls: scroll.classList.contains('scrolls'),
      page: element.querySelector('.tiptap > p')?.closest(element.id === 'visual-editor' ? 'p' : '.hybrid-block').offsetWidth,
      sideways: element.scrollWidth > element.clientWidth,
    };
  });
  await page.setViewportSize({ width: 1700, height: 700 });
  await openDocument(page, tableMarkdown(3, 60), mode);
  await page.locator('#editor-primary').evaluate(element => { element.dataset.viewport = 'page'; });
  await expect.poll(async () => (await read()).page).toBeLessThanOrEqual(800);
  expect((await read()).table).toBeLessThanOrEqual(800);
  await scroller.evaluate(element => { element.scrollTop = 900; });
  await expect.poll(async () => (await read()).header).toBe(0);
  expect((await read()).tableTop).toBeLessThan(-500);

  await openDocument(page, tableMarkdown(9, 60), mode);
  await page.locator('#editor-primary').evaluate(element => { element.dataset.viewport = 'page'; });
  await expect.poll(async () => (await read()).visible).toBe(1080);
  expect(await read()).toMatchObject({ scrolls: false, sideways: false, table: 1080 });

  // Too narrow for the table: it scrolls sideways in place, and its header still freezes.
  await page.setViewportSize({ width: 900, height: 700 });
  await expect.poll(async () => (await read()).scrolls).toBe(true);
  expect((await read()).sideways).toBe(false);
  await scroller.evaluate(element => { element.scrollTop = 900; });
  await expect.poll(async () => (await read()).header).toBe(0);
  await scroller.evaluate(element => { element.scrollTop = 0; });
  await expect.poll(async () => { const { header, tableTop } = await read(); return header === tableTop; }).toBe(true);
});

// ==> Mermaid Diagrams <==
const mermaidMarkdown = 'Intro\n\n```mermaid\nflowchart LR\n  A[Start] --> B[Finish]\n```\n\nEnd\n';
const diagramWidth = (page, selector) => page.locator(`${selector} .mermaid-picture`).evaluate(element => element.shadowRoot.querySelector('img').naturalWidth);

test('Visual shows Mermaid diagrams, opens their code to edit, and zooms them', async ({ page }) => {
  await openDocument(page, mermaidMarkdown, 'visual');
  const code = page.locator('#visual-editor .mermaid-block pre');
  await expect.poll(() => diagramWidth(page, '#visual-editor'), { timeout: 15000 }).toBeGreaterThan(80);
  await expect(code).toBeHidden();

  await page.locator('#visual-editor .mermaid-picture').hover();
  await page.getByRole('button', { name: 'Zoom Diagram' }).click();
  await expect(page.locator('.diagram-dialog')).toBeVisible();
  const level = page.locator('.diagram-level');
  const fitted = await level.textContent();
  await page.getByRole('button', { name: 'Zoom In' }).click();
  await expect(level).not.toHaveText(fitted);
  await page.keyboard.press('Escape');
  await expect(page.locator('.diagram-dialog')).toBeHidden();
  await expect(code).toBeHidden();

  await page.locator('#visual-editor .mermaid-picture').click();
  await expect(code).toBeVisible();
  await page.keyboard.press('Control+End');
  await expect(code).toBeHidden();
  await page.keyboard.press('ArrowUp');
  await expect(code).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.type(' -->');
  await expect(page.locator('#visual-editor .mermaid-error')).toContainText("can't be drawn");
  await page.keyboard.type(' C[More]');
  await expect(page.locator('#visual-editor .mermaid-error')).toHaveCount(0);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(mermaidMarkdown.replace('B[Finish]', 'B[Finish] --> C[More]'));
});

test('Hybrid previews show Mermaid diagrams and the slash menus add one', async ({ page }) => {
  await openDocument(page, mermaidMarkdown, 'hybrid');
  await expect.poll(() => diagramWidth(page, '#hybrid-editor'), { timeout: 15000 }).toBeGreaterThan(80);
  await expect(page.locator('#hybrid-editor .mermaid-block pre')).toBeHidden();
  await page.locator('#hybrid-editor .mermaid-picture').click();
  await expect(page.locator('#hybrid-editor .cm-content')).toContainText('A[Start]');

  await openDocument(page, '', 'visual');
  await page.locator('#target-extended').click();
  await page.locator('#visual-editor .tiptap').click();
  await page.keyboard.type('/mermaid');
  await page.keyboard.press('Enter');
  await expect.poll(() => diagramWidth(page, '#visual-editor')).toBeGreaterThan(80);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(/^```mermaid\nflowchart LR\n[^]*```\n?$/);
});

// ==> Math <==
const mathMarkdown = 'The value $x^2$ costs $5.\n\n$$\nE = mc^2\n$$\n\nEnd\n';
const drawnMath = (page, selector) => page.locator(selector).evaluate(element => element.shadowRoot?.querySelector('.katex-html')?.textContent ?? null);

test('Visual draws equations and edits them in place', async ({ page }) => {
  await openDocument(page, mathMarkdown, 'visual');
  const block = '#visual-editor .math-block';
  await expect.poll(() => drawnMath(page, block)).toContain('E');
  await expect.poll(() => drawnMath(page, '#visual-editor .math-inline')).toBe('x2');
  await page.locator('#visual-editor .math-inline').click();
  const input = page.getByRole('textbox', { name: 'LaTeX' });
  await expect(input).toHaveValue('x^2');
  await input.fill('\\frac{');
  await expect.poll(() => page.locator('#visual-editor .math-inline').evaluate(element => element.shadowRoot.textContent)).toContain('$\\frac{$');
  await input.fill('y_1');
  await expect.poll(() => drawnMath(page, '#visual-editor .math-inline')).toContain('y');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await page.keyboard.type('!');

  await page.locator(block).click();
  await expect(input).toHaveValue('E = mc^2');
  await input.press('End');
  await input.press('Enter');
  await page.keyboard.type('+ 1');
  await input.press('Escape');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' with $a+b$ and $5 or 10$ in');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('The value $y_1$! costs $5.\n\n$$\nE = mc^2\n+ 1\n$$\n\nEnd with $a+b$ and $5 or 10$ in\n');
});

test('new equations open for typing, and Hybrid previews draw them', async ({ page }) => {
  await openDocument(page, '', 'visual');
  await page.locator('#target-extended').click();
  await page.locator('#visual-editor .tiptap').click();
  await page.keyboard.type('/latex');
  await page.keyboard.press('Enter');
  const input = page.getByRole('textbox', { name: 'LaTeX' });
  await expect(input).toBeFocused();
  await page.keyboard.type('a^2');
  await page.keyboard.press('Escape');
  await expect.poll(() => drawnMath(page, '#visual-editor .math-block')).toBe('a2');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource(/^\$\$\na\^2\n\$\$\n?$/);

  await openDocument(page, '', 'visual');
  await page.locator('#visual-editor .tiptap').click();
  await page.keyboard.type('$$');
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#visual-editor .math-block')).toHaveCount(0);

  await openDocument(page, mathMarkdown, 'hybrid');
  await expect.poll(() => drawnMath(page, '#hybrid-editor .math-inline')).toBe('x2');
  await page.locator('#hybrid-editor .math-block').click();
  await expect(page.locator('#hybrid-editor .cm-content')).toContainText('E = mc^2');
});

const footnoteMarkdown = `First[^1] and again[^1] and named[^note].\n\n${'Filler text.\n\n'.repeat(60)}[^1]: The *first* note\n[^note]: Another\n`;

test('Visual footnotes: jump both ways, edit, and add from the Bubble Bar and slash menu', async ({ page }) => {
  await openDocument(page, footnoteMarkdown, 'visual');
  const reference = page.locator('#visual-editor .footnote-reference');
  const definition = page.locator('#visual-editor .footnote-definition');
  await expect(reference).toHaveCount(3);
  await expect(definition).toHaveCount(2);
  await expect(definition.first()).not.toBeInViewport();
  await reference.nth(1).click();
  await expect(definition.first()).toBeInViewport();
  await page.keyboard.type('Edited. ');
  await definition.first().locator('.footnote-label').click();
  await expect(reference.nth(1)).toBeInViewport();
  await page.keyboard.type('!');

  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await page.getByRole('button', { name: 'Add Footnote' }).click();
  await expect(definition).toHaveCount(3);
  await page.keyboard.type('New one');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const source = await page.locator('#markdown-source').evaluate(element => element.sourceField.value);
  expect(source).toContain('First[^1][^2] and again[^1]! and named[^note].');
  expect(source).toMatch(/\[\^1\]: Edited\. The \*first\* note\n\[\^note\]: Another\n\[\^2\]: New one\n$/);
});

test('/footnote adds a footnote in Visual, and typing its marker makes a reference', async ({ page }) => {
  await openDocument(page, 'Start\n', 'visual');
  await page.locator('#visual-editor .tiptap p').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' /footnote');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Note');
  await page.locator('#visual-editor .tiptap > p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' again[^1] not[^9]');
  await expect(page.locator('#visual-editor .footnote-reference')).toHaveCount(2);
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('Start [^1] again[^1] not\\[^9\\]\n\n[^1]: Note\n');
});

test('Hybrid footnotes: jump both ways without opening a block, and add one', async ({ page }) => {
  await openDocument(page, footnoteMarkdown);
  const reference = page.locator('.hybrid-preview .footnote-reference');
  const definition = page.locator('.hybrid-preview .footnote-definition');
  await page.locator('.hybrid-block').nth(2).click();
  await reference.first().click();
  await expect(definition.first()).toBeInViewport();
  await expect(definition.first()).toBeVisible();
  await definition.first().locator('.footnote-label').click();
  await expect(reference.first()).toBeInViewport();

  await page.locator('.hybrid-preview').first().click({ position: { x: 5, y: 8 } });
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await page.getByRole('button', { name: 'Add Footnote' }).click();
  await page.keyboard.type('New one');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  const source = await page.locator('#markdown-source').evaluate(element => element.sourceField.value);
  expect(source).toMatch(/^First\[\^2\]\[\^1\]/);
  expect(source).toMatch(/\[\^note\]: Another\n\[\^2\]: New one\n$/);
});

test('Visual opens a document with reference links, and the arrow keys go in and out of its definitions', async ({ page }) => {
  await openDocument(page, 'See [a][r] and [other](https://b.c).\n\n[r]: https://x.y\n[q]: https://q.q\n\nEnd\n', 'visual');
  await expect(page.locator('#visual-editor .tiptap a').first()).toHaveAttribute('href', 'https://x.y');
  const raw = page.locator('#visual-editor .raw-markdown');
  await expect(raw).toHaveCount(1);
  await page.locator('#visual-editor .tiptap > p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowDown');
  const code = page.getByRole('textbox', { name: 'Markdown Block Source' });
  await expect(code).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type('/new');
  await page.keyboard.press('ArrowDown');
  await expect(code).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(code).toHaveCount(0);
  await page.keyboard.type('The ');
  await expect(page.locator('#visual-editor .tiptap a').first()).toHaveAttribute('href', 'https://x.y/new');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await expect(code).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await expect(code).toHaveCount(0);
  await page.keyboard.type('!');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('See [a][r] and [other](https://b.c).!\n\n[r]: https://x.y/new\n[q]: https://q.q\n\nThe End\n');
});

test('raw Markdown edited into a paragraph becomes one, and links outlive their definition', async ({ page }) => {
  await openDocument(page, 'See [a][r].\n\n[r]: https://x.y\n', 'visual');
  await page.locator('#visual-editor .raw-markdown').click();
  const code = page.getByRole('textbox', { name: 'Markdown Block Source' });
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Now **bold**');
  await page.keyboard.press('Escape');
  await expect(code).toHaveCount(0);
  await expect(page.locator('#visual-editor .tiptap strong')).toHaveText('bold');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#markdown-source')).toHaveSource('See [a](https://x.y).\n\nNow **bold**\n');
});

const sourceDocument = `---
title: Notes # kept
---
# First

- a list item that is long enough to wrap onto a second row when the window is narrow, which it is here because this goes on

> quoted **bold** text with [a link](https://x.y)

## Second

Inside second

\`\`\`js
const a = 1;
\`\`\`

# Third

End
`;

test('Source colors Markdown, folds sections and code, and lines wrapped list rows up', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  await openDocument(page, sourceDocument, 'source');
  const field = page.locator('#markdown-source');
  const line = text => field.locator('.cm-line', { hasText: text }).first();
  const weight = locator => locator.evaluate(element => Number(getComputedStyle(element).fontWeight));
  // Front matter reads as YAML, not as a heading.
  expect(await weight(line('title: Notes').locator('span').first())).toBe(400);
  expect(await weight(line('# First').locator('span').last())).toBe(600);
  expect(await weight(line('quoted').locator('span', { hasText: 'bold' }))).toBe(700);

  const rows = await line('a list item').evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const lefts = [...range.getClientRects()].filter(rect => rect.width > 1);
    const text = element.firstChild.textContent.startsWith('- ') ? null : element;
    return { first: Math.min(...lefts.map(rect => rect.left)), last: lefts.at(-1).left, count: new Set(lefts.map(rect => Math.round(rect.top))).size, text: Boolean(text) };
  });
  expect(rows.count).toBeGreaterThan(1);
  expect(rows.last - rows.first).toBeGreaterThan(12);
  expect(rows.last - rows.first).toBeLessThan(22);

  const foldAt = async text => {
    const box = await line(text).boundingBox();
    await page.locator('#source-editor-wrap .cm-foldGutter').hover();
    const marks = page.locator('#source-editor-wrap .source-fold');
    for (const mark of await marks.all()) {
      const place = await mark.boundingBox();
      if (Math.abs(place.y - box.y) < 6) return mark.click();
    }
    throw new Error(`No fold at ${text}`);
  };
  await foldAt('## Second');
  await expect(line('Inside second')).toHaveCount(0);
  await expect(line('# Third')).toBeVisible();
  await expect(field).toHaveSource(sourceDocument);
  await page.getByRole('button', { name: 'Unfold', exact: true }).click();
  await expect(line('Inside second')).toBeVisible();
  await foldAt('```js');
  await expect(line('const a')).toHaveCount(0);
});

test('Source closes brackets, edits with several cursors as one step, and pastes over a whole large file', async ({ page }) => {
  await openDocument(page, 'one\ntwo\nthree\n', 'source');
  const field = page.locator('#markdown-source');
  await field.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.type('[x](y');
  await expect(field).toHaveSource('one[x](y)\ntwo\nthree\n');
  await page.keyboard.type(')');
  await expect(field).toHaveSource('one[x](y)\ntwo\nthree\n');
  await page.waitForTimeout(600);

  await page.keyboard.press('Control+Alt+ArrowDown');
  await page.keyboard.press('Control+Alt+ArrowDown');
  await expect(page.locator('#source-editor-wrap .cm-cursor')).toHaveCount(3);
  await page.keyboard.type('!?');
  await expect(field).toHaveSource('one[x](y)!?\ntwo!?\nthree!?\n');
  await page.keyboard.press('Control+z');
  await expect(field).toHaveSource('one[x](y)\ntwo\nthree\n');
  await page.keyboard.press('Control+y');
  await expect(field).toHaveSource('one[x](y)!?\ntwo!?\nthree!?\n');

  const long = Array.from({ length: 4000 }, (_, index) => `Line ${index}`).join('\n');
  await field.evaluate((element, text) => { element.sourceField.value = text; }, long);
  await page.keyboard.press('Control+a');
  const copied = await field.evaluate(element => {
    const data = new DataTransfer();
    element.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/plain');
  });
  expect(copied).toBe(long);
  await page.keyboard.type('x');
  await expect(field).toHaveSource('x');
});

test('Source keeps the line endings of a file it edits, and undoes across modes without changing them', async ({ page }) => {
  await openDocument(page, 'First\r\n\r\nSecond\r\n', 'source');
  const saved = () => page.evaluate(() => window.hybridDesktop.files[window.hybridDesktop.path].content);
  const field = page.locator('#markdown-source');
  await field.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await page.keyboard.press('Enter');
  await page.keyboard.type('new');
  await expect.poll(saved).toBe('First!\r\nnew\r\n\r\nSecond\r\n');
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.keyboard.press('Control+z');
  await expect.poll(saved).toBe('First\r\n\r\nSecond\r\n');
});

test('a lint fix in Source works on a file with Windows line endings and keeps them', async ({ page }) => {
  await openDocument(page, '# Title\r\n\r\nIntro\r\n\r\n##Bad\r\n\r\n##Other\r\n', 'source');
  await page.locator('#view-menu-toggle').click();
  await page.getByRole('button', { name: 'Dock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Lint' }).click();
  await page.getByRole('button', { name: 'Enable Linting', exact: true }).click();
  const saved = () => page.evaluate(() => window.hybridDesktop.files[window.hybridDesktop.path].content);
  await page.locator('#lint-list .lint-row', { hasText: 'MD018' }).click();
  await page.getByRole('button', { name: 'Fix MD018 On Line 5' }).click();
  await expect.poll(saved).toBe('# Title\r\n\r\nIntro\r\n\r\n## Bad\r\n\r\n##Other\r\n');
  await page.getByRole('button', { name: 'Fix MD018 On Line 7' }).click();
  await expect.poll(saved).toBe('# Title\r\n\r\nIntro\r\n\r\n## Bad\r\n\r\n## Other\r\n');
  await page.locator('#markdown-source').press('Control+z');
  await expect.poll(saved).toBe('# Title\r\n\r\nIntro\r\n\r\n## Bad\r\n\r\n##Other\r\n');
});
