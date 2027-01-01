// ==> Section 1 - Saving Under Pressure In The Real App <==
// Runs on the copy made by scripts/isolated-build.mjs, with real files in a folder of its own.
import { chromium, expect } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';

const executablePath = resolve('test-results/isolated/Markdown BBCode Native Test.exe');
await access(executablePath).catch(() => { throw new Error('Run `npm run build:isolated` first.'); });
await mkdir('test-results', { recursive: true });
const folder = await mkdtemp(resolve('test-results/native-safety-'));

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(done => server.close(done));
  return port;
}

async function withApp(path, check) {
  const port = await freePort();
  const application = spawn(executablePath, [path], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` } });
  const exited = once(application, 'exit');
  let browser;
  try {
    for (let attempt = 0; attempt < 100 && !browser; attempt++) {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => new Promise(done => setTimeout(done, 100)));
    }
    if (!browser) throw new Error('The app did not expose a testing connection.');
    let page;
    await expect.poll(() => Boolean(page = browser.contexts()[0].pages().find(candidate => !candidate.url().startsWith('devtools:')))).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    const type = async text => {
      await page.locator('#markdown-source').evaluate(field => { field.sourceField.focus(); field.sourceField.setSelectionRange(0, 0); });
      await page.keyboard.type(text);
    };
    const requestClose = () => page.evaluate(() => { void window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'request-close', payload: null }); });
    const closed = milliseconds => Promise.race([exited.then(() => true), new Promise(done => setTimeout(() => done(false), milliseconds))]);
    await check({ page, type, requestClose, closed });
  } finally {
    await browser?.close().catch(() => {});
    if (application.exitCode === null) spawnSync('taskkill', ['/PID', String(application.pid), '/T', '/F'], { stdio: 'ignore' });
  }
}

const original = 'First line.\r\nSecond line.\r\n';
// The app restores its tabs, and one left in conflict by an earlier run would stop the window from closing.
const dataFolder = join(process.env.APPDATA, 'com.fuzen777.markdown-bbcode-native-test.dev');
const copiesFolder = join(dataFolder, 'opened-copies');
await rm(join(dataFolder, 'session.json'), { force: true });
await rm(copiesFolder, { recursive: true, force: true });
try {
  const typed = join(folder, 'Typed.md');
  await writeFile(typed, original);
  await withApp(typed, async ({ page, type, requestClose, closed }) => {
    // The React windows load from the app's own files, under its content security policy.
    await page.keyboard.press('Control+,');
    for (const name of ['Style Presets', 'Linting', 'Prompts', 'About']) await page.getByRole('tab', { name, exact: true }).click();
    await page.getByRole('button', { name: "What's New", exact: true }).click();
    await expect(page.locator('#whats-new-window')).toContainText('Changelog');
    await page.keyboard.press('Escape');
    await expect(page.locator('#whats-new-window')).toBeHidden();
    console.log("✓ Settings and What's New open");
    await type('New ');
    await requestClose();
    expect(await closed(5000)).toBe(true);
  });
  expect(await readFile(typed, 'utf8')).toBe(`New ${original}`);
  console.log('✓ Closing right after typing keeps the edit and the Windows line endings');

  const [copyFolder] = (await readdir(copiesFolder)).filter(name => name.startsWith('Typed.md'));
  const [copy] = await readdir(join(copiesFolder, copyFolder));
  expect(await readFile(join(copiesFolder, copyFolder, copy), 'utf8')).toBe(original);
  console.log('✓ Dev kept the file as it was when opened');

  const changed = join(folder, 'Changed.md');
  await writeFile(changed, original);
  await withApp(changed, async ({ type, requestClose, closed }) => {
    await writeFile(changed, 'Written by another program.\r\n');
    await type('New ');
    await requestClose();
    expect(await closed(2000)).toBe(false);
    expect(await readFile(changed, 'utf8')).toBe('Written by another program.\r\n');
  });
  console.log('✓ A file changed by another program is never overwritten');

  const removed = join(folder, 'Removed.md');
  await writeFile(removed, original);
  await withApp(removed, async ({ type, requestClose, closed }) => {
    await rm(removed);
    await type('New ');
    await requestClose();
    expect(await closed(2000)).toBe(false);
    await expect(access(removed)).rejects.toThrow();
  });
  console.log('✓ A removed file is reported, and the window stays open with the edit');
} finally {
  await rm(folder, { recursive: true, force: true });
}
