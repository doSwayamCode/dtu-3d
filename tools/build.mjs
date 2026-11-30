// Bundles the game into dist/ — a static folder you can drop straight onto Netlify.
import { build } from 'esbuild';
import { mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'assets'), { recursive: true });

await build({
  entryPoints: [join(root, 'src', 'main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  loader: { '.json': 'json' },
  outfile: join(dist, 'assets', 'app.js'),
  legalComments: 'eof',
  logLevel: 'warning',
});

copyFileSync(join(root, 'src', 'index.html'), join(dist, 'index.html'));
for (const f of ['icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'og.jpg']) {
  const p = join(root, 'static', f);
  if (existsSync(p)) copyFileSync(p, join(dist, f));
}

writeFileSync(join(dist, 'manifest.webmanifest'), JSON.stringify({
  name: 'DTU Simulator',
  short_name: 'DTU Sim',
  description: 'A walkable, 1:1 stylised Delhi Technological University campus in your browser.',
  start_url: './',
  scope: './',
  display: 'fullscreen',
  orientation: 'any',
  background_color: '#0b0d1c',
  theme_color: '#0b0d1c',
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2));

// Netlify: headers file works for drag-and-drop deploys and Git deploys alike.
writeFileSync(join(dist, '_headers'), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/manifest.webmanifest
  Content-Type: application/manifest+json
`);

// Netlify: no build step needed; publish this folder as-is.
writeFileSync(join(dist, 'netlify.toml'), `# DTU Simulator - plain static site, no build step.
[build]
  publish = "."
`);

writeFileSync(join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\n');

const kb = (p) => Math.round(readFileSync(p).length / 1024);
console.log('dist/assets/app.js', kb(join(dist, 'assets', 'app.js')), 'KB');
console.log('dist/index.html', kb(join(dist, 'index.html')), 'KB');
