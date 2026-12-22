#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { HELP, resolveArgs } from './args.js';
import { bake } from './bake.js';
import { createHttp } from './http.js';
import pkg from '../package.json' with { type: 'json' };

async function main(): Promise<void> {
  const plan = resolveArgs(process.argv.slice(2));
  if (plan === 'help') return void process.stdout.write(HELP);
  if (plan === 'version') return void process.stdout.write(`${pkg.version}\n`);

  const http = createHttp();
  const data = await bake({ bounds: plan.bounds, cells: plan.cells, name: plan.name, source: plan.source, unitM: plan.unitM, baseM: plan.baseM, water: plan.water, geology: plan.geology, http });
  const json = JSON.stringify(data);
  writeFileSync(plan.out, json);
  const kb = (n: number): string => (n / 1024).toFixed(1);
  console.error(
    `${data.source.label} (${data.source.reason})\n` +
      `${data.cols} x ${data.rows} points, ${data.minM} m to ${data.maxM} m\n` +
      `downloaded ${(http.bytes / 1048576).toFixed(1)} MB, wrote ${plan.out}: ${kb(json.length)} KB (${kb(gzipSync(json).length)} KB gzip)\n` +
      `Data source: ${data.source.attribution}` +
      (data.geology ? `\nGeology: ${data.geology.attribution}` : ''),
  );
}

main().catch((e: unknown) => {
  console.error(`landloaf: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});
