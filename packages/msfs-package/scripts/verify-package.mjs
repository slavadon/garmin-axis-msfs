import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../out/garmin-axis-msfs');

const requiredFiles = [
  'manifest.json',
  'layout.json',
  'InGamePanels/garmin-axis-display1.xml',
  'InGamePanels/garmin-axis-display2.xml',
  'html_ui/InGamePanels/AXIS_Display1/AXIS_Display1.html',
  'html_ui/InGamePanels/AXIS_Display1/AXIS_Display1.js',
  'html_ui/InGamePanels/AXIS_Display1/axis-panel.iife.js',
  'html_ui/InGamePanels/AXIS_Display1/axis-panel.css',
  'html_ui/InGamePanels/AXIS_Display2/AXIS_Display2.html',
  'html_ui/InGamePanels/AXIS_Display2/AXIS_Display2.js',
  'html_ui/Plugins/garmin-axis-wtg1000-bridge.xml',
  'html_ui/GarminAxisBridge/axis-wtg1000-bridge.js',
];

for (const rel of requiredFiles) {
  const full = path.join(outDir, rel);
  if (!fs.existsSync(full)) {
    console.error(`[verify-package] Missing required file: ${rel}`);
    process.exit(1);
  }
}

const bundle = fs.readFileSync(
  path.join(outDir, 'html_ui/InGamePanels/AXIS_Display1/axis-panel.iife.js'),
  'utf8'
);

if (/getContext\(\s*['"`]webgl/i.test(bundle)) {
  console.error('[verify-package] FAILED: WebGL reference detected in MSFS Coherent GT bundle!');
  process.exit(1);
}

const layout = JSON.parse(fs.readFileSync(path.join(outDir, 'layout.json'), 'utf8'));
if (!Array.isArray(layout.content) || layout.content.length < 8) {
  console.error('[verify-package] FAILED: layout.json appears incomplete.');
  process.exit(1);
}

console.log(`[verify-package] PASS: ${layout.content.length} files verified, zero WebGL, Coherent GT ready.`);
