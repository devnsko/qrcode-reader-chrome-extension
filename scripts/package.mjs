/**
 * Build a Chrome Web Store upload: dist/qr-reader-<version>.zip.
 *
 * Only the files the extension actually loads go in — no tests, no tooling, no
 * README screenshots — so the reviewed bundle matches the shipped bundle.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));

const CONTENTS = ['manifest.json', 'src', 'icons', 'vendor', 'LICENSE'];

for (const entry of CONTENTS) {
  if (!existsSync(path.join(root, entry))) {
    throw new Error(`missing from the bundle: ${entry}`);
  }
}

const distDir = path.join(root, 'dist');
const zipPath = path.join(distDir, `qr-reader-${manifest.version}.zip`);

mkdirSync(distDir, { recursive: true });
rmSync(zipPath, { force: true });

execFileSync(
  'zip',
  ['-r', '-q', '-X', zipPath, ...CONTENTS, '-x', '*.DS_Store', 'icons/icon.svg'],
  {
    cwd: root,
    stdio: 'inherit',
  },
);

console.log(`packaged v${manifest.version} → ${path.relative(root, zipPath)}`);
