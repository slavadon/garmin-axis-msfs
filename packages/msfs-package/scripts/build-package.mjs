import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const templateDir = path.join(pkgRoot, 'template');
const uiDistDir = path.resolve(pkgRoot, '../ui/dist/msfs');
const outDir = path.join(pkgRoot, 'out/garmin-axis-msfs');

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function toWindowsFileTime(ms) {
  // Windows FILETIME: 100-nanosecond intervals since 1601-01-01T00:00:00Z
  const EPOCH_DIFF_MS = 11644473600000n;
  return Number((BigInt(Math.floor(ms)) + EPOCH_DIFF_MS) * 10000n);
}

function collectFiles(rootDir, currentDir = rootDir, acc = []) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(rootDir, full, acc);
    } else {
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (rel === 'manifest.json' || rel === 'layout.json') continue;
      const stat = fs.statSync(full);
      acc.push({
        path: rel,
        size: stat.size,
        date: toWindowsFileTime(stat.mtimeMs),
      });
    }
  }
  return acc;
}

if (!fs.existsSync(path.join(uiDistDir, 'axis-panel.iife.js'))) {
  console.error(`Missing ES2019 UI bundle at ${uiDistDir}. Run \`pnpm --filter @axis/ui build\` first.`);
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
copyDirRecursive(templateDir, outDir);

for (const panelDir of ['AXIS_Display1', 'AXIS_Display2']) {
  const targetDir = path.join(outDir, 'html_ui/InGamePanels', panelDir);
  fs.copyFileSync(
    path.join(uiDistDir, 'axis-panel.iife.js'),
    path.join(targetDir, 'axis-panel.iife.js')
  );
  fs.copyFileSync(
    path.join(uiDistDir, 'axis-panel.css'),
    path.join(targetDir, 'axis-panel.css')
  );
}

const content = collectFiles(outDir).sort((a, b) => a.path.localeCompare(b.path));
const layout = { content };
fs.writeFileSync(path.join(outDir, 'layout.json'), JSON.stringify(layout, null, 2) + '\n', 'utf8');

// Update manifest total_package_size (20-digit zero-padded string expected by MSFS)
const totalBytes = content.reduce((sum, item) => sum + item.size, 0);
const manifestPath = path.join(outDir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.total_package_size = String(totalBytes).padStart(20, '0');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(`[msfs-package] Built Community package at: ${outDir} (${content.length} files, ${totalBytes} bytes)`);
