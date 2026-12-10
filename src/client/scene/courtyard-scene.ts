import * as THREE from "three";

import { OPEN_FRONT_HEX_5_ANGLES } from "../../shared/constants";
import type { AvatarStyle, VisitorSnapshot } from "../../shared/types";
import { createAvatarMesh, disposeAvatar } from "./avatar-mesh";
import { createPlateMaterial } from "./plate-shader";
import { createStageRenderer, VIEW_HEIGHT, type StageRenderer } from "./renderer";
import { createSkyMaterial, type SkyUniforms } from "./sky-shader";

const PLATE_URL = "/plates/station-asym.jpg";
const MAJLIS_CENTER = { x: -3, y: -43 };
const MAJLIS_RADIUS = 10;
const AVATAR_SCALE = 4.2;

interface AvatarEntry {
  group: THREE.Group;
  styleKey: string;
  appearanceKey: string;
}

export interface CourtyardSceneOptions {
  avatarStyle: AvatarStyle;
}

export interface CourtyardScene {
  start(): void;
  stop(): void;
  pulseWarmth(): void;
  setSelfPresence(presenceId: string): void;
  applySnapshot(snapshot: VisitorSnapshot[]): void;
  markConnected(): void;
  dispose(): void;
}

function seatPoint(seatIndex: number): { x: number; y: number } {
  const angle = OPEN_FRONT_HEX_5_ANGLES[seatIndex % OPEN_FRONT_HEX_5_ANGLES.length];
  return {
    x: MAJLIS_CENTER.x + Math.cos(angle) * MAJLIS_RADIUS,
    y: MAJLIS_CENTER.y + Math.sin(angle) * MAJLIS_RADIUS * 0.55,
  };
}

function makeGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255, 224, 168, 0.95)");
  gradient.addColorStop(0.4, "rgba(255, 176, 96, 0.42)");
  gradient.addColorStop(1, "rgba(255, 140, 60, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createCourtyardScene(
  canvas: HTMLCanvasElement,
  options: CourtyardSceneOptions,
): CourtyardScene {
  const stage: StageRenderer = createStageRenderer(canvas);
  const { renderer, scene } = stage;

  const skyMaterial = createSkyMaterial();
  const skyUniforms = skyMaterial.uniforms as unknown as SkyUniforms;
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  scene.add(sky);

  const plateMaterial = createPlateMaterial({ cutY: 0.795, cutFeather: 0.012 });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), plateMaterial);
  plate.scale.set(VIEW_HEIGHT * 0.5625, VIEW_HEIGHT, 1);
  plate.position.set(0, 0, -6);
  plate.renderOrder = -50;
  scene.add(plate);

  const textureLoader = new THREE.TextureLoader();
  textureLoader.load(
    PLATE_URL,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      const aspect = texture.image.width / texture.image.height;
      plate.scale.set(VIEW_HEIGHT * aspect, VIEW_HEIGHT, 1);
      plateMaterial.uniforms.uMap.value = texture;
      plateMaterial.uniforms.uReady.value = 1;
      updatePanelMask();
    },
    undefined,
    () => {
      // The procedural sky stays as a graceful backdrop if the plate is unavailable.
      plateMaterial.uniforms.uReady.value = 0;
    },
  );

  scene.add(new THREE.HemisphereLight(0x9a8fb8, 0x3a241c, 1.15));
  const key = new THREE.DirectionalLight(0xffc08a, 2.4);
  key.position.set(12, 22, 24);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xd99a6a, 0.9);
  rim.position.set(-18, 10, 10);
  scene.add(rim);

  const warmthLight = new THREE.PointLight(0xffb066, 0, 60, 1.6);
  warmthLight.position.set(MAJLIS_CENTER.x, MAJLIS_CENTER.y + 6, 8);
  scene.add(warmthLight);


  const glowTexture = makeGlowTexture();
  const floorGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffbd78,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  floorGlow.scale.set(11, 4.2, 1);
  floorGlow.position.set(MAJLIS_CENTER.x, MAJLIS_CENTER.y + 2.2, 1.2);
  scene.add(floorGlow);

  const warmth = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffc478,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  warmth.scale.set(48, 32, 1);
  warmth.position.set(MAJLIS_CENTER.x, MAJLIS_CENTER.y + 10, 4);
  scene.add(warmth);

  const avatars = new Map<string, AvatarEntry>();
  let selfPresenceId: string | null = null;
  let warmthLevel = 0;
  let animationFrame = 0;
  let running = false;
  let startedAt = 0;

  const buildAvatar = (key: string, style: AvatarStyle, seatIndex: number, isSelf: boolean) => {
    const group = createAvatarMesh(style, isSelf);
    const point = seatPoint(seatIndex);
    group.position.set(point.x, point.y, 2 + seatIndex * 0.01);
    group.scale.setScalar(AVATAR_SCALE);
    group.userData.baseY = point.y;
    group.userData.phase = (seatIndex * 1.7) % (Math.PI * 2);
    scene.add(group);
    avatars.set(key, {
      group,
      styleKey: JSON.stringify(style),
      appearanceKey: `${JSON.stringify(style)}|${seatIndex}|${isSelf}`,
    });
  };

  const removeAvatar = (key: string) => {
    const entry = avatars.get(key);
    if (!entry) return;
    scene.remove(entry.group);
    disposeAvatar(entry.group);
    avatars.delete(key);
  };

  // A provisional local silhouette appears before the socket welcome lands.
  buildAvatar("local-pending", options.avatarStyle, 0, true);

  const applySnapshot = (snapshot: VisitorSnapshot[]) => {
    const local = snapshot.find((visitor) => visitor.presenceId === selfPresenceId);
    const visible = snapshot.filter((visitor) => visitor.majlisIndex === 0);
    const keep = new Set<string>();

    for (const visitor of visible) {
      const isSelf = local ? visitor.presenceId === local.presenceId : visitor.seatIndex === 0;
      const appearanceKey = `${JSON.stringify(visitor.avatarStyle)}|${visitor.seatIndex}|${isSelf}`;
      keep.add(visitor.presenceId);
      const existing = avatars.get(visitor.presenceId);
      if (existing && existing.appearanceKey === appearanceKey) continue;
      removeAvatar(visitor.presenceId);
      buildAvatar(visitor.presenceId, visitor.avatarStyle, visitor.seatIndex, isSelf);
    }

    for (const key of [...avatars.keys()]) {
      if (key === "local-pending" && visible.length > 0) {
        removeAvatar(key);
        continue;
      }
      if (key !== "local-pending" && !keep.has(key)) removeAvatar(key);
    }
  };

  const animate = () => {
    if (!running) return;
    animationFrame = requestAnimationFrame(animate);

    const elapsed = (performance.now() - startedAt) / 1000;
    skyUniforms.uTime.value = elapsed;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    skyUniforms.uResolution.value.set(size.x, size.y);

    for (const entry of avatars.values()) {
      const baseY = Number(entry.group.userData.baseY ?? 0);
      const phase = Number(entry.group.userData.phase ?? 0);
      entry.group.position.y = baseY + Math.sin(elapsed * 0.7 + phase) * 0.12;
    }

    warmthLevel = Math.max(0, warmthLevel - 0.012);
    (warmth.material as THREE.SpriteMaterial).opacity = warmthLevel * 0.72;
    warmthLight.intensity = warmthLevel * 260;

    stage.render();
  };

  const updatePanelMask = () => {
    // The painted panel covers the full width on 9:16 mobile; only wide
    // viewports reveal the dim room to either side of it.
    skyUniforms.uPanelHalf.value =
      plate.scale.x >= stage.viewWidth ? 2 : plate.scale.x / 2 / stage.viewWidth;
  };

  const resize = () => {
    stage.resize();
    updatePanelMask();
  };

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  return {
    start() {
      if (running) return;
      running = true;
      startedAt = performance.now();
      animate();
    },
    stop() {
      running = false;
      cancelAnimationFrame(animationFrame);
    },
    pulseWarmth() {
      warmthLevel = 1;
    },
    setSelfPresence(presenceId) {
      selfPresenceId = presenceId;
    },
    applySnapshot(snapshot) {
      applySnapshot(snapshot);
    },
    markConnected() {
      warmthLevel = Math.max(warmthLevel, 0.35);
    },
    dispose() {
      running = false;
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      for (const key of [...avatars.keys()]) removeAvatar(key);
      glowTexture.dispose();
      plateMaterial.dispose();
      skyMaterial.dispose();
      stage.dispose();
    },
  };
}

// Re-exported for callers that need the camera fit math.
export { VIEW_HEIGHT };