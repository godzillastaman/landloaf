/**
 * Dots, numbers and bubbles at places on the terrain. The words are HTML, so your CSS can restyle
 * them. Loaded on its own (`landloaf/marks`).
 */
import type * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { RouteHandle } from '../route/route.js';
import type { TerrainHandle } from '../viewer/terrain.js';

/** What `mountTerrain()` returns. With your own scene, pass these four. */
export interface MarksTarget {
  terrain: TerrainHandle;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
}

/** One place: on the map, in the scene, or on a route. */
export type MarkPlace =
  | { lat: number; lon: number; heightM?: number }
  | { x: number; z: number; heightM?: number }
  /** `at` is a share of the way, 0 (start) to 1 (end), or the route's highest or lowest point. */
  | { route: RouteHandle; at: number | 'highest' | 'lowest' };

export type Mark = MarkPlace & {
  /** `dot` a point, `number` a round badge, `bubble` a label above the place. Default: `bubble` with a text, else `dot`. */
  kind?: 'dot' | 'number' | 'bubble';
  text?: string | number;
  /** Added to the element, for your CSS. */
  className?: string;
  /** Your own element instead of `kind` and `text`. */
  element?: HTMLElement;
};

export interface MarksHandle {
  /** One element for each mark, in the same order. */
  elements: readonly HTMLElement[];
  setVisible(visible: boolean): void;
  dispose(): void;
}

// `:where()` weighs nothing, so any rule of yours wins
const CSS = `
:where(.landloaf-mark) { font: 600 12px/1.2 system-ui, sans-serif; color: #12171a; white-space: nowrap; }
:where(.landloaf-dot) { width: 10px; height: 10px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 2px #12171a; }
:where(.landloaf-number) { min-width: 20px; height: 20px; padding: 0 5px; box-sizing: border-box; border-radius: 10px; background: #fff; box-shadow: 0 0 0 1.5px #12171a; text-align: center; line-height: 20px; }
:where(.landloaf-bubble) { position: relative; padding: 5px 9px; border-radius: 6px; background: #fff; box-shadow: 0 1px 4px rgb(0 0 0 / .4); }
:where(.landloaf-bubble)::after { content: ''; position: absolute; left: 50%; top: 100%; margin-left: -5px; border: 5px solid transparent; border-top-color: #fff; border-bottom: 0; }
`;

interface Layer {
  css: CSS2DRenderer;
  users: number;
  remove(): void;
}
const layers = new WeakMap<THREE.Scene, Layer>();

/** One HTML layer for each scene, drawn right after the scene itself. */
function layerOf({ renderer, scene }: MarksTarget): Layer {
  const known = layers.get(scene);
  if (known) return known;
  const canvas = renderer.domElement;
  const parent = canvas.parentElement;
  if (!parent) throw new Error('Put the canvas in the page before adding marks.');
  const css = new CSS2DRenderer();
  const { style } = css.domElement;
  style.position = 'absolute';
  style.pointerEvents = 'none';
  const sheet = document.createElement('style');
  sheet.textContent = CSS;
  parent.append(sheet, css.domElement);

  const before = scene.onAfterRender;
  let size = '';
  const after: typeof before = function (this: THREE.Scene, ...args) {
    before.apply(this, args);
    // only the picture on the page: not a shadow map or an off-screen copy
    if (args[0] !== renderer || renderer.getRenderTarget() !== null) return;
    const place = `${canvas.offsetLeft},${canvas.offsetTop},${canvas.clientWidth},${canvas.clientHeight}`;
    if (place !== size) {
      size = place;
      style.left = `${canvas.offsetLeft}px`;
      style.top = `${canvas.offsetTop}px`;
      css.setSize(canvas.clientWidth, canvas.clientHeight);
    }
    css.render(scene, args[2]);
  };
  scene.onAfterRender = after;
  const layer: Layer = {
    css,
    users: 0,
    remove() {
      if (scene.onAfterRender === after) scene.onAfterRender = before;
      sheet.remove();
      css.domElement.remove();
      layers.delete(scene);
    },
  };
  layers.set(scene, layer);
  return layer;
}

/** Scene position of a mark, a little above the ground so a dot is not half buried. */
export function placeOf(terrain: TerrainHandle, place: MarkPlace): { x: number; y: number; z: number } {
  if ('route' in place) {
    const { route, at } = place;
    return route.pointAt(at === 'highest' ? route.highest : at === 'lowest' ? route.lowest : at);
  }
  const { x, y, z } = 'lat' in place ? terrain.project(place.lat, place.lon) : { x: place.x, y: terrain.sample(place.x, place.z).y, z: place.z };
  return { x, y: place.heightM === undefined ? y : terrain.heightToY(place.heightM), z };
}

function elementOf(mark: Mark): HTMLElement {
  const kind = mark.kind ?? (mark.text === undefined ? 'dot' : 'bubble');
  const node = mark.element ?? document.createElement('div');
  if (!mark.element) {
    node.className = `landloaf-mark landloaf-${kind}`;
    if (mark.text !== undefined) node.textContent = String(mark.text);
  }
  if (mark.className) node.classList.add(...mark.className.split(/\s+/).filter(Boolean));
  if (mark.element || kind !== 'bubble') return node;
  // the layer moves the outer element; the inner one keeps room for the tip of the bubble
  const outer = document.createElement('div');
  outer.style.paddingBottom = '9px';
  outer.append(node);
  return outer;
}

export function addMarks(target: MarksTarget, marks: readonly Mark[]): MarksHandle {
  const { terrain } = target;
  const places = marks.map((mark) => placeOf(terrain, mark));
  const layer = layerOf(target);
  layer.users++;
  const objects = marks.map((mark, i) => {
    const object = new CSS2DObject(elementOf(mark));
    object.position.set(places[i]!.x, places[i]!.y + 0.4, places[i]!.z);
    // the tip of a bubble is at the place; the others sit on it
    const bubble = !mark.element && (mark.kind ?? (mark.text === undefined ? 'dot' : 'bubble')) === 'bubble';
    object.center.set(0.5, bubble ? 1 : 0.5);
    terrain.object.add(object);
    return object;
  });
  let gone = false;
  return {
    elements: objects.map((o, i) => (marks[i]!.element ?? o.element.querySelector<HTMLElement>('.landloaf-mark') ?? o.element)),
    setVisible(visible) {
      for (const o of objects) o.visible = visible;
    },
    dispose() {
      if (gone) return;
      gone = true;
      for (const o of objects) {
        terrain.object.remove(o);
        o.element.remove();
      }
      if (--layer.users === 0) layer.remove();
    },
  };
}
