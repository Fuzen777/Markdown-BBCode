// ==> Section 1 - Saved Files Against The Recorded Results <==
// Guards against silent damage: what reaches the disk after opening, editing, undoing and closing.
import { test, expect } from '@playwright/test';
import { EDIT_TARGET, isRecording, recordResult, recordedResult, safetyDocuments } from './file-safety/records.js';
import { closeWindow, openFiles, savedContent } from './file-safety/desktop.js';

const MODES = ['Visual', 'Hybrid', 'Source'];
const ADDED_TEXT = ' Added.';
const otherDocument = { name: 'Other.md', content: 'Another file.\n' };

const showMode = (page, mode) => page.getByRole('button', { name: mode, exact: true }).click();
const showTab = (page, name) => page.getByRole('tab', { name, exact: true }).click();

async function ready(page) { await expect(page.locator('html')).toHaveAttribute('data-ready', 'true'); }

/** Types at the end of the one paragraph every document has for it. */
async function editTarget(page, mode, content) {
  if (mode === 'Source') {
    const offset = content.replaceAll('\r\n', '\n').indexOf(EDIT_TARGET) + EDIT_TARGET.length;
    await page.locator('#markdown-source').evaluate((field, position) => { field.sourceField.focus(); field.sourceField.setSelectionRange(position, position); }, offset);
  } else if (mode === 'Hybrid') {
    await page.locator('#hybrid-blocks').getByText(EDIT_TARGET).last().click();
    await page.keyboard.press('End');
  } else {
    await page.locator('.tiptap').getByText(EDIT_TARGET).last().click();
    await page.keyboard.press('End');
  }
  await page.keyboard.type(ADDED_TEXT);
}

test('file safety: opening, switching modes and closing never writes a file', async ({ page }) => {
  await openFiles(page, safetyDocuments);
  await ready(page);
  for (const { name } of safetyDocuments) {
    await showTab(page, name);
    for (const mode of [...MODES, 'Hybrid', 'Visual', 'Source']) await showMode(page, mode);
  }
  expect(await closeWindow(page)).toBe(true);
  expect(await page.evaluate(() => window.safetyDesktop.saves)).toEqual([]);
  for (const { name, content } of safetyDocuments) expect(await savedContent(page, name), name).toBe(content);
});

for (const safetyDocument of safetyDocuments) {
  const { name, content } = safetyDocument;
  for (const mode of MODES) {
    test(`file safety: ${name} edited in ${mode} saves only the edit when the window closes at once`, async ({ page }) => {
      await openFiles(page, [safetyDocument, otherDocument], mode.toLowerCase());
      await ready(page);
      await editTarget(page, mode, content);
      expect(await closeWindow(page)).toBe(true);
      const saved = await savedContent(page, name);
      if (mode === 'Visual') {
        // Visual may normalize the Markdown around an edit, so its result is recorded.
        if (isRecording) recordResult('visualEdits', name, saved);
        expect(saved).toBe(recordedResult('visualEdits', name));
      } else {
        expect(saved).toBe(content.replace(EDIT_TARGET, EDIT_TARGET + ADDED_TEXT));
      }
    });

    test(`file safety: ${name} edited in ${mode} is unchanged after undoing across tabs and modes`, async ({ page }) => {
      await openFiles(page, [safetyDocument, otherDocument], mode.toLowerCase());
      await ready(page);
      await editTarget(page, mode, content);
      await showTab(page, otherDocument.name);
      await showTab(page, name);
      await showMode(page, MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
      for (let step = 0; step < 12; step++) await page.keyboard.press('Control+z');
      expect(await closeWindow(page)).toBe(true);
      expect(await savedContent(page, name)).toBe(content);
      expect(await savedContent(page, otherDocument.name)).toBe(otherDocument.content);
    });
  }
}

// ==> Section 2 - Files Changed Or Removed By Another Program <==
for (const mode of MODES) {
  test(`file safety: an edit in ${mode} never overwrites a file changed by another program`, async ({ page }) => {
    const safetyDocument = safetyDocuments.find(({ name }) => name === 'windows.md');
    await openFiles(page, [safetyDocument, otherDocument], mode.toLowerCase());
    await ready(page);
    const outsideContent = 'Written by another program.\r\n';
    await page.evaluate(changed => { window.safetyDesktop.files['C:\\Safety\\windows.md'] = { path: 'C:\\Safety\\windows.md', content: changed, revision: 'outside' }; }, outsideContent);
    await editTarget(page, mode, safetyDocument.content);
    expect(await closeWindow(page)).toBe(false);
    expect(await savedContent(page, 'windows.md')).toBe(outsideContent);
    // The edit itself stays in the recovery data.
    await expect.poll(() => page.evaluate(() => window.safetyDesktop.session.documents.find(({ id }) => id === 'windows.md').content)).toContain(EDIT_TARGET + ADDED_TEXT);
  });
}

test('file safety: an edit to a removed file stays in the recovery data and the window stays open', async ({ page }) => {
  const safetyDocument = safetyDocuments.find(({ name }) => name === 'rich.md');
  await openFiles(page, [safetyDocument, otherDocument], 'source');
  await ready(page);
  await page.evaluate(() => { delete window.safetyDesktop.files['C:\\Safety\\rich.md']; });
  await editTarget(page, 'Source', safetyDocument.content);
  expect(await closeWindow(page)).toBe(false);
  expect(await savedContent(page, 'rich.md')).toBeUndefined();
  await expect.poll(() => page.evaluate(() => window.safetyDesktop.session.documents.find(({ id }) => id === 'rich.md').content)).toContain(EDIT_TARGET + ADDED_TEXT);
});
