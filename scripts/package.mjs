// ==> Section 1 - Portable Distribution Staging And Archive <==
import { cp, mkdir, writeFile, readFile, readdir, rm, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const execFileAsync = promisify(execFile);

export async function copyPackageLicenses(destinationDir, lockfilePath = 'package-lock.json') {
  await mkdir(`${destinationDir}/licenses`, { recursive: true });
  await cp('licenses', `${destinationDir}/licenses`, { recursive: true, force: true });
  const packages = JSON.parse(await readFile(lockfilePath, 'utf8')).packages || {};
  for (const packagePath of Object.keys(packages).filter(pkgPath => pkgPath && !packages[pkgPath].dev)) {
    const entries = await readdir(packagePath).catch(() => []);
    const licenseNames = entries.filter(name => /^licen[cs]e|^copying|^notice/i.test(name));
    for (const licenseName of licenseNames) {
      await cp(`${packagePath}/${licenseName}`, `${destinationDir}/licenses/${packagePath.replaceAll('/', '_')}_${licenseName}`, { force: true });
    }
  }
}

export async function stagePortableFiles({ destinationDir, exeSource, exeName = 'Markdown BBCode.exe' }) {
  await mkdir(destinationDir, { recursive: true });
  const destExe = join(destinationDir, exeName);
  await cp(exeSource, destExe, { force: true });
  await rm(join(destinationDir, 'BBCode Editor.exe'), { force: true }).catch(() => {});
  await cp('README.md', join(destinationDir, 'README.md'), { force: true });
  await copyPackageLicenses(destinationDir);
  const metaPath = join(destinationDir, '.meta.json');
  const hasExistingMeta = await stat(metaPath).then(() => true, () => false);
  if (!hasExistingMeta) {
    const metaContent = JSON.stringify({
      schemaVersion: 1,
      installKind: 'portable',
      dataLocation: 'local',
      _note: 'Managed by Fuzen-Kit. Controls install metadata and data storage location.',
    }, null, 2) + '\n';
    await writeFile(metaPath, metaContent, 'utf8');
  }
  return destExe;
}

async function createZipFromStaging(stagingDir, outputZipPath) {
  const absOut = resolve(outputZipPath);
  await mkdir(dirname(absOut), { recursive: true });
  await rm(absOut, { force: true }).catch(() => {});
  const escapedSrc = stagingDir.replaceAll("'", "''");
  const escapedDest = absOut.replaceAll("'", "''");
  const script = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${escapedSrc}', '${escapedDest}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`;
  await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 30_000 });
}

function readOptionValue(argv, flag, errorMessage) {
  const index = argv.indexOf(flag);
  if (index < 0) return null;
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(errorMessage);
  return value;
}

export async function runPackage(argv = process.argv.slice(2)) {
  const exeArg = readOptionValue(argv, '--exe', 'Missing executable path after --exe');
  const exeSource = exeArg || process.env.PACKAGE_EXE_SOURCE || 'src-tauri/target/release/markdown-bbcode.exe';
  await stat(exeSource);

  const zipTarget = readOptionValue(argv, '--zip', 'Missing output path after --zip');
  if (zipTarget) {
    const stagingDir = join(tmpdir(), `markdown-bbcode-zip-${Date.now()}`);
    try {
      await stagePortableFiles({ destinationDir: stagingDir, exeSource });
      await createZipFromStaging(stagingDir, zipTarget);
      console.log(`Portable archive ready: ${zipTarget}`);
    } finally {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    }
    return;
  }

  const stageArg = readOptionValue(argv, '--stage', 'Missing output directory after --stage');
  const stageDir = stageArg || process.env.PORTABLE_TARGET_DIR || 'release/portable';
  const exeName = readOptionValue(argv, '--exe-name', 'Missing program name after --exe-name') || undefined;
  await stagePortableFiles({ destinationDir: stageDir, exeSource, exeName });
  console.log(`Portable files staged: ${stageDir}`);
}

if (import.meta.url === (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href)) {
  await runPackage();
}
