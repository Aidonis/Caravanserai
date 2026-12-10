import * as THREE from "three";

export const VIEW_HEIGHT = 100;

export interface StageRenderer {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  viewWidth: number;
  viewHeight: number;
  resize(): void;
  render(): void;
  dispose(): void;
}

/**
 * A single forward WebGL2 pass: no EffectComposer, no LUTPass, no offscreen
 * half-float targets. Pixel ratio is capped at 2 for mobile fill-rate budgets.
 */
export function createStageRenderer(canvas: HTMLCanvasElement): StageRenderer {
  THREE.ColorManagement.enabled = true;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 120);
  camera.position.set(0, 0, 40);
  camera.lookAt(0, 0, 0);

  let viewWidth = 1;
  const viewHeight = VIEW_HEIGHT;

  const stage: StageRenderer = {
    renderer,
    scene,
    camera,
    get viewWidth() {
      return viewWidth;
    },
    viewHeight,
    resize() {
      const width = Math.max(1, canvas.clientWidth || window.innerWidth);
      const height = Math.max(1, canvas.clientHeight || window.innerHeight);
      renderer.setSize(width, height, false);

      const aspect = width / height;
      viewWidth = viewHeight * aspect;
      camera.left = -viewWidth / 2;
      camera.right = viewWidth / 2;
      camera.top = viewHeight / 2;
      camera.bottom = -viewHeight / 2;
      camera.updateProjectionMatrix();
    },
    render() {
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.dispose();
    },
  };

  stage.resize();
  return stage;
}