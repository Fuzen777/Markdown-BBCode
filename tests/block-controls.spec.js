// ==> Section 1 - Isolated Block Editor Harness <==
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/__block_harness', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><link rel="stylesheet" href="/src/style.css"></head><body><div id="host" style="margin:80px;height:500px;overflow:auto;border:1px solid #888"></div></body></html>' }));
  await page.goto('/__block_harness');
  await page.evaluate(async () => {
    const { Editor } = await import('/node_modules/.vite/deps/@tiptap_core.js');
    const { editorExtensions } = await import('/src/markdown.js');
    const { BlockControls } = await import('/src/block-controls.js');
    const host = document.querySelector('#host');
    window.blockEditor = new Editor({ element: host, extensions: editorExtensions, content: '<p>First</p><p>Second</p><p>Third</p>' });
    window.blockControls = new BlockControls(window.blockEditor, host);
  });
});

async function openBlockMenu(page, index = 0) {
  await page.locator('.tiptap > *').nth(index).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
}

// ==> Section 2 - Visual Block Operations <==
test('turn into, duplicate, delete and undo preserve the surrounding blocks', async ({ page }) => {
  await openBlockMenu(page);
  const controlsBox = await page.locator('.block-controls').boundingBox();
  const blockBox = await page.locator('.tiptap > *').first().boundingBox();
  expect(controlsBox.x + controlsBox.width).toBeLessThanOrEqual(blockBox.x);
  await expect(page.locator('.block-menu [role="separator"]')).toHaveCount(1);
  const menuItems = page.locator('.block-menu [role="menuitem"]');
  await expect(menuItems.locator('svg')).toHaveCount(await menuItems.count());
  await page.getByRole('menuitem', { name: 'Heading 1', exact: true }).click();
  await expect(page.locator('.tiptap h1')).toHaveText('First');
  await openBlockMenu(page);
  await page.getByRole('menuitem', { name: 'Duplicate Block', exact: true }).click();
  await expect(page.locator('.tiptap h1')).toHaveCount(2);
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap h1')).toHaveCount(1);
  await openBlockMenu(page, 1);
  await page.getByRole('menuitem', { name: 'Delete Block', exact: true }).click();
  await expect(page.locator('.tiptap')).toHaveText('FirstThird');
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap')).toHaveText('FirstSecondThird');
});

test('slash menu filters insertion types and supports keyboard selection and escape', async ({ page }) => {
  await page.evaluate(() => { window.blockEditor.commands.setContent('<p></p>'); window.blockEditor.commands.focus('start'); });
  await page.locator('.tiptap').pressSequentially('/heading 2');
  await expect(page.getByRole('menuitem', { name: 'Heading 2', exact: true })).toBeVisible();
  await page.locator('.tiptap').press('Enter');
  await page.locator('.tiptap').pressSequentially('Heading Text');
  await expect(page.locator('.tiptap h2')).toHaveText('Heading Text');
  await page.evaluate(() => { window.blockEditor.commands.setContent('<p></p>'); window.blockEditor.commands.focus('start'); });
  await page.locator('.tiptap').pressSequentially('/');
  await expect(page.locator('.block-menu')).toBeVisible();
  const slashItems = page.locator('.block-menu [role="menuitem"]');
  await expect(slashItems.locator('svg')).toHaveCount(await slashItems.count());
  await page.locator('.tiptap').press('ArrowDown');
  await page.locator('.tiptap').press('Escape');
  await expect(page.locator('.block-menu')).toBeHidden();
  await expect(page.locator('.tiptap')).toHaveText('/');
});

test('keyboard moves and pointer drag reorder entire enclosing blocks', async ({ page }) => {
  await page.locator('.tiptap p').nth(0).hover();
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  await handle.focus();
  await handle.press('Alt+ArrowDown');
  await expect(page.locator('.tiptap')).toHaveText('SecondFirstThird');
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap')).toHaveText('FirstSecondThird');
  await page.locator('.tiptap p').nth(0).hover();
  const handleBox = await handle.boundingBox();
  const targetBox = await page.locator('.tiptap p').nth(2).boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + 10, targetBox.y + targetBox.height - 2, { steps: 6 });
  await expect(page.locator('.block-drop-indicator')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.tiptap')).toHaveText('SecondThirdFirst');
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap')).toHaveText('FirstSecondThird');
});

test('moving next to a Centered Block keeps centering on the centered block only', async ({ page }) => {
  const topLevel = () => page.evaluate(() => window.blockEditor.getJSON().content.map(node => node.type === 'centerBlock' ? `center(${node.content.map(child => child.content?.[0]?.text).join(',')})` : node.content?.[0]?.text));
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<p>First</p><div style="text-align: center"><p>Centered</p></div><p>Third</p>');
    window.blockEditor.commands.focus();
    window.blockEditor.commands.setTextSelection(10);
  });
  const editorDom = page.locator('.tiptap');
  await editorDom.press('Alt+ArrowUp');
  expect(await topLevel()).toEqual(['center(Centered)', 'First', 'Third']);
  await editorDom.press('Alt+ArrowDown');
  await editorDom.press('Alt+ArrowDown');
  expect(await topLevel()).toEqual(['First', 'Third', 'center(Centered)']);
  await editorDom.press('Alt+ArrowUp');
  expect(await topLevel()).toEqual(['First', 'center(Centered)', 'Third']);
  await page.evaluate(() => window.blockEditor.commands.setTextSelection(2));
  await editorDom.press('Alt+ArrowDown');
  expect(await topLevel()).toEqual(['center(Centered)', 'First', 'Third']);

  const centered = page.locator('.tiptap div[style*="center"] p');
  await centered.hover();
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  const handleBox = await handle.boundingBox();
  const thirdBox = await page.locator('.tiptap > p').nth(1).boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(thirdBox.x + 10, thirdBox.y + thirdBox.height - 2, { steps: 6 });
  await page.mouse.up();
  expect(await topLevel()).toEqual(['First', 'Third', 'center(Centered)']);

  await page.locator('.tiptap > p').nth(0).hover();
  const firstHandleBox = await handle.boundingBox();
  const centeredBox = await centered.boundingBox();
  await page.mouse.move(firstHandleBox.x + firstHandleBox.width / 2, firstHandleBox.y + firstHandleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(centeredBox.x + 10, centeredBox.y + 2, { steps: 6 });
  await page.mouse.up();
  expect(await topLevel()).toEqual(['Third', 'First', 'center(Centered)']);
});

test('a block leaving a shared Centered Block keeps its centering in its own wrapper', async ({ page }) => {
  const topLevel = () => page.evaluate(() => window.blockEditor.getJSON().content.map(node => node.type === 'centerBlock' ? `center(${node.content.map(child => child.content?.[0]?.text).join(',')})` : node.content?.[0]?.text));
  const reset = selection => page.evaluate(position => {
    window.blockEditor.commands.setContent('<p>Before</p><div style="text-align: center"><p>C1</p><p>C2</p><p>C3</p></div><p>After1</p><p>After2</p>');
    window.blockEditor.commands.focus();
    window.blockEditor.commands.setTextSelection(position);
  }, selection);
  const editorDom = page.locator('.tiptap');

  await reset(19);
  await editorDom.press('Alt+ArrowDown');
  expect(await topLevel()).toEqual(['Before', 'center(C1,C2)', 'After1', 'center(C3)', 'After2']);

  await reset(10);
  await editorDom.press('Alt+ArrowUp');
  expect(await topLevel()).toEqual(['Before', 'center(C1)', 'center(C2,C3)', 'After1', 'After2']);
  await editorDom.press('Alt+ArrowUp');
  expect(await topLevel()).toEqual(['center(C1)', 'Before', 'center(C2,C3)', 'After1', 'After2']);

  await reset(10);
  await editorDom.press('Alt+ArrowDown');
  expect(await topLevel()).toEqual(['Before', 'center(C2,C1,C3)', 'After1', 'After2']);

  await reset(10);
  await page.locator('.tiptap div[style*="center"] p').first().hover();
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  const handleBox = await handle.boundingBox();
  const afterBox = await page.locator('.tiptap > p').nth(1).boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(afterBox.x + 10, afterBox.y + afterBox.height - 2, { steps: 6 });
  await page.mouse.up();
  expect(await topLevel()).toEqual(['Before', 'center(C2,C3)', 'After1', 'center(C1)', 'After2']);
  await expect(page.locator('.tiptap > div[style*="center"]').nth(1)).toHaveText('C1');
});

test('centering several blocks wraps each one in its own Centered Block', async ({ page }) => {
  const topLevel = () => page.evaluate(() => window.blockEditor.getJSON().content.map(node => node.type === 'centerBlock' ? `center(${node.content.map(child => child.content?.[0]?.text).join(',')})` : node.content?.[0]?.text));
  await page.evaluate(() => window.blockEditor.chain().focus().setTextSelection({ from: 2, to: 12 }).toggleCenter().run());
  expect(await topLevel()).toEqual(['center(First)', 'center(Second)', 'Third']);
  await page.evaluate(() => window.blockEditor.chain().focus().setTextSelection(3).toggleCenter().run());
  expect(await topLevel()).toEqual(['First', 'center(Second)', 'Third']);
  await page.evaluate(() => window.blockEditor.chain().focus().setTextSelection(20).toggleCenter().run());
  expect(await topLevel()).toEqual(['First', 'center(Second)', 'center(Third)']);
});

test('quoted text sits centered vertically inside its quote', async ({ page }) => {
  await page.evaluate(() => window.blockEditor.commands.setContent('<blockquote><p>Plain</p></blockquote><blockquote><div style="text-align: center"><p>Centered</p></div></blockquote><blockquote><h2>Heading</h2></blockquote>'));
  const gaps = await page.evaluate(() => [...document.querySelectorAll('.tiptap blockquote')].map(quote => {
    const box = quote.getBoundingClientRect();
    const text = quote.querySelector('p, h2').getBoundingClientRect();
    return Math.round(text.top - box.top) - Math.round(box.bottom - text.bottom);
  }));
  expect(gaps).toEqual([0, 0, 0]);
});

test('turning a centered block into a quote, callout or spoiler keeps the centering inside it', async ({ page }) => {
  const shape = node => node.type === 'paragraph' ? (node.content?.[0]?.text || '').trim() : `${node.type}(${(node.content || []).map(shape).join(',')})`;
  for (const [name, expected] of [['Quote', 'blockquote(centerBlock(Centered))'], ['Callout', 'callout(centerBlock(Centered))'], ['Spoiler Block', 'spoilerBlock(centerBlock(Centered))']]) {
    await page.evaluate(() => window.blockEditor.commands.setContent('<p>First</p><div style="text-align: center"><p>Centered <em>it</em></p></div><p>Third</p>'));
    await page.locator('.tiptap div[style*="center"] p').hover();
    await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
    await page.locator('.block-menu').getByRole('menuitem', { name, exact: true }).click();
    expect(await page.evaluate(() => window.blockEditor.getJSON().content.map(node => node.type))).toEqual(['paragraph', expected.split('(')[0], 'paragraph']);
    expect(shape(await page.evaluate(() => window.blockEditor.getJSON().content[1]))).toBe(expected);
    expect(await page.evaluate(() => window.blockEditor.getJSON().content[1].content[0].content[0].content[1].marks[0].type)).toBe('italic');
  }

  // A selected centered block (handle, then Esc) converts the same way.
  await page.evaluate(() => window.blockEditor.commands.setContent('<p>First</p><div style="text-align: center"><p>Centered</p></div><p>Third</p>'));
  await page.locator('.tiptap div[style*="center"] p').hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.blockControls.convertSelectedUnits(window.blockControls.selectedTopUnits(), 'blockquote'));
  expect(shape(await page.evaluate(() => window.blockEditor.getJSON().content[1]))).toBe('blockquote(centerBlock(Centered))');
});

test('Alt+Up and Alt+Down move the caret block past a divider instead of moving the divider', async ({ page }) => {
  const topLevel = () => page.evaluate(() => window.blockEditor.getJSON().content.map(node => node.type === 'horizontalRule' ? '---' : node.content?.[0]?.text));
  const reset = position => page.evaluate(caret => {
    window.blockEditor.commands.setContent('<p>P1</p><hr><p>P2</p><p>P3</p>');
    window.blockEditor.commands.focus();
    window.blockEditor.commands.setTextSelection(caret);
  }, position);
  const editorDom = page.locator('.tiptap');
  await reset(3);
  await editorDom.press('Alt+ArrowDown');
  expect(await topLevel()).toEqual(['---', 'P1', 'P2', 'P3']);
  await editorDom.press('Alt+ArrowDown');
  expect(await topLevel()).toEqual(['---', 'P2', 'P1', 'P3']);
  await reset(6);
  await editorDom.press('Alt+ArrowUp');
  expect(await topLevel()).toEqual(['P1', 'P2', '---', 'P3']);
  await editorDom.press('Alt+ArrowUp');
  expect(await topLevel()).toEqual(['P2', 'P1', '---', 'P3']);
});

test('approaching a drag handle horizontally preserves the hovered block', async ({ page }) => {
  const second = page.locator('.tiptap p').nth(1);
  const secondBox = await second.boundingBox();
  await page.mouse.move(secondBox.x + 30, secondBox.y + secondBox.height / 2);
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  const before = await handle.boundingBox();
  expect(Math.abs(before.y - secondBox.y)).toBeLessThanOrEqual(3);
  await page.mouse.move(before.x + before.width / 2, secondBox.y + secondBox.height / 2, { steps: 6 });
  const after = await handle.boundingBox();
  expect(Math.abs(after.y - secondBox.y)).toBeLessThanOrEqual(3);
  await handle.click();
  await page.getByRole('menuitem', { name: 'Delete Block', exact: true }).click();
  await expect(page.locator('.tiptap')).toHaveText('FirstThird');
});

test('per-list-item handles follow nesting, reorder items, indent, support slash inside lists and click below table', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<ul><li><p>Alpha</p><ul><li><p>Nested</p></li></ul></li><li><p>Beta</p></li></ul>');
  });
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  await page.locator('.tiptap li p', { hasText: 'Alpha' }).hover();
  const alphaHandle = await handle.boundingBox();
  await page.locator('.tiptap li p', { hasText: 'Nested' }).hover();
  const nestedHandle = await handle.boundingBox();
  expect(nestedHandle.x).toBeGreaterThan(alphaHandle.x);

  await page.locator('.tiptap li p', { hasText: 'Beta' }).hover();
  const betaHandle = await handle.boundingBox();
  const alphaBox = await page.locator('.tiptap li p', { hasText: 'Alpha' }).boundingBox();
  await page.mouse.move(betaHandle.x + betaHandle.width / 2, betaHandle.y + betaHandle.height / 2);
  await page.mouse.down();
  await page.mouse.move(alphaBox.x + 10, alphaBox.y + 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.tiptap > ul > li').first()).toContainText('Beta');

  await page.locator('.tiptap li p', { hasText: 'Beta' }).click();
  await page.locator('.tiptap').press('End');
  await page.locator('.tiptap').press('Enter');
  await page.locator('.tiptap').pressSequentially('/heading 2');
  await expect(page.getByRole('menuitem', { name: 'Heading 2', exact: true })).toBeVisible();
  await page.locator('.tiptap').press('Enter');
  await page.locator('.tiptap').pressSequentially('List Heading');
  await expect(page.locator('.tiptap h2')).toHaveText('List Heading');

  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
  });
  await page.locator('.tiptap li p', { hasText: 'Two' }).click();
  await page.locator('.tiptap').press('Tab');
  await expect(page.locator('.tiptap ul ul li')).toHaveCount(1);
  await page.locator('.tiptap').press('Shift+Tab');
  await expect(page.locator('.tiptap ul ul li')).toHaveCount(0);

  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<table><tbody><tr><th><p>H</p></th></tr><tr><td><p>C</p></td></tr></tbody></table>');
  });
  const tableBox = await page.locator('.tiptap table').boundingBox();
  await page.mouse.click(tableBox.x + 20, tableBox.y + tableBox.height + 40);
  await expect(page.locator('.tiptap > p')).toHaveCount(1);
});

test('insert after adds a new block without replacing the current one', async ({ page }) => {
  await page.locator('.tiptap p').nth(0).hover();
  await page.getByRole('button', { name: 'Insert Block After', exact: true }).click();
  const insertItems = page.locator('.block-menu [role="menuitem"]');
  await expect(insertItems.locator('svg')).toHaveCount(await insertItems.count());
  await page.getByRole('menuitem', { name: 'Heading 2', exact: true }).click();
  await page.locator('.tiptap').pressSequentially('Inserted');
  await expect(page.locator('.tiptap > *')).toHaveCount(4);
  await expect(page.locator('.tiptap > *').nth(0)).toHaveText('First');
  await expect(page.locator('.tiptap > *').nth(1)).toHaveText('Inserted');
  await expect(page.locator('.tiptap > *').nth(1)).toHaveJSProperty('tagName', 'H2');
});

test('slash aliases insert Divider, Toggle and Spoiler Block and placeholder tracks active focus', async ({ page }) => {
  await page.evaluate(() => { window.blockEditor.commands.setContent('<p></p>'); });
  const editorDom = page.locator('.tiptap');
  await expect(editorDom.locator('p.is-empty-placeholder')).toHaveCount(0);
  await editorDom.click();
  await expect(editorDom.locator('p.is-empty-placeholder')).toHaveAttribute('data-placeholder', "Type '/' for commands…");

  await editorDom.pressSequentially('/hr');
  await expect(page.getByRole('menuitem', { name: 'Divider', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Divider', exact: true }).click();
  await expect(editorDom.locator('hr')).toHaveCount(1);

  await editorDom.pressSequentially('/toggle');
  await expect(page.getByRole('menuitem', { name: 'Toggle', exact: true })).toBeVisible();
  await editorDom.press('Enter');
  await expect(editorDom.locator('[data-toggle-block]')).toHaveCount(1);
  await expect(editorDom.getByRole('button', { name: 'Toggle Section', exact: true })).toBeVisible();

  await page.evaluate(() => { window.blockEditor.commands.setContent('<p>Alpha</p><p>Beta</p>'); window.blockEditor.commands.focus('start'); });
  await editorDom.press('Alt+ArrowDown');
  await expect(editorDom).toHaveText('BetaAlpha');
  await editorDom.press('Alt+ArrowUp');
  await expect(editorDom).toHaveText('AlphaBeta');
});

test('drag-to-nest moves blocks into Callouts, extracts them and nests list items on rightward drag', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<aside data-callout="note" data-callout-title="Box"><div data-callout-body><p>Inside</p></div></aside><p>Outside</p>');
  });
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  await page.locator('.tiptap > p', { hasText: 'Outside' }).hover();
  const outHandleBox = await handle.boundingBox();
  const calloutHeaderBox = await page.locator('.callout-title').boundingBox();
  await page.mouse.move(outHandleBox.x + outHandleBox.width / 2, outHandleBox.y + outHandleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(calloutHeaderBox.x + 80, calloutHeaderBox.y + calloutHeaderBox.height / 2, { steps: 6 });
  await expect(page.locator('.container-drop-target')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('[data-callout-body] p')).toHaveCount(2);

  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<ul><li><p>Parent</p></li><li><p>Child</p></li></ul>');
  });
  await page.locator('.tiptap li p', { hasText: 'Child' }).hover();
  const childHandleBox = await handle.boundingBox();
  const parentBox = await page.locator('.tiptap li p', { hasText: 'Parent' }).boundingBox();
  await page.mouse.move(childHandleBox.x + childHandleBox.width / 2, childHandleBox.y + childHandleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(parentBox.x + 48, parentBox.y + parentBox.height - 2, { steps: 6 });
  await expect(page.locator('.block-drop-indicator.nested-drop')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.tiptap ul ul li')).toHaveCount(1);
});

test('Visual Shift+Click handles and left-gutter marquee run multi-block move, duplicate, wrap and delete', async ({ page }) => {
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  await page.locator('.tiptap p').nth(0).hover();
  await handle.click();
  await page.keyboard.press('Escape');
  await page.locator('.tiptap p').nth(0).hover();
  await handle.click({ modifiers: ['Shift'] });
  await page.locator('.tiptap p').nth(1).hover();
  await handle.click({ modifiers: ['Shift'] });
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');

  await page.getByRole('button', { name: 'Move Selected Down', exact: true }).click();
  await expect(page.locator('.tiptap')).toHaveText('ThirdFirstSecond');

  await page.getByRole('button', { name: 'Clear Block Selection', exact: true }).click();
  await expect(page.locator('.multi-block-bar')).toBeHidden();

  const hostBox = await page.locator('#host').boundingBox();
  const firstBox = await page.locator('.tiptap p').nth(0).boundingBox();
  const secondBox = await page.locator('.tiptap p').nth(1).boundingBox();
  await page.mouse.move(hostBox.x + 3, firstBox.y + 4);
  await page.mouse.down();
  await page.mouse.move(hostBox.x + 4, secondBox.y + 10, { steps: 5 });
  await expect(page.locator('.block-marquee')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');

  await page.getByRole('button', { name: 'Duplicate Selected', exact: true }).click();
  await expect(page.locator('.tiptap p')).toHaveCount(5);
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');
  await page.getByRole('button', { name: 'Clear Block Selection', exact: true }).click();

  await page.locator('.tiptap p').nth(0).hover();
  await handle.click({ modifiers: ['Shift'] });
  await page.locator('.tiptap p').nth(1).hover();
  await handle.click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Wrap Selected Blocks', exact: true }).click();
  await page.locator('.multi-wrap-menu').getByRole('menuitem', { name: 'Callout', exact: true }).click();
  await expect(page.locator('.tiptap [data-callout-body] p')).toHaveCount(2);
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
  await page.getByRole('button', { name: 'Clear Block Selection', exact: true }).click();

  await page.locator('.tiptap p').last().hover();
  await handle.click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Delete Selected', exact: true }).click();
  await expect(page.locator('.tiptap p', { hasText: 'Second' })).toHaveCount(0);
  await expect(page.locator('.tiptap > p')).toHaveCount(2);
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
  await page.getByRole('button', { name: 'Clear Block Selection', exact: true }).click();
});

test('divider handle and add button center vertically on horizontal rule', async ({ page }) => {
  await page.evaluate(() => window.blockEditor.commands.setContent('<p>Before</p><hr><p>After</p>'));
  const hr = page.locator('.tiptap hr');
  await expect(hr).toBeVisible();
  const hrBox = await hr.boundingBox();
  await page.mouse.move(hrBox.x + 20, hrBox.y + hrBox.height / 2);
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  await expect(handle).toBeVisible();
  const handleBox = await handle.boundingBox();
  const hrCenterY = hrBox.y + hrBox.height / 2;
  const handleCenterY = handleBox.y + handleBox.height / 2;
  expect(Math.abs(handleCenterY - hrCenterY)).toBeLessThanOrEqual(4);

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleCenterY, { steps: 5 });
  const lockedHandleBox = await handle.boundingBox();
  expect(Math.abs((lockedHandleBox.y + lockedHandleBox.height / 2) - hrCenterY)).toBeLessThanOrEqual(4);
});

test('the drag handle centers on the first line of headings and task items', async ({ page }) => {
  await page.evaluate(() => window.blockEditor.commands.setContent('<h1>Heading</h1><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Task one</p></li><li data-type="taskItem" data-checked="false"><p>Task two</p></li></ul>'));
  const textCenter = selector => page.locator(selector).evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element.firstChild);
    const rect = range.getClientRects()[0];
    return rect.top + rect.height / 2;
  });
  const handleCenter = async () => {
    const box = await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).boundingBox();
    return box.y + box.height / 2;
  };
  for (const selector of ['.tiptap h1', '.tiptap li p >> nth=0', '.tiptap li p >> nth=1']) {
    await page.locator(selector).hover();
    await expect.poll(async () => Math.abs(await handleCenter() - await textCenter(selector))).toBeLessThan(1.5);
  }
});

test('Shift+Delete removes the current block or list item and Esc enters block selection navigation', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<p>Alpha</p><ul><li><p>Item 1</p></li><li><p>Item 2</p></li></ul><p>Omega</p>');
    window.blockEditor.commands.focus();
  });

  // Shift+Delete deletes the active list item, then Ctrl+Z restores it.
  await page.locator('.tiptap li p', { hasText: 'Item 1' }).click();
  await page.keyboard.press('Shift+Delete');
  await expect(page.locator('.tiptap li')).toHaveCount(1);
  await expect(page.locator('.tiptap li p')).toHaveText('Item 2');
  await page.locator('.tiptap').press('Control+z');
  await expect(page.locator('.tiptap li')).toHaveCount(2);

  // Esc selects the current block, ArrowUp/ArrowDown navigate blocks, Enter resumes editing, second Esc clears.
  await page.locator('.tiptap p', { hasText: 'Alpha' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
  await expect(page.locator('.tiptap > p').first()).toHaveClass(/block-multi-selected/);

  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.tiptap li').first()).toHaveClass(/block-multi-selected/);
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');

  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
  await expect(page.locator('.tiptap > p').last()).toHaveClass(/block-multi-selected/);

  await page.keyboard.press('Enter');
  await expect(page.locator('.multi-block-bar')).toBeHidden();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(page.locator('.tiptap > p').last()).toHaveText('Omega!');

  // Second Escape clears selection.
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeHidden();
});

test('Visual marquee keeps blocks that scroll out of view, follows scrolling and scrolls at the edges', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent(Array.from({ length: 60 }, (_, index) => `<p>Paragraph ${index + 1}</p>`).join(''));
  });
  const selected = () => page.locator('.tiptap > .block-multi-selected').evaluateAll(items => items.map(item => Number(item.textContent.match(/\d+/)[0])));
  const expectRange = async () => {
    const numbers = await selected();
    expect(numbers).toEqual(Array.from({ length: numbers.length }, (_, index) => index + 1));
    return numbers.length;
  };
  const host = page.locator('#host');
  const hostBox = await host.boundingBox();
  const firstBox = await page.locator('.tiptap p').first().boundingBox();
  const x = hostBox.x + 3;
  await page.mouse.move(x, firstBox.y + 2);
  await page.mouse.down();
  await page.mouse.move(x + 1, hostBox.y + 200, { steps: 4 });
  const beforeScroll = await expectRange();
  expect(beforeScroll).toBeGreaterThan(2);

  // The pointer stays still: scrolling alone extends the selection.
  await page.mouse.wheel(0, 400);
  await expect.poll(async () => (await selected()).length).toBeGreaterThan(beforeScroll + 5);
  await page.mouse.move(x + 1, hostBox.y + 203);
  await expectRange();
  const marqueeBox = await page.locator('.block-marquee').boundingBox();
  expect(marqueeBox.y).toBeGreaterThanOrEqual(hostBox.y - 1);

  await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await selected()).length).toBeLessThanOrEqual(beforeScroll + 1);
  await expectRange();

  // Held at the bottom edge, then at the top one.
  await page.mouse.move(x + 1, hostBox.y + hostBox.height - 4, { steps: 3 });
  await expect.poll(() => host.evaluate(element => element.scrollTop)).toBeGreaterThan(300);
  await expectRange();
  await page.mouse.move(x + 1, hostBox.y + 200);
  const middle = await host.evaluate(element => element.scrollTop);
  await page.waitForTimeout(150);
  expect(await host.evaluate(element => element.scrollTop)).toBe(middle);
  await page.mouse.move(x + 1, hostBox.y + 2);
  await expect.poll(() => host.evaluate(element => element.scrollTop)).toBe(0);
  await page.mouse.up();
  await expect(page.locator('.block-marquee')).toBeHidden();
});

test('Visual marquee scrolled past a folded toggle leaves its hidden blocks out', async ({ page }) => {
  await page.evaluate(async () => {
    const { parseMarkdown } = await import('/src/markdown.js');
    const lines = count => Array.from({ length: count }, (_, index) => `Line ${index + 1}`).join('\n\n');
    window.blockEditor.commands.setContent(parseMarkdown(`${lines(40)}\n\n<details>\n<summary>Folded</summary>\n\nHidden\n\n</details>`));
  });
  await page.locator('.tiptap .toggle-chevron').click();
  await expect(page.locator('.tiptap p', { hasText: 'Hidden' })).toBeHidden();
  await page.locator('#host').evaluate(element => { element.scrollTop = 0; });
  const host = page.locator('#host');
  const hostBox = await host.boundingBox();
  const x = hostBox.x + 3;
  await page.mouse.move(x, hostBox.y + 60);
  await page.mouse.down();
  await page.mouse.move(x + 1, hostBox.y + 120, { steps: 3 });
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.locator('.tiptap > .block-multi-selected').count()).toBeGreaterThan(10);
  const hiddenSelected = await page.evaluate(() => [...window.blockControls.selectedIndices].some(index => window.blockControls.units[index].node.textContent === 'Hidden'));
  expect(hiddenSelected).toBe(false);
  await page.mouse.up();
});

test('marquee-selected blocks and list items move cleanly with Alt+Up and Alt+Down', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<ul><li><p>Item 1</p></li><li><p>Item 2</p></li><li><p>Item 3</p></li></ul><p>After</p>');
  });
  const hostBox = await page.locator('#host').boundingBox();
  const item1Box = await page.locator('.tiptap li p').nth(0).boundingBox();
  const item2Box = await page.locator('.tiptap li p').nth(1).boundingBox();

  await page.mouse.move(hostBox.x + 3, item1Box.y + 4);
  await page.mouse.down();
  await page.mouse.move(hostBox.x + 4, item2Box.y + 10, { steps: 6 });
  await expect(page.locator('.block-marquee')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');

  // Move selected list items down within the list, then past the following paragraph, then back up.
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('.tiptap li p')).toHaveText(['Item 3', 'Item 1', 'Item 2']);
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');

  await page.keyboard.press('Alt+ArrowDown');
  const orderAfterListExit = await page.evaluate(() => window.blockEditor.getJSON().content.map(node => node.type === 'bulletList' ? `ul(${node.content.map(li => li.content[0].content[0].text).join(',')})` : node.content?.[0]?.text));
  expect(orderAfterListExit).toEqual(['ul(Item 3)', 'After', 'ul(Item 1,Item 2)']);
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');

  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('.tiptap li p')).toHaveText(['Item 3', 'Item 1', 'Item 2']);
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('.tiptap li p')).toHaveText(['Item 1', 'Item 2', 'Item 3']);

  // Also check task-list items and nested list items moving with Alt+Up/Down after marquee selection.
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Task 1</p></li><li data-type="taskItem" data-checked="false"><p>Task 2</p></li><li data-type="taskItem" data-checked="false"><p>Task 3</p></li></ul>');
  });
  const t1Box = await page.locator('.tiptap li p').nth(0).boundingBox();
  const t2Box = await page.locator('.tiptap li p').nth(1).boundingBox();
  await page.mouse.move(hostBox.x + 3, t1Box.y + 4);
  await page.mouse.down();
  await page.mouse.move(hostBox.x + 4, t2Box.y + 10, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('.tiptap li p')).toHaveText(['Task 3', 'Task 1', 'Task 2']);
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('.tiptap li p')).toHaveText(['Task 1', 'Task 2', 'Task 3']);
});

test('moving a heading past checkboxes and lists preserves heading formatting and rejoins split lists', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<h2>Moved Heading</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Task 1</p></li><li data-type="taskItem" data-checked="true"><p>Task 2</p></li><li data-type="taskItem" data-checked="false"><p>Task 3</p></li></ul>');
    window.blockEditor.commands.focus();
  });
  const shape = () => page.evaluate(() => window.blockEditor.getJSON().content.map(node =>
    node.type === 'heading' ? `h${node.attrs.level}` : `${node.type}(${node.content?.length || 0})`,
  ));

  await page.locator('.tiptap h2').click();
  await page.locator('.tiptap').press('Alt+ArrowDown');
  expect(await shape()).toEqual(['taskList(1)', 'h2', 'taskList(2)']);
  await page.locator('.tiptap').press('Alt+ArrowDown');
  expect(await shape()).toEqual(['taskList(2)', 'h2', 'taskList(1)']);
  await page.locator('.tiptap').press('Alt+ArrowDown');
  expect(await shape()).toEqual(['taskList(3)', 'h2']);

  await page.locator('.tiptap').press('Alt+ArrowUp');
  expect(await shape()).toEqual(['taskList(2)', 'h2', 'taskList(1)']);
  await page.locator('.tiptap').press('Alt+ArrowUp');
  expect(await shape()).toEqual(['taskList(1)', 'h2', 'taskList(2)']);
  await page.locator('.tiptap').press('Alt+ArrowUp');
  expect(await shape()).toEqual(['h2', 'taskList(3)']);

  // Also test pointer drag onto a bullet list item without turning the heading into a bullet item.
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<h3>Drag Heading</h3><ul><li><p>B1</p></li><li><p>B2</p></li></ul>');
  });
  await page.locator('.tiptap h3').hover();
  const handle = page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true });
  const handleBox = await handle.boundingBox();
  const b2Box = await page.locator('.tiptap li p', { hasText: 'B2' }).boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(b2Box.x + 60, b2Box.y + b2Box.height - 2, { steps: 6 });
  await expect(page.locator('.block-drop-indicator')).toBeVisible();
  await expect(page.locator('.block-drop-indicator.nested-drop')).toHaveCount(0);
  await page.mouse.up();
  expect(await shape()).toEqual(['bulletList(2)', 'h3']);
});

test('list markers convert only the current item and Tab restores continuous numbering', async ({ page }) => {
  const types = ['orderedList', 'bulletList', 'taskList'];
  const markers = { orderedList: '1. ', bulletList: '- ', taskList: '[x] ' };
  const editor = page.locator('.tiptap');
  for (const original of types) {
    for (const target of types.filter(type => type !== original)) {
      await page.evaluate(original => {
        const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
        const child = { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('Child')] }] };
        const items = ['Alpha', 'Beta', 'Gamma'].map(text => ({
          type: original === 'taskList' ? 'taskItem' : 'listItem',
          content: text === 'Beta' ? [paragraph(text), child] : [paragraph(text)],
        }));
        window.blockEditor.commands.setContent({ type: 'doc', content: [{ type: original, content: items }] });
      }, original);
      await editor.getByText('Beta', { exact: true }).click();
      await page.keyboard.press('Home');
      await page.keyboard.type(markers[target]);
      const lists = await page.evaluate(() => window.blockEditor.getJSON().content.filter(node => node.type !== 'paragraph'));
      expect(lists.map(list => list.type)).toEqual([original, target, original]);
      expect(lists.map(list => list.content.length)).toEqual([1, 1, 1]);
      expect(lists[1].content[0].content[0].content[0].text).toBe('Beta');
      expect(lists[1].content[0].content[1].content[0].content[0].content[0].text).toBe('Child');
      if (target === 'taskList') expect(lists[1].content[0].attrs.checked).toBe(true);
      if (original === 'orderedList') expect(lists[2].attrs.start).toBe(1);
      if (original === 'orderedList' && target === 'taskList') {
        await page.keyboard.press('Tab');
        await expect(editor.locator(':scope > ol')).toHaveCount(1);
        await expect(editor.locator(':scope > ol > li')).toHaveCount(2);
        await expect(editor.locator(':scope > ol > li').first().locator('ul[data-type="taskList"]')).toContainText('Beta');
        await expect(editor.locator(':scope > ol > li').last()).toHaveText('Gamma');
        await page.keyboard.press('Control+z');
        await expect(editor.locator(':scope > ol')).toHaveCount(2);
      }
    }
  }
});

test('nested first, middle and last list items convert independently through typing and menus', async ({ page }) => {
  const editor = page.locator('.tiptap');
  for (const [index, action] of ['[] ', '[ ] ', '/checkbox', 'Turn Into', 'shortcut'].entries()) {
    const position = index % 3;
    await page.evaluate(() => {
      window.blockEditor.commands.setContent('<ol start="4"><li><p>Parent</p><ul><li><p>A</p></li><li><p>B</p></li><li><p>C</p></li></ul></li><li><p>Sibling</p></li></ol>');
    });
    const text = ['A', 'B', 'C'][position];
    await editor.getByText(text, { exact: true }).click();
    await page.keyboard.press('Home');
    if (action === 'Turn Into') {
      await page.keyboard.press('Control+/');
      await page.getByRole('menuitem', { name: 'Task List', exact: true }).click();
    } else if (action === 'shortcut') {
      await page.keyboard.press('Control+Shift+9');
    } else {
      await page.keyboard.type(action);
      if (action.startsWith('/')) await page.getByRole('menuitem', { name: 'Task List', exact: true }).click();
    }
    const parent = editor.locator(':scope > ol > li').first();
    await expect(parent.locator(':scope > ul[data-type="taskList"] > li p')).toHaveText(text);
    await expect(parent.locator(':scope > ul:not([data-type]) > li')).toHaveCount(2);
    await expect(editor.locator(':scope > ol')).toHaveAttribute('start', '4');
    await page.keyboard.press('Control+z');
    await expect(parent.locator(':scope > ul:not([data-type]) > li')).toHaveCount(3);
  }
});

test('typing markdown heading markers inside bullet, ordered, or task list items converts to a heading cleanly', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<ul><li><p></p></li><li><p>Keep bullet</p></li></ul><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Task title</p></li></ul><ol><li><p></p></li></ol>');
    window.blockEditor.commands.focus();
  });

  await page.locator('.tiptap ul:not([data-type="taskList"]) li p').first().click();
  await page.locator('.tiptap').pressSequentially('## Bullet Header');
  await expect(page.locator('.tiptap > h2')).toHaveText('Bullet Header');
  await expect(page.locator('.tiptap > ul:not([data-type="taskList"]) li')).toHaveCount(1);

  await page.locator('.tiptap ul[data-type="taskList"] li p').click();
  await page.locator('.tiptap').press('Home');
  await page.locator('.tiptap').pressSequentially('### ');
  await expect(page.locator('.tiptap > h3')).toHaveText('Task title');

  await page.locator('.tiptap ol li p').click();
  await page.locator('.tiptap').pressSequentially('# Ordered Header');
  await expect(page.locator('.tiptap > h1')).toHaveText('Ordered Header');
});

test('Ctrl+/ opens the Turn Into menu and block selection highlight adds clear padding without hugging gutter controls', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<p>First paragraph line</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Checkbox item</p></li></ul><ul><li><p>Bullet item</p></li></ul>');
    window.blockEditor.commands.focus();
  });

  await page.locator('.tiptap > p').first().click();
  await page.keyboard.press('Control+/');
  await expect(page.locator('.block-menu')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Heading 2', exact: true }).click();
  await expect(page.locator('.tiptap h2')).toHaveText('First paragraph line');

  // Esc block selection padding & gutter clearance checks across paragraph, taskItem, and bullet listItem.
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  const checkPaddingAndClearance = async selector => page.evaluate(sel => {
    const el = document.querySelector(sel);
    const controls = document.querySelector('.block-controls');
    const elRect = el.getBoundingClientRect();
    const ctrlRect = controls.getBoundingClientRect();
    const afterStyle = getComputedStyle(el, '::after');
    const leftExpand = Math.abs(parseFloat(afterStyle.left));
    const rightExpand = Math.abs(parseFloat(afterStyle.right));
    const topExpand = Math.abs(parseFloat(afterStyle.top));
    const bottomExpand = Math.abs(parseFloat(afterStyle.bottom));
    return {
      leftExpand,
      rightExpand,
      topExpand,
      bottomExpand,
      clearOfControls: (elRect.left - leftExpand) > ctrlRect.right + 2,
    };
  }, selector);

  const h2Metrics = await checkPaddingAndClearance('.tiptap h2.block-multi-selected');
  expect(h2Metrics.leftExpand).toBeGreaterThanOrEqual(8);
  expect(h2Metrics.rightExpand).toBeGreaterThanOrEqual(8);
  expect(Math.abs(h2Metrics.topExpand - h2Metrics.bottomExpand)).toBeLessThanOrEqual(1);
  expect(h2Metrics.clearOfControls).toBe(true);

  await page.keyboard.press('ArrowDown');
  const taskMetrics = await checkPaddingAndClearance('.tiptap ul[data-type="taskList"] li.block-multi-selected');
  expect(taskMetrics.leftExpand).toBeGreaterThanOrEqual(8);
  expect(taskMetrics.rightExpand).toBeGreaterThanOrEqual(8);
  expect(taskMetrics.clearOfControls).toBe(true);
  await page.screenshot({ path: 'test-results/block-selection-padding.png' });

  await page.keyboard.press('ArrowDown');
  const bulletMetrics = await checkPaddingAndClearance('.tiptap ul:not([data-type="taskList"]) li.block-multi-selected');
  expect(bulletMetrics.leftExpand).toBeGreaterThanOrEqual(20);
  expect(bulletMetrics.clearOfControls).toBe(true);
});

test('Insert and Turn Into filter options, universal start conversions work on headings/lists, and selection persists on actions', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<h2>Title Line</h2><ul><li><p>List Alpha</p></li></ul><p>Body One</p><p>Body Two</p>');
    window.blockEditor.commands.focus();
  });

  // Type-to-filter in Turn Into menu.
  await page.locator('.tiptap p', { hasText: 'Body One' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+/');
  const filterInput = page.locator('.block-menu-filter');
  await expect(filterInput).toBeFocused();
  await filterInput.fill('zzz-nope');
  await expect(page.locator('.block-menu-empty')).toBeVisible();
  await filterInput.fill('Heading 3');
  await filterInput.press('Enter');
  await expect(page.locator('.tiptap h3')).toHaveText('Body One');
  // Turn Into while in selection mode stays in selection mode.
  await expect(page.locator('.multi-block-bar')).toBeVisible();

  // Ctrl+D in selection mode duplicates and keeps selection mode; Shift+Delete deletes and keeps selection mode.
  await page.keyboard.press('Control+d');
  await expect(page.locator('.tiptap h3')).toHaveCount(2);
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.keyboard.press('Shift+Delete');
  await expect(page.locator('.tiptap h3')).toHaveCount(1);
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.keyboard.press('Escape');

  // Universal start conversions: heading -> bullet list -> task list -> quote -> toggle -> Backspace unwrap.
  await page.locator('.tiptap h2', { hasText: 'Title Line' }).click();
  await page.keyboard.press('Home');
  await page.keyboard.type('- ');
  await expect(page.locator('.tiptap ul li p', { hasText: 'Title Line' })).toHaveCount(1);
  await page.keyboard.type('" ');
  await expect(page.locator('.tiptap blockquote p', { hasText: 'Title Line' })).toHaveCount(1);
  await page.keyboard.press('Home');
  await page.keyboard.type('> ');
  await expect(page.locator('.tiptap [data-toggle-block] .toggle-summary', { hasText: 'Title Line' })).toHaveCount(1);
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await expect(page.locator('.tiptap [data-toggle-block]')).toHaveCount(0);
  await expect(page.locator('.tiptap p', { hasText: 'Title Line' })).toHaveCount(1);
});

test('multi-block Turn Into preserves scrollTop, slash searchbar filters inline, and Ctrl+Z preserves block selection', async ({ page }) => {
  await page.evaluate(() => {
    const paras = Array.from({ length: 28 }, (_, i) => `<p>Paragraph ${i + 1}</p>`).join('');
    window.blockEditor.commands.setContent(paras);
  });

  const targetP = page.locator('.tiptap p', { hasText: 'Paragraph 24' });
  await targetP.scrollIntoViewIfNeeded();
  await page.evaluate(() => { document.querySelector('#host').scrollTop = 900; });
  const scrollBefore = await page.evaluate(() => document.querySelector('#host').scrollTop);
  expect(scrollBefore).toBeGreaterThan(200);

  await targetP.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.multi-block-count')).toHaveText('2 Blocks');
  await page.keyboard.press('Control+/');
  const filterInput = page.locator('.block-menu .block-menu-filter');
  await expect(filterInput).toBeFocused();
  await filterInput.fill('Heading 2');
  await filterInput.press('Enter');

  await expect(page.locator('.tiptap h2')).toHaveCount(2);
  await expect(page.locator('.tiptap h2').nth(0)).toHaveText('Paragraph 24');
  await expect(page.locator('.tiptap h2').nth(1)).toHaveText('Paragraph 25');
  const scrollAfter = await page.evaluate(() => document.querySelector('#host').scrollTop);
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(80);
  await expect(page.locator('.multi-block-bar')).toBeVisible();

  // Ctrl+Z undoing a block selection action stays in block selection mode.
  await page.keyboard.press('Control+z');
  await expect(page.locator('.tiptap h2')).toHaveCount(0);
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await page.keyboard.press('Escape');

  // Slash menu displays synced searchbar inside .block-menu and filters without stealing editor typing.
  await page.evaluate(() => { window.blockEditor.commands.setContent('<p></p>'); window.blockEditor.commands.focus('start'); });
  await page.locator('.tiptap').pressSequentially('/quote');
  await expect(page.locator('.block-menu .block-menu-filter')).toHaveValue('quote');
  await expect(page.locator('.block-menu [role="menuitem"]:visible')).toHaveCount(2);
  await expect(page.getByRole('menuitem', { name: 'Quote', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Callout: Quote', exact: true })).toBeVisible();
  await page.locator('.tiptap').press('Enter');
  await expect(page.locator('.tiptap blockquote')).toHaveCount(1);
});

test('Alt+Up/Down steps into and out of all real containers while Shift+Alt skips containers', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent([
      '<p>Mover</p>',
      '<aside data-callout="note"><div data-callout-body><p>Inside Callout</p></div></aside>',
      '<details><summary>Folded Toggle</summary><p>Inside Toggle</p></details>',
      '<blockquote><p>Inside Quote</p></blockquote>',
      '<div data-spoiler-block="true"><p>Inside Spoiler</p></div>',
    ].join(''));
  });

  // Alt+Down on Mover steps into Callout at start.
  await page.locator('.tiptap > p', { hasText: 'Mover' }).click();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('[data-callout-body] p')).toHaveCount(2);
  await expect(page.locator('[data-callout-body] p').first()).toHaveText('Mover');

  // Alt+Down again reorders inside Callout, then steps out after Callout.
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('[data-callout-body] p').last()).toHaveText('Mover');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('[data-callout-body] p')).toHaveCount(1);

  // Alt+Down enters collapsed Toggle and auto-expands it.
  await expect(page.locator('[data-toggle-block]')).toHaveAttribute('data-open', 'false');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('[data-toggle-block]')).toHaveAttribute('data-open', 'true');
  await expect(page.locator('[data-toggle-block] p').first()).toHaveText('Mover');

  // Shift+Alt+Down skips past Quote without entering it when placed above Quote.
  await page.keyboard.press('Alt+ArrowDown');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('.tiptap blockquote p')).toHaveCount(1);
  await page.keyboard.press('Shift+Alt+ArrowDown');
  await expect(page.locator('.tiptap blockquote p')).toHaveCount(1);
  await expect(page.locator('.tiptap [data-spoiler-block] p')).toHaveCount(1);
  const blockTags = await page.evaluate(() => [...document.querySelector('.tiptap').children].map(el => el.tagName));
  expect(blockTags.indexOf('BLOCKQUOTE')).toBeLessThan(blockTags.indexOf('P'));
});

test('handle click plus Esc enters block selection and Callout submenu/filtering work', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<p>Alpha</p><p>Beta</p>');
  });
  await page.locator('.tiptap p', { hasText: 'Alpha' }).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeVisible();
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');
  await expect(page.locator('.tiptap > p').first()).toHaveClass(/block-multi-selected/);
  await page.keyboard.press('Escape');

  // Unfiltered menu opens Callout submenu on hover; filtering promotes Callout: Warning directly.
  await openBlockMenu(page, 0);
  const calloutItem = page.locator('.block-menu').getByRole('menuitem', { name: 'Callout', exact: true });
  await expect(calloutItem.locator('.block-menu-submenu-caret')).toBeVisible();
  await calloutItem.hover();
  const submenu = page.locator('.callout-submenu');
  await expect(submenu).toBeVisible();
  await submenu.getByRole('menuitem', { name: 'Tip', exact: true }).click();
  await expect(page.locator('.tiptap [data-callout="tip"]')).toHaveCount(1);

  await openBlockMenu(page, 1);
  const filter = page.locator('.block-menu .block-menu-filter');
  await filter.fill('warn');
  await expect(page.locator('.callout-submenu')).toHaveCount(0);
  const promoWarn = page.locator('.block-menu').getByRole('menuitem', { name: 'Callout: Warning', exact: true });
  await expect(promoWarn).toBeVisible();
  await promoWarn.click();
  await expect(page.locator('.tiptap [data-callout="warning"]')).toHaveCount(1);
});

test('MDBB-008: nested bullet and task list spacing matches sibling gaps without collapsing multi-paragraph items', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent([
      '<ul>',
      '<li><p>Parent</p><ul><li><p>Child 1</p></li><li><p>Child 2</p></li></ul></li>',
      '<li><p>Sibling</p></li>',
      '</ul>',
      '<ul data-type="taskList">',
      '<li data-type="taskItem" data-checked="false"><p>Task Parent</p><ul><li><p>Task Child</p></li></ul></li>',
      '</ul>',
      '<ul>',
      '<li><p>Loose 1</p><p>Loose 2</p><ul><li><p>Nested</p></li></ul></li>',
      '</ul>',
    ].join(''));
  });
  const gaps = await page.evaluate(() => {
    const lists = [...document.querySelectorAll('.tiptap > ul')];
    const [bulletList, taskList, looseList] = lists;
    const parentP = bulletList.querySelector('li > p').getBoundingClientRect();
    const child1 = bulletList.querySelector('li > ul > li:nth-child(1)').getBoundingClientRect();
    const child2 = bulletList.querySelector('li > ul > li:nth-child(2)').getBoundingClientRect();
    const taskParentP = taskList.querySelector('li > div > p').getBoundingClientRect();
    const taskChild = taskList.querySelector('li > div > ul > li').getBoundingClientRect();
    const looseP1 = looseList.querySelector('li > p:nth-child(1)').getBoundingClientRect();
    const looseP2 = looseList.querySelector('li > p:nth-child(2)').getBoundingClientRect();
    return {
      parentToChild: child1.top - parentP.bottom,
      siblingGap: child2.top - child1.bottom,
      taskParentToChild: taskChild.top - taskParentP.bottom,
      looseParagraphGap: looseP2.top - looseP1.bottom,
    };
  });
  expect(gaps.parentToChild).toBeLessThan(8);
  expect(Math.abs(gaps.parentToChild - gaps.siblingGap)).toBeLessThanOrEqual(2);
  expect(gaps.taskParentToChild).toBeLessThan(8);
  expect(gaps.looseParagraphGap).toBeGreaterThan(12);
});

test('MDBB-024: clicking another block drag handle and pressing Esc switches selection cleanly', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<p>Alpha</p><p>Beta</p><p>Gamma</p>');
  });
  await page.locator('.tiptap > p').nth(0).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.tiptap > p').nth(0)).toHaveClass(/block-multi-selected/);

  // Clicking Beta's drag handle while Alpha is selected and pressing Esc moves selection to Beta.
  await page.locator('.tiptap > p').nth(1).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.tiptap > p').nth(0)).not.toHaveClass(/block-multi-selected/);
  await expect(page.locator('.tiptap > p').nth(1)).toHaveClass(/block-multi-selected/);
  await expect(page.locator('.multi-block-count')).toHaveText('1 Block');

  // Second Esc exits block selection.
  await page.keyboard.press('Escape');
  await expect(page.locator('.multi-block-bar')).toBeHidden();

  // Clicking Gamma's handle while Alpha is selected and choosing Delete Block deletes Gamma, not Alpha.
  await page.locator('.tiptap > p').nth(0).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('.tiptap > p').nth(2).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete Block', exact: true }).click();
  await expect(page.locator('.tiptap > p')).toHaveText(['Alpha', 'Beta']);
});

test('MDBB-010: Turn Into on nested list items preserves unselected items, nested lists, and following blocks', async ({ page }) => {
  const fixture = [
    '<h1>Header</h1>',
    '<ul><li><p>Bullet 1</p><ul><li><p>Bullet 2</p></li></ul></li><li><p>Bullet 3</p></li></ul>',
    '<p>Paragraph 1</p>',
    '<h2>Header 2</h2>',
    '<p>Paragraph 2</p>',
  ].join('');

  // 1. Block-selecting Bullet 1 (which includes nested Bullet 2) -> Numbered List & Task List.
  await page.evaluate(html => window.blockEditor.commands.setContent(html), fixture);
  await page.locator('.tiptap li > p', { hasText: 'Bullet 1' }).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+/');
  await page.locator('.block-menu').getByRole('menuitem', { name: 'Numbered List', exact: true }).click();
  const afterOrdered = await page.evaluate(() => window.blockEditor.getJSON().content.map(n => n.type));
  expect(afterOrdered).toEqual(['heading', 'orderedList', 'bulletList', 'paragraph', 'heading', 'paragraph']);
  await expect(page.locator('.tiptap ol > li > ul > li > p')).toHaveText('Bullet 2');
  await expect(page.locator('.tiptap > ul > li > p')).toHaveText('Bullet 3');
  await expect(page.locator('.tiptap > p')).toHaveText(['Paragraph 1', 'Paragraph 2']);

  await page.keyboard.press('Control+z');
  await expect(page.locator('.tiptap ol')).toHaveCount(0);
  await expect(page.locator('.tiptap > ul > li')).toHaveCount(2);

  // 2. Text selection spanning Bullet 1 and nested Bullet 2 -> Ctrl+/ -> Task List.
  await page.evaluate(html => window.blockEditor.commands.setContent(html), fixture);
  await page.evaluate(() => {
    const doc = window.blockEditor.state.doc;
    let bullet1Pos = 0;
    let bullet2Pos = 0;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === 'Bullet 1') bullet1Pos = pos + 2;
      if (node.isText && node.text === 'Bullet 2') bullet2Pos = pos + 4;
    });
    window.blockEditor.view.focus();
    window.blockEditor.commands.setTextSelection({ from: bullet1Pos, to: bullet2Pos });
  });
  await expect(page.locator('.tiptap')).toBeFocused();
  await page.evaluate(() => window.blockEditor.chain().focus().formatListItem('taskList', true).run());
  const afterTask = await page.evaluate(() => window.blockEditor.getJSON().content.map(n => n.type));
  expect(afterTask).toEqual(['heading', 'taskList', 'bulletList', 'paragraph', 'heading', 'paragraph']);
  await expect(page.locator('.tiptap ul[data-type="taskList"] > li > div > ul > li > p')).toHaveText('Bullet 2');
  await expect(page.locator('.tiptap > ul:not([data-type="taskList"]) > li > p')).toHaveText('Bullet 3');
  await expect(page.locator('.tiptap > p')).toHaveText(['Paragraph 1', 'Paragraph 2']);

  // 3. Non-contiguous Ctrl+Click selecting nested Bullet 2 and outer Bullet 3 -> Task List.
  await page.evaluate(html => window.blockEditor.commands.setContent(html), fixture);
  await page.locator('.tiptap li > ul > li > p', { hasText: 'Bullet 2' }).hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click({ modifiers: ['Control'] });
  await page.locator('.tiptap > ul > li').nth(1).locator('> p').hover();
  await page.getByRole('button', { name: 'Block Actions And Drag Handle', exact: true }).click({ modifiers: ['Control'] });
  await page.keyboard.press('Control+/');
  await page.locator('.block-menu').getByRole('menuitem', { name: 'Task List', exact: true }).click();
  await expect(page.locator('.tiptap > ul:not([data-type="taskList"]) > li > p')).toHaveText('Bullet 1');
  await expect(page.locator('.tiptap > ul:not([data-type="taskList"]) > li > ul[data-type="taskList"] > li')).toHaveCount(1);
  await expect(page.locator('.tiptap > ul[data-type="taskList"] > li')).toHaveCount(1);
});

test('MDBB-016: copy-paste preserves rgb/rgba/hex textColor and fontFamily stacks without background-color false positives', async ({ page }) => {
  await page.evaluate(() => {
    window.blockEditor.commands.setContent('<p><span style="color: #d9534f">color</span></p><p></p>');
    const doc = window.blockEditor.state.doc;
    let start = 0;
    let end = 0;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === 'color') { start = pos; end = pos + node.text.length; }
    });
    window.blockEditor.view.focus();
    window.blockEditor.commands.setTextSelection({ from: start, to: end });
  });
  await expect(page.locator('.tiptap')).toBeFocused();
  await page.keyboard.press('Control+c');
  await page.locator('.tiptap > p').nth(1).click();
  await page.keyboard.press('Control+v');
  const secondParagraph = await page.evaluate(() => window.blockEditor.getJSON().content[1]);
  expect(secondParagraph.content[0].marks).toEqual([{ type: 'textColor', attrs: { color: '#d9534f' } }]);

  // Direct HTML paste edge cases.
  const cases = [
    { html: '<span style="color: rgb(217, 83, 79)">Rgb</span>', expected: [{ type: 'textColor', attrs: { color: '#d9534f' } }] },
    { html: '<span style="background-color: #d9534f">BgOnly</span>', expected: undefined },
    { html: '<span style="background-color: #111111; color: rgba(217, 83, 79, 1)">Mixed</span>', expected: [{ type: 'textColor', attrs: { color: '#d9534f' } }] },
    { html: '<span style="font-family: \'Courier New\', monospace">Mono</span>', expected: [{ type: 'fontFamily', attrs: { font: 'Courier New' } }] },
    { html: '<span style="font-family: \'Segoe UI\', system-ui, sans-serif">UiFallback</span>', expected: undefined },
  ];
  for (const entry of cases) {
    const marks = await page.evaluate(html => {
      window.blockEditor.commands.setContent('<p></p>');
      window.blockEditor.commands.focus('start');
      const data = new DataTransfer();
      data.setData('text/html', html);
      data.setData('text/plain', 'text');
      window.blockEditor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      return window.blockEditor.getJSON().content[0]?.content?.[0]?.marks;
    }, entry.html);
    expect(marks).toEqual(entry.expected);
  }
});
