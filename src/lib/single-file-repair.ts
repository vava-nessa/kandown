/**
 * @file Single-file HTML repair (build step)
 * @description Repairs the one-file web bundle after vite-plugin-singlefile
 * has inlined the JavaScript into `dist/index.html`.
 *
 * 📖 esbuild can HTML-escape `<` inside regex literals embedded by Shiki
 * grammars. In a lookbehind opener, `(?\x3C` is invalid JavaScript while `(?<`
 * is the intended syntax. One unrepaired occurrence is a syntax error for the
 * whole bundle: the browser shows a blank (black) page.
 *
 * 📖 The plugin's generateBundle hook runs with order 'post'.
 * vite-plugin-singlefile >= 2.3.4 inlines in a generateBundle hook with order
 * 'post'; a plain hook ran before the inlining and missed the escape.
 *
 * @functions
 *  → repairSingleFileHtml          — `(?\x3C` back to `(?<`
 *  → kandownSingleFileRepairPlugin — Rollup/Vite plugin applying the repair last
 * @exports repairSingleFileHtml, kandownSingleFileRepairPlugin
 * @see vite.config.ts
 */

export function repairSingleFileHtml(html: string): string {
  return html.replace(/\(\?\\x3C/g, '(?<');
}

interface HtmlAsset {
  type: string;
  fileName: string;
  source: unknown;
}

export function kandownSingleFileRepairPlugin() {
  return {
    name: 'kandown-single-file-repair',
    enforce: 'post' as const,
    generateBundle: {
      order: 'post' as const,
      handler(_options: unknown, bundle: Record<string, HtmlAsset>) {
        for (const output of Object.values(bundle)) {
          if (output.type !== 'asset' || !output.fileName.endsWith('.html')) continue;
          if (typeof output.source !== 'string') continue;
          output.source = repairSingleFileHtml(output.source);
        }
      },
    },
  };
}
