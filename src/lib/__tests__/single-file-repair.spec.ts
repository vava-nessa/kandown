/**
 * @file Single-file HTML repair tests
 * @description The web bundle is inlined into one HTML file. An escaped regex
 * lookbehind `(?\x3C` left in that file is a syntax error for the whole page
 * (blank page in the browser). These tests pin the repair and that it runs
 * after vite-plugin-singlefile has inlined the bundle.
 */

import { describe, expect, it } from 'vitest';
import { kandownSingleFileRepairPlugin, repairSingleFileHtml } from '../single-file-repair';

describe('repairSingleFileHtml', () => {
  it('restores an escaped negative lookbehind so the regex compiles', () => {
    const broken = 'const r = /(?\\x3C!--)\\[(=*)\\[/dg;';
    const repaired = repairSingleFileHtml(broken);
    expect(repaired).toBe('const r = /(?<!--)\\[(=*)\\[/dg;');
    expect(() => new RegExp(repaired.slice(repaired.indexOf('/') + 1, repaired.lastIndexOf('/')), 'dg')).not.toThrow();
  });

  it('repairs every occurrence and leaves other escapes alone', () => {
    expect(repairSingleFileHtml('(?\\x3C=a)(?\\x3C!b)"\\x3Cdiv"')).toBe('(?<=a)(?<!b)"\\x3Cdiv"');
  });
});

describe('kandownSingleFileRepairPlugin', () => {
  it('runs its generateBundle hook last (order post), after the single-file inlining', () => {
    const plugin = kandownSingleFileRepairPlugin();
    expect(plugin.enforce).toBe('post');
    expect(plugin.generateBundle.order).toBe('post');
  });

  it('repairs html assets in the bundle and skips other outputs', () => {
    const bundle = {
      'index.html': { type: 'asset', fileName: 'index.html', source: '<script>/(?\\x3C!x)/</script>' },
      'app.js': { type: 'chunk', fileName: 'app.js', source: '/(?\\x3C!x)/' },
    };
    kandownSingleFileRepairPlugin().generateBundle.handler({}, bundle);
    expect(bundle['index.html'].source).toBe('<script>/(?<!x)/</script>');
    expect(bundle['app.js'].source).toBe('/(?\\x3C!x)/');
  });
});
