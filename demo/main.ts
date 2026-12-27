import { THEMES, mountTerrain, type BakedTerrain, type ThemeId, type Viewer } from '../src/viewer/index.js';
import { type Mark, type MarksHandle, addMarks } from '../src/marks/index.js';
import { type RouteCollection, type RouteEffectType, type RoutesHandle, addRoutes } from '../src/route/index.js';

interface Place {
  id: string;
  title: string;
  subtitle: string;
  theme: ThemeId;
  jsonKB: number;
  gzipKB: number;
  data: BakedTerrain;
  /** Roads from OpenStreetMap, drawn on the terrain. */
  roads?: RouteCollection;
  /** A circuit: numbers on the way round and a start line. */
  loop?: boolean;
  /** The road number that glows. */
  glow?: string;
}

const VIEWS = { all: 'All', terrain: 'Terrain', lines: 'Contours', color: 'Colour' } as const;
type ViewId = keyof typeof VIEWS;
const EFFECTS = { none: 'Still', flow: 'Flow', comet: 'Comet', pulse: 'Pulse', climb: 'Climb', draw: 'Draw', dot: 'Dot' } as const;
type EffectId = keyof typeof EFFECTS;

const places: Place[] = JSON.parse(document.getElementById('data')!.textContent!);
const stage = document.getElementById('stage')!;
const params = new URLSearchParams(location.hash.slice(1));

const state = {
  place: places.find((p) => p.id === params.get('place')) ?? places[0],
  theme: (params.get('theme') as ThemeId | null) ?? null,
  view: ((params.get('view') as ViewId | null) ?? 'all') as ViewId,
  water: params.get('water') !== '0',
  rotate: params.get('rotate') === '1',
  roads: params.get('roads') !== '0',
  marks: params.get('marks') !== '0',
  effect: ((params.get('effect') as EffectId | null) ?? 'comet') as EffectId,
  exaggeration: params.has('ex') ? Number(params.get('ex')) : null,
};

let viewer: Viewer | null = null;
let roads: RoutesHandle | null = null;
let marks: MarksHandle | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function buttons<T extends string>(
  host: HTMLElement,
  items: readonly (readonly [T, string])[],
  current: () => T,
  onPick: (id: T) => void,
): () => void {
  const nodes = items.map(([id, label]) => {
    const b = el('button', label);
    b.type = 'button';
    b.onclick = () => {
      onPick(id);
      refresh();
    };
    host.append(b);
    return [id, b] as const;
  });
  const refresh = (): void => {
    for (const [id, b] of nodes) b.setAttribute('aria-pressed', String(id === current()));
  };
  refresh();
  return refresh;
}

const title = document.getElementById('title')!;
const subtitle = document.getElementById('subtitle')!;
const facts = document.getElementById('facts')!;
const credits = document.getElementById('credits-text')!;
const slider = document.getElementById('ex') as HTMLInputElement;
const exValue = document.getElementById('ex-value')!;
const waterBtn = document.getElementById('water') as HTMLButtonElement;
const rotateBtn = document.getElementById('rotate') as HTMLButtonElement;
const roadsBtn = document.getElementById('roads') as HTMLButtonElement;
const marksBtn = document.getElementById('marks') as HTMLButtonElement;
const roadBar = document.getElementById('road-bar')!;
const osm = document.getElementById('osm')!;

function currentTheme(): ThemeId {
  return state.theme ?? state.place.theme;
}

function applyView(): { color: boolean; contours: boolean } {
  return {
    color: state.view === 'all' || state.view === 'color',
    contours: state.view === 'all' || state.view === 'lines',
  };
}

function describe(p: Place, v: Viewer): void {
  const t = p.data;
  title.textContent = p.title;
  subtitle.textContent = p.subtitle;
  const km = (t.widthM / 1000).toFixed(t.widthM < 10000 ? 1 : 0);
  const parts = [
    `${km} km wide`,
    `${t.minM.toFixed(0)} to ${t.maxM.toFixed(0)} m`,
    `${t.cols}×${t.rows} grid`,
    `${p.gzipKB.toFixed(1)} KB gzip`,
  ];
  if (v.terrain.autoWaterLevelM !== null) parts.push(`water at ${v.terrain.autoWaterLevelM.toFixed(0)} m`);
  facts.textContent = parts.join(' · ');
  credits.textContent = `${t.source.label}. ${t.source.attribution}` + (t.geology ? ` ${t.geology.attribution}` : '') + (p.roads ? ' Roads: © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright).' : '');
  osm.hidden = !p.roads || !state.roads;
}

/** The words and buttons follow the picture, so a light theme stays readable. */
function paintPage(v: Viewer): void {
  const { r, g, b } = v.terrain.background;
  // the colour is linear: 0.2 is about the middle grey of a screen
  document.documentElement.toggleAttribute('data-light', 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2);
}

/** The roads and marks of the place. Marks sit on the roads, so they go together. */
function drawRoads(): void {
  marks?.dispose();
  roads?.dispose();
  marks = roads = null;
  const { place } = state;
  roadBar.hidden = !place.roads;
  osm.hidden = !place.roads || !state.roads;
  if (!viewer || !place.roads || !state.roads) return;
  roads = addRoutes(viewer.terrain, place.roads, {
    style: place.loop ? 'raised' : 'casing',
    width: place.loop ? 1.8 : 1.2,
    ends: place.loop ?? false,
    ...(place.loop ? { glow: 'curtain' as const } : {}),
    rules: place.glow ? [{ where: { ref: place.glow }, glow: 'rise', order: 1 }] : [],
  });
  setEffect();
  if (!state.marks) return;
  const list: Mark[] = place.loop
    ? roads.routes.flatMap(({ route }): Mark[] => [
        ...[0.2, 0.4, 0.6, 0.8].map((at, i): Mark => ({ route, at, kind: 'number', text: i + 1 })),
        { route, at: 'highest', text: 'Highest' },
        { route, at: 'lowest', text: 'Lowest' },
      ])
    : roads.routes.map(({ properties, route }) => ({ route, at: 0.5, text: `Road ${String(properties.ref)}` }));
  marks = addMarks(viewer, list);
}

function setEffect(): void {
  roads?.setEffect(state.effect === 'none' ? null : (state.effect as RouteEffectType), state.place.glow ? { ref: state.place.glow } : undefined);
}

function mount(): void {
  marks?.dispose();
  roads?.dispose();
  marks = roads = null;
  viewer?.dispose();
  const p = state.place;
  const { color, contours } = applyView();
  viewer = mountTerrain(stage, p.data, {
    theme: currentTheme(),
    color,
    contours,
    water: state.water ? (p.data.hints.water ?? 'auto') : false,
    exaggeration: state.exaggeration ?? undefined,
    autoRotate: state.rotate,
    preserveDrawingBuffer: params.get('shot') === '1',
  });
  describe(p, viewer);
  paintPage(viewer);
  slider.value = String(viewer.terrain.exaggeration);
  exValue.textContent = `×${viewer.terrain.exaggeration}`;
  const hasWater = viewer.terrain.autoWaterLevelM !== null;
  waterBtn.disabled = !hasWater;
  waterBtn.title = hasWater ? '' : 'No water found in this area';
  waterBtn.setAttribute('aria-pressed', String(hasWater && state.water));
  rotateBtn.setAttribute('aria-pressed', String(state.rotate));
  drawRoads();
}

function update(): void {
  if (!viewer) return;
  const { color, contours } = applyView();
  viewer.terrain.update({
    theme: currentTheme(),
    color,
    contours,
    water: state.water ? (state.place.data.hints.water ?? 'auto') : false,
  });
  roads?.recolor();
  paintPage(viewer);
}

const refreshPlaces = buttons(
  document.getElementById('places')!,
  places.map((p) => [p.id, p.title] as const),
  () => state.place.id,
  (id) => {
    state.place = places.find((p) => p.id === id)!;
    state.exaggeration = null;
    mount();
    refreshThemes();
  },
);
const refreshViews = buttons(
  document.getElementById('views')!,
  Object.entries(VIEWS) as [ViewId, string][],
  () => state.view,
  (id) => {
    state.view = id;
    update();
  },
);
const refreshThemes = buttons(
  document.getElementById('themes')!,
  (Object.keys(THEMES) as ThemeId[]).map((id) => [id, THEMES[id].label] as const),
  currentTheme,
  (id) => {
    state.theme = id;
    if (state.view === 'terrain' || state.view === 'lines') state.view = 'all';
    update();
    refreshViews();
  },
);

waterBtn.onclick = () => {
  state.water = !state.water;
  waterBtn.setAttribute('aria-pressed', String(state.water && !waterBtn.disabled));
  update();
};
const refreshEffects = buttons(
  document.getElementById('effects')!,
  Object.entries(EFFECTS) as [EffectId, string][],
  () => state.effect,
  (id) => {
    state.effect = id;
    setEffect();
  },
);
roadsBtn.onclick = () => {
  state.roads = !state.roads;
  roadsBtn.setAttribute('aria-pressed', String(state.roads));
  drawRoads();
};
marksBtn.onclick = () => {
  state.marks = !state.marks;
  marksBtn.setAttribute('aria-pressed', String(state.marks));
  drawRoads();
};
rotateBtn.onclick = () => {
  state.rotate = !state.rotate;
  if (viewer) viewer.controls.autoRotate = state.rotate;
  rotateBtn.setAttribute('aria-pressed', String(state.rotate));
};
slider.oninput = () => {
  state.exaggeration = Number(slider.value);
  exValue.textContent = `×${state.exaggeration}`;
  viewer?.terrain.update({ exaggeration: state.exaggeration });
  // the roads and marks stand on the old heights
  drawRoads();
};

// the buttons sit under the picture, never on it
const ui = document.querySelector<HTMLElement>('.ui')!;
new ResizeObserver(() => document.documentElement.style.setProperty('--ui', `${ui.offsetHeight + 20}px`)).observe(ui);

mount();
refreshPlaces();
refreshViews();
refreshThemes();
refreshEffects();

// For automated screenshots.
(window as unknown as { __demo: unknown }).__demo = {
  ready: true,
  get viewer() {
    return viewer;
  },
  get roads() {
    return roads;
  },
  get marks() {
    return marks;
  },
  set(patch: { place?: string; theme?: ThemeId; view?: ViewId; water?: boolean; ex?: number }) {
    if (patch.place) state.place = places.find((p) => p.id === patch.place) ?? state.place;
    if (patch.theme) state.theme = patch.theme;
    if (patch.view) state.view = patch.view;
    if (patch.water !== undefined) state.water = patch.water;
    state.exaggeration = patch.ex ?? null;
    mount();
    viewer?.render();
  },
};
