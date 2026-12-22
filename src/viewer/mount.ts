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

export interface Viewer {
  terrain: TerrainHandle;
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

  const { width, depth, height } = handle.size;
  const base = Math.max(width, depth);
  const camera = new THREE.PerspectiveCamera(35, 1, base * 0.005, base * 30);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.autoRotate = options.autoRotate ?? false;
  controls.target.set(0, height * 0.3, 0);

  const resize = (): void => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  // a narrow screen needs to stand farther back to fit the area
  const fit = Math.max(1, 1.55 / camera.aspect);
  camera.position.set(0.18 * base * fit, 1.25 * base * fit + height * 0.5, 0.92 * base * fit);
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
