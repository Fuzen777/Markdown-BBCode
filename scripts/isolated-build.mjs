// ==> Section 1 - Build Of The Last Commit With Its Own Identity <==
// Native tests run on this copy: its data folder and window are its own, so it can't reach the daily app, Dev or their data.
// Like Dev, it never registers file types and never updates itself. Usage: node scripts/isolated-build.mjs [output folder]
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const ISOLATED_NAME = 'Markdown BBCode Native Test';
const IDENTIFIER = 'com.fuzen777.markdown-bbcode-native-test.dev';
const outputFolder = resolve(process.argv[2] || 'test-results/isolated');
const buildFolder = mkdtempSync(join(tmpdir(), 'mdbb-isolated-'));
const modulesLink = join(buildFolder, 'node_modules');

function replaceInFile(path, search, replacement) {
  const text = readFileSync(path, 'utf8');
  if (!text.includes(search)) throw new Error(`${path} no longer contains ${search}`);
  writeFileSync(path, text.replaceAll(search, replacement));
}

try {
  const archive = join(buildFolder, 'source.tar');
  execFileSync('git', ['archive', '--output', archive, 'HEAD']);
  // Windows' own tar, since the one in Git Bash takes `C:` for a host name.
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', buildFolder]);
  symlinkSync(resolve('node_modules'), modulesLink, 'junction');
  cpSync('src-tauri/icons', join(buildFolder, 'src-tauri/icons'), { recursive: true });
  replaceInFile(join(buildFolder, 'src-tauri/src/main.rs'), 'com.fuzen777.markdown-bbcode.dev', IDENTIFIER);
  const configPath = join(buildFolder, 'src-tauri/tauri.dev.conf.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  writeFileSync(configPath, JSON.stringify({ ...config, identifier: IDENTIFIER, productName: ISOLATED_NAME, mainBinaryName: ISOLATED_NAME }));
  const targetFolder = resolve('src-tauri/target/isolated');
  execFileSync(process.execPath, [join(modulesLink, '@tauri-apps/cli/tauri.js'), 'build', '--no-bundle', '--config', 'src-tauri/tauri.dev.conf.json'], {
    cwd: buildFolder, stdio: 'inherit', env: { ...process.env, FUZEN_CHANNEL: 'dev', CARGO_TARGET_DIR: targetFolder },
  });
  mkdirSync(outputFolder, { recursive: true });
  copyFileSync(join(targetFolder, 'release', `${ISOLATED_NAME}.exe`), join(outputFolder, `${ISOLATED_NAME}.exe`));
  console.log(`Built ${join(outputFolder, `${ISOLATED_NAME}.exe`)}`);
} finally {
  // The link goes first, so that cleaning up never reaches the real node_modules.
  try { unlinkSync(modulesLink); } catch { /* It was never made. */ }
  rmSync(buildFolder, { recursive: true, force: true });
}
