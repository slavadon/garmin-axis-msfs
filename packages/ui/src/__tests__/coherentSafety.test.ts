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
      expect(content, `Cumulative ctx.scale() found in ${path.basename(file)} — use setTransform`).not.toMatch(
        /\bctx\.scale\s*\(/
      );
    }
  });

  it('has zero unwired dead <button> elements across @axis/ui TSX components', () => {
    const srcDir = path.resolve(__dirname, '..');
    const tsxFiles = collectSourceFiles(srcDir).filter((f) => f.endsWith('.tsx'));
    const deadButtons: string[] = [];

    for (const file of tsxFiles) {
      const content = fs.readFileSync(file, 'utf8');
      let idx = 0;
      while ((idx = content.indexOf('<button', idx)) !== -1) {
        const afterTag = content[idx + 7];
        if (afterTag && !/[\s>]/.test(afterTag)) {
          idx += 7;
          continue;
        }
        // Scan JSX opening tag respecting balanced {...} expressions and quotes
        let depth = 0;
        let inQuote: string | null = null;
        let end = idx + 7;
        for (; end < content.length; end++) {
          const ch = content[end];
          if (inQuote) {
            if (ch === '\\') {
              end++;
              continue;
            }
            if (ch === inQuote) inQuote = null;
            continue;
          }
          if (ch === '"' || ch === "'" || ch === '`') {
            inQuote = ch;
            continue;
          }
          if (ch === '{') depth++;
          else if (ch === '}') depth = Math.max(0, depth - 1);
          else if (ch === '>' && depth === 0) break;
        }
        const tag = content.slice(idx, end + 1);
        if (!/\b(onClick|onPointerDown|onMouseDown|disabled)\b/.test(tag)) {
          const lineNum = content.slice(0, idx).split('\n').length;
          deadButtons.push(`${path.basename(file)}:${lineNum}`);
        }
        idx = end + 1;
      }
    }

    expect(deadButtons, `Unwired dead buttons detected: ${deadButtons.join(', ')}`).toEqual([]);
  });
});
