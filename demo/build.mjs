// Builds demo/dist/index.html: one file with the viewer, three.js and the baked places inside.
// Run `npm run demo`. The places in demo/data were made with the CLI (see demo/README.md).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('..', import.meta.url);
const here = (p) => new URL(p, root);

const PLACES = [
  { id: 'phillip-island', title: 'Phillip Island', subtitle: 'Victoria, Australia. A coast, with the sea drawn in.', theme: 'frost', roads: ['phillip-island-circuit'], loop: true },
  { id: 'naganuma', title: 'Naganuma', subtitle: 'Miyagi, Japan. A reservoir with a flat surface.', theme: 'shore', roads: ['naganuma-road-1', 'naganuma-road-36', 'naganuma-road-198'], glow: '1' },
  { id: 'fuji', title: 'Mount Fuji', subtitle: 'Japan. A single cone from sea-level plains.', theme: 'sunset' },
  { id: 'grand-canyon', title: 'Grand Canyon', subtitle: 'Arizona, USA. A mile of cut rock.', theme: 'canyon' },
  { id: 'everest', title: 'Everest', subtitle: 'Nepal and Tibet. The top of the map.', theme: 'frost' },
  { id: 'mariana', title: 'Mariana Trench', subtitle: 'Pacific Ocean. Sea floor, with the sea drawn in.', theme: 'signal' },
];

const places = PLACES.map((p) => {
  const raw = readFileSync(here(`demo/data/${p.id}.json`), 'utf8');
  return {
    ...p,
    jsonKB: raw.length / 1024,
    gzipKB: gzipSync(raw, { level: 9 }).length / 1024,
    data: JSON.parse(raw),
    roads: p.roads && { type: 'FeatureCollection', features: p.roads.map((id) => JSON.parse(readFileSync(here(`demo/data/${id}.geojson`), 'utf8'))) },
  };
});

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('demo/main.ts', root))],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  write: false,
});

const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script');
const data = JSON.stringify(places).replaceAll('<', '\\u003c');
const html = readFileSync(here('demo/template.html'), 'utf8').replace('{{DATA}}', () => data).replace('{{SCRIPT}}', () => script);

mkdirSync(here('demo/dist/'), { recursive: true });
writeFileSync(here('demo/dist/index.html'), html);
console.log(`demo/dist/index.html: ${(html.length / 1048576).toFixed(2)} MB (${places.length} places)`);
