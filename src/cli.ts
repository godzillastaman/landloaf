#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { gzipSync } from 'node:zlib';
import { HELP, resolveArgs } from './args.js';
import { bake } from './bake.js';
import { createHttp } from './http.js';
import { fetchWays, routeFromWays } from './osm.js';
import { ROUTE_HELP, resolveRouteArgs } from './route-args.js';
import pkg from '../package.json' with { type: 'json' };

async function route(argv: string[]): Promise<void> {
  const plan = resolveRouteArgs(argv);
  if (plan === 'help') return void process.stdout.write(ROUTE_HELP);
  const line = routeFromWays(await fetchWays(plan.ways, createHttp()), plan);
  writeFileSync(plan.out, JSON.stringify(line));
  const { closed, attribution, licenseUrl } = line.properties;
  console.error(
    `${plan.ways.length} way${plan.ways.length === 1 ? '' : 's'}, ${line.geometry.coordinates.length} points, ${closed ? 'a closed loop' : 'an open line'}\n` +
      `wrote ${plan.out}\n` +
      `Show this notice with it: ${attribution} (${licenseUrl})`,
  );
}

async function main(): Promise<void> {
  // Node gives each address 250 ms to connect, which is too short for a server on another continent
  setDefaultAutoSelectFamilyAttemptTimeout(3000);
  if (process.argv[2] === 'route') return route(process.argv.slice(3));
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
