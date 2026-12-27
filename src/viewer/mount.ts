import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { BakedTerrain } from '../types.js';
import { type TerrainHandle, type TerrainOptions, createTerrain } from './terrain.js';

export interface MountOptions extends TerrainOptions {
  /** Page background behind the terrain. Default: the theme's. */
  background?: string;
  /** Slowly turn the view. Default false. */
  autoRotate?: boolean;
  /** Keep the picture in the canvas after drawing, so it can be saved as an image. Default false. */
  preserveDrawingBuffer?: boolean;
}

/** Room left around the terrain when it is first shown. */
const FIT_MARGIN = 1.05;

export interface Viewer {
  terrain: TerrainHandle;
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  /** Draw one frame now. */
  render(): void;
  dispose(): void;
}

/**
 * The shortest way to see a baked file: makes a canvas inside `container`, adds orbit
 * controls and starts drawing. The container needs a size (for example `height: 100vh`).
 */
export function mountTerrain(container: HTMLElement, terrain: BakedTerrain, options: MountOptions = {}): Viewer {
  const pixelRatio = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 2);
  const handle = createTerrain(terrain, { ...options, water: options.water ?? terrain.hints.water ?? 'auto', pixelRatio });

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
  });
  renderer.setPixelRatio(pixelRatio);
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  // follows the theme unless a colour was given
  scene.background = options.background ? new THREE.Color(options.background) : handle.background;
  scene.add(handle.object);

  const { width, depth, floorY, topY } = handle.size;
  const base = Math.max(width, depth);
  const camera = new THREE.PerspectiveCamera(35, 1, base * 0.005, base * 30);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.autoRotate = options.autoRotate ?? false;
  controls.target.set(0, (floorY + topY) / 2, 0);

  const resize = (): void => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();

  // stand just far enough back for every corner of the loaf, sides included
  const away = new THREE.Vector3(0.18, 1.25, 0.92).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(away).normalize();
  const up = away.clone().cross(right);
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const tanH = tanV * camera.aspect;
  let distance = 0;
  const corner = new THREE.Vector3();
  for (const x of [-width / 2, width / 2]) {
    for (const y of [floorY, topY]) {
      for (const z of [-depth / 2, depth / 2]) {
        corner.set(x, y, z).sub(controls.target);
        const needed = Math.max(Math.abs(corner.dot(right)) / tanH, Math.abs(corner.dot(up)) / tanV);
        distance = Math.max(distance, needed + corner.dot(away));
      }
    }
  }
  camera.position.copy(controls.target).addScaledVector(away, distance * FIT_MARGIN);
  controls.update();

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(container);

  const render = (): void => {
    controls.update();
    renderer.render(scene, camera);
  };
  renderer.setAnimationLoop(render);

  return {
    terrain: handle,
    scene,
    renderer,
    camera,
    controls,
    render,
    dispose() {
      renderer.setAnimationLoop(null);
      observer?.disconnect();
      controls.dispose();
      handle.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
