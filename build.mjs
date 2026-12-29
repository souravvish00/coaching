import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild'), { compile } = require('tailwindcss');
mkdirSync('dist', { recursive: true });
await esbuild.build({
  entryPoints: ['web/main.tsx'], bundle: true, minify: true, outfile: 'dist/app.js', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, nodePaths: (process.env.NODE_PATH || '').split(':').filter(Boolean),
});
const tw = dirname(require.resolve('tailwindcss/package.json'));
const css = await compile(readFileSync('web/styles.css', 'utf8'), {
  base: '.', loadStylesheet: async (id) => {
    const path = join(tw, id === 'tailwindcss' ? 'index.css' : id);
    return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
  },
});
const classes = new Set(readdirSync('web').filter((f) => f.endsWith('.tsx'))
  .flatMap((f) => readFileSync(join('web', f), 'utf8').split(/[\s"'`{}<>=;]+/)));
writeFileSync('dist/app.css', css.build([...classes]));
writeFileSync('dist/index.html', `<!doctype html><html lang="en" data-theme="dark"><head><script src="/theme.js"></script><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Ohm Classes</title><link rel="icon" href="/logo.svg">
<link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>`);
writeFileSync('dist/logo.svg', readFileSync('web/logo.svg'));
writeFileSync('dist/theme.js', readFileSync('web/theme.js'));
console.log('Built dist/');
