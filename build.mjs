// Build Blackout Protocol into one self-contained page (index.html).
//   cd blackout && npm install && npm run build
// The NightWatch IP bible (R0N1N9/nightwatch) supplies the canon look: the hero rig (HeroAvatar), the master toon
// material (hm), the VX-7 / X4 models and the grade + ink shader. It is resolved from NIGHTWATCH_DIR or a sibling checkout.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const NW = [process.env.NIGHTWATCH_DIR, join(HERE, '../nightwatch'), join(HERE, '../r0n1n9/nightwatch'), join(HERE, '../../nightwatch')]
  .find((p) => p && existsSync(join(p, 'tools/render/hero.js')));
if (!NW) throw new Error('NightWatch checkout not found: set NIGHTWATCH_DIR');
// Some render-tool modules import Sniper Cell: NightWatch through the render studio's served paths (/sc/...).
const SC = [process.env.SNIPERCELL_DIR, join(HERE, '../snipercellnightwatch'), join(HERE, '../r0n1n9/snipercellnightwatch'), join(NW, '../snipercellnightwatch'), join(NW, '../r0n1n9/snipercellnightwatch')]
  .find((p) => p && existsSync(join(p, 'src/avatar.js')));
if (!SC) throw new Error('Sniper Cell: NightWatch checkout not found: set SNIPERCELL_DIR');
const PARTS = ['0-imports.js', '2-core.js', '2b-world.js', '3-game.js', '4-ai.js', '5-view.js', '6-net-ui.js'];
const contents = PARTS.map((f) => `// ---- ${f}\n` + readFileSync(join(HERE, 'src', f), 'utf8')).join('\n');
const out = await build({
  stdin: { contents, resolveDir: join(HERE, 'src'), sourcefile: 'blackout.js', loader: 'js' },
  bundle: true, write: false, format: 'iife', minify: true, target: 'es2020', legalComments: 'none',
  alias: { '@nw': NW }, nodePaths: [join(HERE, 'node_modules')],
  plugins: [{ name: 'studio-paths', setup(b) {
    b.onResolve({ filter: /^\/sc\// }, (a) => ({ path: join(SC, a.path.slice(4)) }));
    b.onResolve({ filter: /^\/moba\// }, (a) => ({ path: a.path, external: true }));
  } }],
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const page = readFileSync(join(HERE, 'src/1-shell.html'), 'utf8') + '\n<script>' + js + '</script>\n';
writeFileSync(join(HERE, 'index.html'), page);
console.log(`index.html  ${(page.length / 1024).toFixed(0)} KB  (NightWatch: ${NW} · Sniper Cell: ${SC})`);
