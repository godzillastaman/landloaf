import * as THREE from 'three';
import type { BakedTerrain } from '../types.js';
import { LINE, chooseContourStepM } from './contour.js';
import { buildTerrainArrays } from './geometry.js';
import { FRAGMENT, VERTEX } from './shader.js';
import { type Theme, type ThemeId, getTheme, parseHex, rampBytes } from './themes.js';
import { detectWaterLevelM } from './water.js';

export interface TerrainOptions {
  /** A built-in theme name, or your own `Theme`. Default `mono`. */
  theme?: ThemeId | Theme;
  /** Colour the ground by height. Default true. */
  color?: boolean;
  /** Draw contour lines. Default true. */
  contours?: boolean;
  /** Contour spacing in metres. Default: the file's hint. */
  contourStepM?: number;
  /**
   * Water surface. `'auto'` guesses a lake or sea level from the heights,
   * a number sets the level in metres, `false` draws none. Default `'auto'`.
   */
  water?: 'auto' | number | false;
  /** Vertical exaggeration. Default: the file's hint. */
  exaggeration?: number;
  /** Device pixel ratio, so lines keep their width on sharp screens. Default 1. */
  pixelRatio?: number;
}

export interface TerrainHandle {
  /** Add this to your scene. The area is centred on the origin, 100 units wide. */
  object: THREE.Group;
  /** Scene size of the area. `height` is from the lowest to the highest point. */
  size: { width: number; depth: number; height: number };
  /** Water level in use, in metres, or null for none. */
  readonly waterLevelM: number | null;
  /** What `water: 'auto'` finds for this file, or null. Use it to know if a water switch makes sense. */
  readonly autoWaterLevelM: number | null;
  readonly contourStepM: number;
  readonly exaggeration: number;
  /** Change options without rebuilding. */
  update(patch: TerrainOptions): void;
  dispose(): void;
}

// Light from the north-west, 45° up, like a map. Values follow the look used on the RCC site.
const AZIMUTH = (315 * Math.PI) / 180;
const ALTITUDE = (45 * Math.PI) / 180;
const SHADE = { k: 2.5, min: 0.55, max: 1.35 };

function rampTexture(stops: Theme['above']): THREE.DataTexture {
  const tex = new THREE.DataTexture(rampBytes(stops), 256, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function rgb01(hex: string): THREE.Vector3 {
  const [r, g, b] = parseHex(hex);
  return new THREE.Vector3(r / 255, g / 255, b / 255);
}

export function createTerrain(terrain: BakedTerrain, options: TerrainOptions = {}): TerrainHandle {
  const autoWaterLevelM = detectWaterLevelM(terrain);
  const state = {
    theme: getTheme(options.theme ?? 'mono'),
    color: options.color ?? true,
    contours: options.contours ?? true,
    contourStepM: options.contourStepM ?? terrain.hints.contourStepM,
    water: options.water ?? ('auto' as 'auto' | number | false),
    exaggeration: options.exaggeration ?? terrain.hints.exaggeration,
    pixelRatio: options.pixelRatio ?? 1,
  };
  if (!(state.contourStepM > 0)) state.contourStepM = chooseContourStepM(terrain.maxM - terrain.minM);

  const waterLevel = (): number | null =>
    state.water === 'auto' ? autoWaterLevelM : state.water === false ? null : state.water;

  let arrays = buildTerrainArrays(terrain, { exaggeration: state.exaggeration });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(arrays.positions, 3));
  geometry.setAttribute('aH', new THREE.BufferAttribute(arrays.heightsM, 1));
  geometry.setIndex(new THREE.BufferAttribute(arrays.indices, 1));
  geometry.computeVertexNormals();

  let above = rampTexture(state.theme.above);
  let below = rampTexture(state.theme.below);
  const light = new THREE.Vector3(
    Math.sin(AZIMUTH) * Math.cos(ALTITUDE),
    Math.sin(ALTITUDE),
    -Math.cos(AZIMUTH) * Math.cos(ALTITUDE),
  );
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uAbove: { value: above },
      uBelow: { value: below },
      uMin: { value: terrain.minM },
      uMax: { value: terrain.maxM },
      uLevel: { value: terrain.minM },
      uBase: { value: terrain.minM },
      uWaterOn: { value: 0 },
      uColor: { value: 1 },
      uLines: { value: 1 },
      uStep: { value: 1 },
      uMajorEvery: { value: LINE.majorEvery },
      uWidth: { value: LINE.width },
      uMajorWidth: { value: LINE.majorWidth },
      uLineOpacity: { value: 0.5 },
      uMajorOpacity: { value: 0.85 },
      uLineAuto: { value: 0 },
      uLineColor: { value: new THREE.Vector3(1, 1, 1) },
      uPR: { value: 1 },
      uShadeK: { value: SHADE.k },
      uShadeRange: { value: new THREE.Vector2(SHADE.min, SHADE.max) },
      uLightDir: { value: light },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);

  const waterGeometry = new THREE.PlaneGeometry(arrays.width, arrays.depth);
  waterGeometry.rotateX(-Math.PI / 2);
  const waterMaterial = new THREE.MeshBasicMaterial({
    color: state.theme.water,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const water = new THREE.Mesh(waterGeometry, waterMaterial);
  water.renderOrder = 1;

  const object = new THREE.Group();
  object.add(mesh, water);

  const handle: TerrainHandle = {
    object,
    size: { width: arrays.width, depth: arrays.depth, height: (terrain.maxM - terrain.minM) * arrays.yPerM },
    get waterLevelM() {
      return waterLevel();
    },
    autoWaterLevelM,
    get contourStepM() {
      return state.contourStepM;
    },
    get exaggeration() {
      return state.exaggeration;
    },
    update(patch) {
      const heightChanged = patch.exaggeration !== undefined && patch.exaggeration !== state.exaggeration;
      if (patch.theme !== undefined) state.theme = getTheme(patch.theme);
      if (patch.color !== undefined) state.color = patch.color;
      if (patch.contours !== undefined) state.contours = patch.contours;
      if (patch.contourStepM !== undefined) state.contourStepM = patch.contourStepM;
      if (patch.water !== undefined) state.water = patch.water;
      if (patch.exaggeration !== undefined) state.exaggeration = patch.exaggeration;
      if (patch.pixelRatio !== undefined) state.pixelRatio = patch.pixelRatio;

      if (patch.theme !== undefined) {
        above.dispose();
        below.dispose();
        above = rampTexture(state.theme.above);
        below = rampTexture(state.theme.below);
        material.uniforms.uAbove.value = above;
        material.uniforms.uBelow.value = below;
        waterMaterial.color.set(state.theme.water);
      }
      if (heightChanged) {
        arrays = buildTerrainArrays(terrain, { exaggeration: state.exaggeration });
        (geometry.getAttribute('position') as THREE.BufferAttribute).array.set(arrays.positions);
        geometry.getAttribute('position').needsUpdate = true;
        geometry.computeVertexNormals();
        handle.size.height = (terrain.maxM - terrain.minM) * arrays.yPerM;
      }

      const level = waterLevel();
      const u = material.uniforms;
      u.uWaterOn.value = level === null ? 0 : 1;
      u.uLevel.value = level ?? terrain.minM;
      u.uBase.value = level === null ? terrain.minM : Math.max(level, terrain.minM);
      u.uColor.value = state.color ? 1 : 0;
      u.uLines.value = state.contours ? 1 : 0;
      u.uStep.value = state.contourStepM;
      u.uPR.value = state.pixelRatio;
      const lines = state.theme.lines;
      u.uLineAuto.value = lines.color === null ? 1 : 0;
      if (lines.color !== null) u.uLineColor.value = rgb01(lines.color);
      u.uLineOpacity.value = lines.opacity;
      u.uMajorOpacity.value = lines.majorOpacity;

      water.visible = level !== null;
      if (level !== null) {
        // Lift the surface a hair so a flat lake at exactly this height doesn't flicker against it.
        const lift = Math.max(terrain.unitM * 0.5, (terrain.maxM - terrain.minM) * 0.0005);
        water.position.y = (level - terrain.minM + lift) * arrays.yPerM;
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      above.dispose();
      below.dispose();
      waterGeometry.dispose();
      waterMaterial.dispose();
    },
  };
  handle.update({});
  return handle;
}
