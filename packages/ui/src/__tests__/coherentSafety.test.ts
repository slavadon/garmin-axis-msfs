import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      results.push(...collectSourceFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('MSFS Coherent GT compatibility invariants', () => {
  it('uses zero WebGL APIs in @axis/ui', () => {
    const srcDir = path.resolve(__dirname, '..');
    const files = collectSourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/getContext\(\s*['"`]webgl/i);
      expect(content).not.toMatch(/WebGLRenderingContext|WebGL2RenderingContext/);
    }
  });

  it('keeps Canvas 2D save()/restore() strictly balanced so Retina (dpr>=2) never drifts', () => {
    const srcDir = path.resolve(__dirname, '..');
    const files = collectSourceFiles(srcDir);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const saves = (content.match(/\.save\(\)/g) || []).length;
      const restores = (content.match(/\.restore\(\)/g) || []).length;
      expect(saves, `Unbalanced ctx.save()/ctx.restore() in ${path.basename(file)}`).toBe(restores);
    }
  });
});
