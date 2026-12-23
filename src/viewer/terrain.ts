import * as THREE from 'three';
import type { BakedTerrain } from '../types.js';
import { LINE, MAX_LEVELS, chooseContourStepM } from './contour.js';
import { SUN, type SunOptions, sideLevel, sunDirection } from './light.js';
import { FRAGMENT, MAX_STOPS, VERTEX } from './shader.js';
import {
  type GroundPoint,
  type HeightGrid,
  type PlacementOptions,
  type SurfaceArrays,
  buildSurface,
  gridFromBaked,
  heightAtScene,
  sceneProjection,
} from './surface.js';
import { type ColorValue, type Theme, type ThemeId, type ThemeStop, getTheme, GEOLOGY_COLORS } from './themes.js';
import { detectWater, lakeMask, seaMask } from './water.js';

export interface ContourOptions {
  /** Spacing in metres. Default: the smallest round value that keeps to `maxLevels`. */
  stepM?: number;
  /** Most lines over the range. Default 24, or 18 with `light`. */
  maxLevels?: number;
  /** A height that a line passes through; the others are steps from it. Default 0 m. */
  baseM?: number;
  /** Outside this range only every 5th line is drawn. Default: the whole terrain. */
  floorM?: number;
  ceilM?: number;
}

export interface TerrainOptions extends PlacementOptions {
  /** A built-in theme name, or your own `Theme`. Default `frost`. */
  theme?: ThemeId | Theme;
  /** Colour the ground by height, as far as the theme asks. Default true. */
  color?: boolean;
  /** `false` draws no contour lines. */
  contours?: boolean | ContourOptions;
  /**
   * `'auto'` guesses a lake or sea level (baked files only), a number sets the level in metres,
   * `false` draws none. Default: the file's `hints.water`, else none.
   */
  water?: 'auto' | number | false;
  /**
   * `'lake'` wets only the largest flat area at the level, `'sea'` every flat area that reaches
   * the edge or is large, `'below'` everything at or under the level (for real sea floor).
   * Default: `'lake'` for a lake that `'auto'` found, `'sea'` for 0 m in a GLO-30 file (its sea
   * is flat), else `'below'`.
   */
  waterExtent?: 'lake' | 'sea' | 'below';
  /**
   * Height in metres where the sides end, such as 0 for sea level. Never higher than
   * `baseThickness` under the lowest point. Default: the file's `hints.baseM`, if any.
   */
  baseM?: number;
  /** Colour the sides by the file's geology, if it has any. Default true. */
  geology?: boolean;
  /** How far the sides reach under the lowest point, in scene units. Default 1.5, or 6 with geology. */
  baseThickness?: number;
  /** Height in metres that sits at y = 0 and starts the colour ramp. Default: the lowest point. */
  zeroM?: number;
  /** Height at the end of the colour ramp. Default: the highest point. */
  rampTopM?: number;
  /** A line in scene coordinates. The ground gets a soft shadow under it. */
  line?: readonly GroundPoint[];
  /**
   * Clear the depth buffer after the terrain, so whatever you draw next (a route, labels) is
   * never hidden behind a hill. Default false.
   */
  overlayOnTop?: boolean;
  /**
   * `'low'` for small or slow devices: no smoothing, no soft shadows and fewer contour lines.
   * Default `'high'`.
   */
  quality?: 'high' | 'low';
  /** @deprecated Use `quality: 'low'`. */
  light?: boolean;
  /**
   * Points drawn per cell of the grid, along each side: a whole number from 1 (no smoothing) to 8.
   * A 257×257 grid at 3 is about 590,000 vertices. Default 3, or 1 with `quality: 'low'`.
   */
  upsample?: number;
  /** Where the light on the ground and the sides comes from. Default: north-west, 45° up. */
  sun?: SunOptions;
  /** Darkest and brightest a slope gets, as a factor of its colour. Default 0.55 and 1.35. */
  shade?: { min?: number; max?: number };
  /**
   * Show the shadows that your objects cast on the ground. You also need
   * `renderer.shadowMap.enabled`, and a light and meshes with `castShadow`. Default false.
   */
  receiveShadow?: boolean;
  /** Device pixel ratio, so lines keep their width on sharp screens. Default 1. */
  pixelRatio?: number;
}

export interface TerrainHandle {
  /** Add this to your scene. */
  object: THREE.Group;
  /**
   * Scene size of the area. `height` is from the lowest to the highest point;
   * `floorY` and `topY` are where the sides end and the highest point is.
   */
  size: { width: number; depth: number; height: number; floorY: number; topY: number };
  /** The theme's page colour. The same object is kept up to date. */
  readonly background: THREE.Color;
  readonly waterLevelM: number | null;
  /** What `water: 'auto'` finds, or null. */
  readonly autoWaterLevelM: number | null;
  readonly contourStepM: number;
  readonly exaggeration: number;
  /** Ground under a scene point: metres and the matching scene height. */
  sample(x: number, z: number): { heightM: number; y: number };
  /** Scene position on the ground for a place. Baked files only. */
  project(lat: number, lon: number): { x: number; y: number; z: number };
  /** Change options without making a new object. */
  update(patch: TerrainOptions): void;
  /** 0 hides the terrain, 1 shows it. Lines appear from the lowest first. */
  setAppear(amount: number): void;
  /** 1 removes the sides and the floor shadow, for a camera that flies close. */
  setFrameFade(amount: number): void;
  dispose(): void;
}

const SHADE = { exaggeration: 2.5, min: 0.55, max: 1.35 };
const BASE_THICKNESS = 1.5;
/** Thicker when the sides carry geology, or the colours would be a hairline. */
const GEOLOGY_THICKNESS = 6;
const UPSAMPLE = 3;
const MAX_UPSAMPLE = 8;
/** Darkness of a shadow cast by your objects. */
const CAST_SHADOW = 0.35;
const LINE_SHADOW = { width: 5, blur: 1.6 };
/** Scene units the water sits above the ground it covers, so the two do not flicker. */
const WATER_LIFT = 0.08;
const MAX_LEVELS_LIGHT = 18;

const isLow = (o: TerrainOptions): boolean => (o.quality === undefined ? o.light === true : o.quality === 'low');

function upsampleOf(o: TerrainOptions): number {
  const factor = o.upsample ?? (isLow(o) ? 1 : UPSAMPLE);
  if (!(Number.isInteger(factor) && factor >= 1 && factor <= MAX_UPSAMPLE))
    throw new Error(`upsample must be a whole number from 1 to ${MAX_UPSAMPLE}.`);
  return factor;
}

const toColor = (value: ColorValue): THREE.Color => new THREE.Color(value as THREE.Color);

/** Fill all shader slots, repeating the last stop. */
function rampUniforms(stops: readonly ThemeStop[]): { colors: THREE.Color[]; at: number[] } {
  if (stops.length === 0 || stops.length > MAX_STOPS) throw new Error(`A ramp needs 1 to ${MAX_STOPS} colour stops.`);
  const sorted = [...stops].sort((a, b) => a.at - b.at);
  const full = Array.from({ length: MAX_STOPS }, (_, i) => sorted[Math.min(i, sorted.length - 1)]);
  return { colors: full.map((s) => toColor(s.color)), at: full.map((s) => s.at) };
}

function canvas2d(size: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  return new THREE.CanvasTexture(canvas);
}

interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function lineShadowTexture(line: readonly GroundPoint[], box: Box): THREE.CanvasTexture {
  const size = 512;
  const texture = canvas2d(size, (ctx) => {
    const sx = size / (box.maxX - box.minX);
    const sz = size / (box.maxZ - box.minZ);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'black';
    ctx.filter = `blur(${LINE_SHADOW.blur * sx}px)`;
    ctx.lineWidth = LINE_SHADOW.width * sx;
    ctx.beginPath();
    line.forEach((p, i) => {
      const x = (p.x - box.minX) * sx;
      const y = (p.z - box.minZ) * sz;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
  });
  texture.flipY = false;
  return texture;
}

/** A soft square, dark in the middle, for the shadow under the block. */
function floorShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  return canvas2d(size, (ctx) => {
    const pad = size * 0.17;
    ctx.filter = `blur(${size * 0.07}px)`;
    ctx.fillStyle = 'black';
    ctx.fillRect(pad, pad, size - pad * 2, size - pad * 2);
  });
}

function isBaked(source: BakedTerrain | HeightGrid): source is BakedTerrain {
  return 'bounds' in source;
}

export function createTerrain(source: BakedTerrain | HeightGrid, options: TerrainOptions = {}): TerrainHandle {
  let opts: TerrainOptions = { ...options };
  const autoWater = isBaked(source) ? detectWater(source) : null;
  const autoWaterLevelM = autoWater?.levelM ?? null;
  const object = new THREE.Group();
  const background = new THREE.Color();
  let appear = 1;
  let fade = 0;
  let stepM = 1;
  let waterM: number | null = null;

  const contourOptions = (o: TerrainOptions): ContourOptions => (typeof o.contours === 'object' ? o.contours : {});

  function build() {
    const grid = isBaked(source) ? gridFromBaked(source, opts) : source;
    let lowM = Infinity;
    for (let i = 0; i < grid.heightsM.length; i++) lowM = Math.min(lowM, grid.heightsM[i]);
    const zeroM = opts.zeroM ?? lowM;
    const wanted = opts.water ?? (isBaked(source) ? source.hints.water : undefined) ?? false;
    const levelM = wanted === 'auto' ? autoWaterLevelM : wanted === false ? null : wanted;
    const flatSea = levelM === 0 && isBaked(source) && source.source.id === 'glo30';
    const foundLake = wanted === 'auto' && autoWater?.kind === 'lake';
    const extent = opts.waterExtent ?? (foundLake ? 'lake' : flatSea ? 'sea' : 'below');
    const mask = extent === 'lake' ? lakeMask : extent === 'sea' ? seaMask : undefined;
    const lake = levelM !== null && mask ? { levelM, mask: mask(grid.cols, grid.heightsM, levelM) } : undefined;
    const surface: SurfaceArrays = buildSurface(grid, {
      lake,
      zeroM,
      upsample: upsampleOf(opts),
      slopeExaggeration: SHADE.exaggeration,
    });
    const { cols, rows, positions } = surface;
    const box: Box = {
      minX: grid.x0,
      maxX: grid.x0 + (grid.cols - 1) * grid.cellX,
      minZ: grid.z0,
      maxZ: grid.z0 + (grid.rows - 1) * grid.cellZ,
    };
    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const geometry = track(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('heightM', new THREE.BufferAttribute(surface.heights, 1));
    geometry.setAttribute('slope', new THREE.BufferAttribute(surface.slopes, 3));
    geometry.setAttribute('wet', new THREE.BufferAttribute(surface.wet, 1));
    geometry.setAttribute('uv', new THREE.BufferAttribute(surface.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(surface.indices, 1));

    const shadowMap = opts.line && !isLow(opts) ? track(lineShadowTexture(opts.line, box)) : null;
    const uniforms: Record<string, THREE.IUniform> = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uShadowMap: { value: shadowMap },
      uLightDir: { value: new THREE.Vector3() },
    };
    // every other uniform is filled by paint() before the first frame
    for (const name of [
      'uAbove', 'uAboveAt', 'uBelow', 'uBelowAt', 'uGround', 'uLine', 'uLineMode', 'uTint', 'uBase', 'uDomain',
      'uLevel', 'uWaterOn', 'uLake', 'uLines', 'uStep', 'uOffset', 'uFloor', 'uCeil', 'uPixelRatio', 'uLineWidth',
      'uMajorWidth', 'uLineOpacity', 'uMajorOpacity', 'uMajorEvery', 'uShadeMin', 'uShadeMax', 'uShadow', 'uBg',
      'uAppear', 'uMinM', 'uSpanM',
    ])
      uniforms[name] = { value: 0 };
    const material = track(
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        side: THREE.DoubleSide,
        fog: true,
        uniforms,
      }),
    );

    const group = new THREE.Group();
    const top = new THREE.Mesh(geometry, material);
    top.renderOrder = -10;
    group.add(top);

    // shadows of your objects, on a second mesh that shares the surface
    let cast: THREE.Mesh<THREE.BufferGeometry, THREE.ShadowMaterial> | null = null;
    if (opts.receiveShadow) {
      // the normals are only read for the shadow bias; the terrain shader has its own
      geometry.computeVertexNormals();
      cast = new THREE.Mesh(
        geometry,
        track(
          new THREE.ShadowMaterial({
            // blended by hand so it stays in the opaque pass, like the water
            transparent: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.SrcAlphaFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            blendSrcAlpha: THREE.OneFactor,
            blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          }),
        ),
      );
      cast.receiveShadow = true;
      cast.renderOrder = -9.8;
      group.add(cast);
    }

    // sides: from the edge of the surface down to a flat bottom
    const floorM = contourOptions(opts).floorM;
    const lowest = Math.min(surface.minM, floorM === undefined ? Infinity : floorM - zeroM);
    const rocks = opts.geology !== false && isBaked(source) ? source.geology?.edge : undefined;
    const baseM = opts.baseM ?? (isBaked(source) ? source.hints.baseM : undefined);
    const underLowest = lowest * grid.yPerM - (opts.baseThickness ?? (rocks ? GEOLOGY_THICKNESS : BASE_THICKNESS));
    const baseY = baseM === undefined ? underLowest : Math.min((baseM - zeroM) * grid.yPerM, underLowest);
    const edge: number[] = [];
    for (let c = 0; c < cols; c++) edge.push(c);
    for (let r = 1; r < rows; r++) edge.push(r * cols + cols - 1);
    for (let c = cols - 2; c >= 0; c--) edge.push((rows - 1) * cols + c);
    for (let r = rows - 2; r >= 0; r--) edge.push(r * cols);
    const sidePositions = new Float32Array(edge.length * 6);
    edge.forEach((i, j) => {
      const [x, y, z] = positions.subarray(i * 3, i * 3 + 3);
      sidePositions.set([x, y, z, x, baseY, z], j * 6);
    });
    const corners = [0, cols - 1, cols + rows - 2, 2 * cols + rows - 3, edge.length - 1];
    const sides = [0, 1, 2, 3].map((s) => {
      const index: number[] = [];
      for (let j = corners[s]; j < corners[s + 1]; j++) {
        const a = j * 2;
        index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
      const g = track(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.BufferAttribute(sidePositions.slice(), 3));
      g.setIndex(index);
      // one colour per panel, so the borders between rocks stay sharp
      const shape = rocks ? track(g.toNonIndexed()) : g;
      if (rocks) shape.setAttribute('color', new THREE.BufferAttribute(new Float32Array(index.length * 3), 3));
      const mesh = new THREE.Mesh(
        shape,
        track(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: rocks !== undefined })),
      );
      mesh.renderOrder = -10;
      group.add(mesh);
      return mesh;
    });

    const width = box.maxX - box.minX;
    const depth = box.maxZ - box.minZ;
    const centerX = (box.minX + box.maxX) / 2;
    const centerZ = (box.minZ + box.maxZ) / 2;

    let floor: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
    if (!isLow(opts)) {
      floor = new THREE.Mesh(
        track(new THREE.PlaneGeometry(width * 1.35, depth * 1.35).rotateX(-Math.PI / 2)),
        track(
          new THREE.MeshBasicMaterial({
            map: track(floorShadowTexture()),
            depthWrite: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.SrcAlphaFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
          }),
        ),
      );
      floor.position.set(centerX, baseY - 0.5, centerZ);
      floor.renderOrder = -11;
      group.add(floor);
    }

    // a lake is drawn over its own cells only; otherwise the surface covers the whole area
    let waterShape: THREE.BufferGeometry;
    if (lake) {
      const flat = positions.slice();
      for (let i = 1; i < flat.length; i += 3) flat[i] = 0;
      const index: number[] = [];
      for (let i = 0; i < surface.indices.length; i += 3) {
        const corners3 = surface.indices.subarray(i, i + 3);
        if (corners3.every((v) => surface.wet[v] === 1)) index.push(...corners3);
      }
      waterShape = new THREE.BufferGeometry();
      waterShape.setAttribute('position', new THREE.BufferAttribute(flat, 3));
      waterShape.setIndex(index);
    } else {
      waterShape = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(centerX, 0, centerZ);
    }
    const water = new THREE.Mesh(
      track(waterShape),
      track(
        new THREE.MeshBasicMaterial({
          // blended by hand so it stays in the opaque pass: with `overlayOnTop` the depth buffer
          // is cleared before transparent things are drawn, and water would cover the hills
          blending: THREE.CustomBlending,
          blendSrc: THREE.SrcAlphaFactor,
          blendDst: THREE.OneMinusSrcAlphaFactor,
          blendSrcAlpha: THREE.OneFactor,
          blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
          opacity: 0.4,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
      ),
    );
    water.renderOrder = -9.5;
    group.add(water);

    if (opts.overlayOnTop) {
      const clear = new THREE.Mesh(
        track(new THREE.PlaneGeometry(0.001, 0.001)),
        track(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })),
      );
      clear.frustumCulled = false;
      clear.renderOrder = -9;
      clear.onBeforeRender = (renderer) => renderer.clearDepth();
      group.add(clear);
    }

    object.add(group);
    return {
      grid,
      surface,
      zeroM,
      baseY,
      material,
      sides,
      floor,
      cast,
      water,
      levelM,
      group,
      lake: lake !== undefined,
      rocks,
      dispose() {
        object.remove(group);
        for (const item of disposables) item.dispose();
      },
    };
  }

  let built = build();

  /** Push colours and ranges into the materials. Cheap: no geometry is made. */
  function paint(): void {
    const { surface, zeroM, material, sides, floor, cast, water, grid } = built;
    const theme = getTheme(opts.theme ?? 'frost');
    const contour = contourOptions(opts);
    const floorM = contour.floorM ?? surface.minM + zeroM;
    const ceilM = contour.ceilM ?? surface.maxM + zeroM;
    stepM =
      contour.stepM ??
      chooseContourStepM(ceilM - floorM, contour.maxLevels ?? (isLow(opts) ? MAX_LEVELS_LIGHT : MAX_LEVELS));
    waterM = built.levelM;
    const level = waterM === null ? 0 : waterM - zeroM;
    // the sea starts the ramp at its surface; dry ground beside a lake can lie lower than the lake
    const rampBase = waterM === null || built.lake ? 0 : Math.max(level, surface.minM);
    const rampTop = opts.rampTopM === undefined ? surface.maxM : opts.rampTopM - zeroM;

    background.copy(toColor(theme.background));
    const above = rampUniforms(theme.above);
    const below = rampUniforms(theme.below);
    const lineColor = theme.lines.color;
    const fixed = lineColor !== 'ramp' && lineColor !== 'shade';
    const values: Record<string, unknown> = {
      uAbove: above.colors,
      uAboveAt: above.at,
      uBelow: below.colors,
      uBelowAt: below.at,
      uGround: toColor(theme.ground),
      uLineMode: fixed ? 0 : lineColor === 'ramp' ? 1 : 2,
      uLine: toColor(fixed ? lineColor : '#ffffff'),
      uTint: opts.color === false ? 0 : theme.tint,
      uBase: rampBase,
      uDomain: Math.max(rampTop - rampBase, 0.1),
      uLevel: level,
      uWaterOn: waterM === null ? 0 : 1,
      uLake: built.lake ? 1 : 0,
      uLines: opts.contours === false ? 0 : 1,
      uStep: stepM,
      uOffset: zeroM - (contour.baseM ?? 0),
      uFloor: floorM - zeroM,
      uCeil: ceilM - zeroM,
      uPixelRatio: opts.pixelRatio ?? 1,
      uLineWidth: LINE.width,
      uMajorWidth: LINE.majorWidth,
      uLineOpacity: theme.lines.opacity,
      uMajorOpacity: theme.lines.majorOpacity,
      uMajorEvery: LINE.majorEvery,
      uShadeMin: opts.shade?.min ?? SHADE.min,
      uShadeMax: opts.shade?.max ?? SHADE.max,
      uShadow: material.uniforms.uShadowMap.value ? theme.lineShadow : 0,
      uBg: background,
      uAppear: appear,
      uMinM: surface.minM,
      uSpanM: Math.max(surface.maxM - surface.minM, 0.1),
    };
    for (const [name, value] of Object.entries(values)) material.uniforms[name].value = value;
    (material.uniforms.uLightDir.value as THREE.Vector3).set(...sunDirection(opts.sun));

    const solid = Math.min(1, appear * 1.6);
    const hidden = 1 - solid * (1 - fade);
    const shaded = (value: ColorValue, level: number): THREE.Color =>
      toColor(value).multiplyScalar(level).lerp(background, hidden);
    sides.forEach((mesh, s) => {
      const { rocks } = built;
      const brightness = sideLevel(s, opts.sun?.azimuth ?? SUN.azimuth);
      if (!rocks) mesh.material.color.copy(shaded(theme.side, brightness));
      else {
        const colors = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
        const panels = colors.count / 6;
        const perSide = rocks.length / 4;
        for (let panel = 0; panel < panels; panel++) {
          const rock = rocks[s * perSide + Math.floor(((panel + 0.5) / panels) * perSide)];
          const c = shaded(rock === 'unknown' ? theme.side : GEOLOGY_COLORS[rock], brightness);
          for (let v = 0; v < 6; v++) colors.setXYZ(panel * 6 + v, c.r, c.g, c.b);
        }
        colors.needsUpdate = true;
      }
      // a camera outside the block must not have a side in front of the ground
      mesh.visible = fade < 1;
    });
    if (cast) cast.material.opacity = CAST_SHADOW * solid;
    if (floor) {
      floor.material.color.set(0x000000);
      floor.material.opacity = theme.floorShadow * solid * (1 - fade);
      floor.visible = fade < 1;
    }

    water.visible = waterM !== null;
    if (waterM !== null) {
      water.material.color.copy(toColor(theme.water));
      // lift a hair so a flat lake at exactly this height does not flicker against it
      water.position.y = level * grid.yPerM + WATER_LIFT;
    }
    // the inner group, so that `object.visible` stays yours
    built.group.visible = appear > 0;
  }

  const size = { width: 0, depth: 0, height: 0, floorY: 0, topY: 0 };
  const measure = (): void => {
    size.width = (built.grid.cols - 1) * built.grid.cellX;
    size.depth = (built.grid.rows - 1) * built.grid.cellZ;
    size.height = (built.surface.maxM - built.surface.minM) * built.grid.yPerM;
    size.floorY = built.baseY;
    size.topY = (built.surface.maxM - built.zeroM) * built.grid.yPerM;
  };
  measure();
  paint();

  const sample = (x: number, z: number): { heightM: number; y: number } => {
    const heightM = heightAtScene(built.grid, x, z);
    return { heightM, y: (heightM - built.zeroM) * built.grid.yPerM };
  };

  /** Options that change the geometry, not only the paint. */
  const SHAPE = ['exaggeration', 'yPerM', 'widthUnits', 'toScene', 'zeroM', 'line', 'light', 'quality', 'upsample', 'receiveShadow', 'overlayOnTop', 'water', 'waterExtent', 'baseThickness', 'baseM', 'geology'] as const;

  return {
    object,
    size,
    background,
    get waterLevelM() {
      return waterM;
    },
    autoWaterLevelM,
    get contourStepM() {
      return stepM;
    },
    get exaggeration() {
      return opts.exaggeration ?? (isBaked(source) ? source.hints.exaggeration : 1);
    },
    sample,
    project(lat, lon) {
      if (!isBaked(source)) throw new Error('project() needs a baked file. With your own grid, use sample().');
      const { x, z } = sceneProjection(source, opts)(lat, lon);
      return { x, y: sample(x, z).y, z };
    },
    update(patch) {
      const floorChanged =
        patch.contours !== undefined && contourOptions(patch).floorM !== contourOptions(opts).floorM;
      const rebuild = floorChanged || SHAPE.some((key) => patch[key] !== undefined && patch[key] !== opts[key]);
      opts = { ...opts, ...patch };
      if (rebuild) {
        built.dispose();
        built = build();
        measure();
      }
      paint();
    },
    setAppear(amount) {
      appear = Math.min(1, Math.max(0, amount));
      paint();
    },
    setFrameFade(amount) {
      fade = Math.min(1, Math.max(0, amount));
      paint();
    },
    dispose() {
      built.dispose();
    },
  };
}
