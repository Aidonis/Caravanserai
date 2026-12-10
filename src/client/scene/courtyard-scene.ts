import * as THREE from "three";

import type { ShaderAtmosphereUniforms } from "../../shared/atmosphere";
import { avatarAppearanceKey } from "../../shared/avatar";
import { MAJLIS_CLUSTER_SLOTS, majlisSeatPoint } from "../../shared/courtyard-layout";
import type { AvatarState, AvatarStyle, VisitorSnapshot } from "../../shared/types";
import { AVATAR_NATURAL_HEIGHT, createAvatarMesh, disposeAvatar, setAvatarAtmosphere } from "./avatar-mesh";
import type { DiegeticHitTarget } from "./diegetic-hit";
import { createPlateMaterial } from "./plate-shader";
import { createStageRenderer, VIEW_HEIGHT, type StageRenderer } from "./renderer";
import { createWarmthRipples } from "./ripples";
import { createSkyMaterial, type SkyUniforms } from "./sky-shader";

const PLATE_URL = "/plates/station-asym.jpg";
const FOUNTAIN = { x: 0, y: -16 };
const AVATAR_SCALE = 2.35;

interface AvatarEntry {
  group: THREE.Group;
  appearanceKey: string;
}

interface ClusterGlow {
  sprite: THREE.Sprite;
  clusterIndex: number;
  baseOpacity: number;
  phase: number;
}

export interface CourtyardSceneOptions {
  avatarStyle: AvatarStyle;
  avatarState: AvatarState;
  quietMode: boolean;
  /** Streams the projected foreground self-avatar for diegetic hit-testing. */
  onSelfTarget?(target: DiegeticHitTarget | null): void;
  /** Streams the projected foreground Majlis tea & dates tray. */
  onTeaTrayTarget?(target: DiegeticHitTarget | null): void;
}

export interface CourtyardScene {
  start(): void;
  stop(): void;
  pulseWarmth(): void;
  setSelf(connectionId: string, majlisIndex: number): void;
  applySnapshot(snapshot: VisitorSnapshot[]): void;
  setCaravanActive(active: boolean): void;
  /** Optimistically restyle/restate the local silhouette before the echo arrives. */
  updateSelfAppearance(style: AvatarStyle, avatarState: AvatarState, quietMode: boolean): void;
  getSelfTarget(): DiegeticHitTarget | null;
  getTeaTrayTarget(): DiegeticHitTarget | null;
  markConnected(): void;
  /** Applies the live five-prayer / Hijri lunar atmosphere to sky, plate and 3D light. */
  setAtmosphere(atmosphere: ShaderAtmosphereUniforms): void;
  dispose(): void;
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

/**
 * A translucent woven hexagon with its camera-facing bottom edge left open.
 * The painted plate stays visible underneath while the cluster still reads as
 * a distinct open-front Majlis.
 */
function makeHexClusterMark(radius: number, color: number, hero: boolean): THREE.Group {
  const group = new THREE.Group();

  const fill = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 6),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: hero ? 0.2 : 0.12,
      depthWrite: false,
    }),
  );
  fill.scale.set(1, 0.52, 1);
  fill.position.z = 0.02;
  group.add(fill);

  // Five of the six hexagon edges; the edge nearest the camera is omitted.
  const points: number[] = [];
  const vertices = Array.from({ length: 6 }, (_, index) => {
    const angle = (index * Math.PI) / 3;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * 0.52 };
  });
  for (let index = 0; index < vertices.length; index++) {
    if (index === 4) continue;
    const from = vertices[index];
    const to = vertices[(index + 1) % vertices.length];
    points.push(from.x, from.y, 0.06, to.x, to.y, 0.06);
  }

  const outline = new THREE.BufferGeometry();
  outline.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  group.add(
    new THREE.LineSegments(
      outline,
      new THREE.LineBasicMaterial({
        color: hero ? 0xf5c77e : 0x9c7f8f,
        transparent: true,
        opacity: hero ? 0.55 : 0.3,
        depthWrite: false,
      }),
    ),
  );

  return group;
}

/** A small brass tea tray and dallah at the heart of every Majlis. */
function buildTeaTray(): THREE.Group {
  const group = new THREE.Group();

  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(1.35, 1.28, 0.24, 12),
    new THREE.MeshStandardMaterial({
      color: 0xb98b4f,
      roughness: 0.35,
      metalness: 0.7,
      emissive: 0x3a2410,
      emissiveIntensity: 0.5,
    }),
  );
  top.rotation.x = Math.PI / 2;
  top.scale.set(1, 1, 0.42);
  group.add(top);

  const dallah = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 1.05, 8),
    new THREE.MeshStandardMaterial({
      color: 0xd2a25e,
      roughness: 0.3,
      metalness: 0.72,
      emissive: 0x4a2c12,
      emissiveIntensity: 0.7,
    }),
  );
  dallah.position.set(-0.2, 0.62, 0.5);
  group.add(dallah);

  return group;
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

  const hemisphere = new THREE.HemisphereLight(0x9a8fb8, 0x3a241c, 1.15);
  scene.add(hemisphere);
  const key = new THREE.DirectionalLight(0xffc08a, 2.4);
  key.position.set(12, 22, 24);
  scene.add(key);
  const rimLight = new THREE.DirectionalLight(0xd99a6a, 0.9);
  rimLight.position.set(-18, 10, 10);
  scene.add(rimLight);
  // Restrained Badr fill; its intensity is capped at 40% of the daylight bounce.
  const lunarFill = new THREE.HemisphereLight(0x9fb8ff, 0x141a2e, 0);
  lunarFill.position.set(-14, 24, 12);
  scene.add(lunarFill);

  const warmthLight = new THREE.PointLight(0xffb066, 0, 60, 1.6);
  warmthLight.position.set(FOUNTAIN.x, FOUNTAIN.y + 6, 8);
  scene.add(warmthLight);

  const glowTexture = makeGlowTexture();
  const floorGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffbd78,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  floorGlow.scale.set(34, 14, 1);
  floorGlow.position.set(FOUNTAIN.x, FOUNTAIN.y + 2.2, 1.2);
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
  warmth.position.set(FOUNTAIN.x, FOUNTAIN.y + 10, 4);
  scene.add(warmth);

  // All six open-front hex Majlis clusters are staged from the start; only the
  // silhouettes are populated by presence snapshots.
  const rugColors = [0x6d2f33, 0x2f3d5c, 0x2c5049, 0x6b4529, 0x4c3349, 0x5c3630];
  const clusterGlows: ClusterGlow[] = [];

  for (let slotIndex = 0; slotIndex < MAJLIS_CLUSTER_SLOTS.length; slotIndex++) {
    const slot = MAJLIS_CLUSTER_SLOTS[slotIndex];
    const cluster = new THREE.Group();
    cluster.position.set(slot.x, slot.y, 0.6);
    cluster.add(makeHexClusterMark(slot.radius, rugColors[slotIndex % rugColors.length], slotIndex === 0));

    const tray = buildTeaTray();
    tray.position.set(0, 0.55, 0.7);
    tray.scale.setScalar(slot.scale * 0.92);
    cluster.add(tray);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0xffc478,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    glow.scale.set(slot.radius * 2.1, slot.radius * 1.2, 1);
    glow.position.set(0, 1.4, 1.1);
    cluster.add(glow);
    clusterGlows.push({
      sprite: glow,
      clusterIndex: slotIndex,
      baseOpacity: 0.08,
      phase: slotIndex * 0.9,
    });

    scene.add(cluster);
  }

  let lastAtmosphere: ShaderAtmosphereUniforms | null = null;

  const tintAvatar = (group: THREE.Group): void => {
    if (!lastAtmosphere) return;
    setAvatarAtmosphere(group, {
      rimColor: new THREE.Color().setRGB(
        lastAtmosphere.horizon[0] * 0.72 + lastAtmosphere.light[0] * 0.28,
        lastAtmosphere.horizon[1] * 0.72 + lastAtmosphere.light[1] * 0.28,
        lastAtmosphere.horizon[2] * 0.72 + lastAtmosphere.light[2] * 0.28,
      ),
      rimIntensity:
        0.18 +
        lastAtmosphere.nightFactor * 0.12 +
        Math.max(lastAtmosphere.suhoorGlow, lastAtmosphere.iftarGlow) * 0.55,
      ambientColor: new THREE.Color().setRGB(
        lastAtmosphere.ambientColor[0] * 0.7 + 0.15,
        lastAtmosphere.ambientColor[1] * 0.7 + 0.17,
        lastAtmosphere.ambientColor[2] * 0.7 + 0.24,
      ),
      ambientIntensity: lastAtmosphere.lunarFill,
    });
  };

  const applyAtmosphere = (atmosphere: ShaderAtmosphereUniforms): void => {
    lastAtmosphere = atmosphere;

    skyUniforms.uZenithColor.value.setRGB(atmosphere.zenith[0], atmosphere.zenith[1], atmosphere.zenith[2]);
    skyUniforms.uHorizonColor.value.setRGB(atmosphere.horizon[0], atmosphere.horizon[1], atmosphere.horizon[2]);
    skyUniforms.uSunPos.value.set(atmosphere.sunPos.x, atmosphere.sunPos.y);
    skyUniforms.uMoonPos.value.set(atmosphere.moonPos.x, atmosphere.moonPos.y);
    skyUniforms.uMoonVisible.value = atmosphere.moonVisible;
    skyUniforms.uMoonPhaseDir.value.set(
      atmosphere.moonPhaseDir[0],
      atmosphere.moonPhaseDir[1],
      atmosphere.moonPhaseDir[2],
    );
    skyUniforms.uMoonIllum.value = atmosphere.moonIllum;
    skyUniforms.uNightFactor.value = atmosphere.nightFactor;
    skyUniforms.uSuhoorGlow.value = atmosphere.suhoorGlow;
    skyUniforms.uIftarGlow.value = atmosphere.iftarGlow;

    const plateUniforms = plateMaterial.uniforms;
    plateUniforms.uShadowTint.value.setRGB(
      0.012 + atmosphere.gradeColor[0] * 0.026,
      0.011 + atmosphere.gradeColor[1] * 0.026,
      0.024 + atmosphere.gradeColor[2] * 0.03,
    );
    plateUniforms.uWarmTint.value.setRGB(
      atmosphere.horizon[0] * 0.8 + atmosphere.light[0] * 0.2,
      atmosphere.horizon[1] * 0.8 + atmosphere.light[1] * 0.2,
      atmosphere.horizon[2] * 0.8 + atmosphere.light[2] * 0.2,
    );
    plateUniforms.uGradeLuma.value = atmosphere.brightness;
    plateUniforms.uGlowStrength.value = Math.max(atmosphere.suhoorGlow, atmosphere.iftarGlow);

    hemisphere.color.setRGB(atmosphere.ambientColor[0], atmosphere.ambientColor[1], atmosphere.ambientColor[2]);
    hemisphere.intensity = atmosphere.ambientIntensity * 1.15;
    key.color.setRGB(atmosphere.light[0], atmosphere.light[1], atmosphere.light[2]);
    key.intensity = atmosphere.lightIntensity * 0.92;
    rimLight.color.setRGB(atmosphere.horizon[0], atmosphere.horizon[1], atmosphere.horizon[2]);
    rimLight.intensity = 0.55 + atmosphere.nightFactor * 0.35 + Math.max(atmosphere.suhoorGlow, atmosphere.iftarGlow) * 0.7;
    lunarFill.intensity = atmosphere.lunarFill * 2.4;

    (floorGlow.material as THREE.SpriteMaterial).opacity =
      0.12 + atmosphere.nightFactor * 0.08 + atmosphere.lanternBoost * 0.045;

    for (const entry of avatars.values()) tintAvatar(entry.group);
  };

  const ripples = createWarmthRipples(
    scene,
    MAJLIS_CLUSTER_SLOTS.map((slot) => ({
      x: slot.x,
      y: slot.y,
      z: 0.6,
      radius: slot.radius,
    })),
  );

  // The local hero Majlis tray is the diegetic Pass Tea & Dates fixture.
  const heroSlot = MAJLIS_CLUSTER_SLOTS[0];
  const teaTrayPoint = new THREE.Vector3(heroSlot.x, heroSlot.y + 0.55, 1.3);
  const teaTrayScreenPoint = new THREE.Vector3();

  const avatars = new Map<string, AvatarEntry>();
  let selfConnectionId: string | null = null;
  let localMajlisIndex = 0;
  let selfSeatIndex = 0;
  let warmthLevel = 0;
  let animationFrame = 0;
  let running = false;
  let startedAt = 0;
  let viewportWidth = 1;
  let viewportHeight = 1;
  const selfTargetPoint = new THREE.Vector3();
  const viewportSpan = () => Math.min(viewportWidth, viewportHeight);

  const buildAvatar = (
    key: string,
    style: AvatarStyle,
    avatarState: AvatarState,
    quietMode: boolean,
    majlisIndex: number,
    seatIndex: number,
    isSelf: boolean,
  ) => {
    const point = majlisSeatPoint(majlisIndex, seatIndex, localMajlisIndex);
    const group = createAvatarMesh(style, isSelf, { avatarState, quietMode });
    group.position.set(point.x, point.y, point.z);
    group.scale.setScalar(AVATAR_SCALE * point.scale);
    group.userData.baseY = point.y;
    group.userData.phase = ((majlisIndex * 5 + seatIndex) * 1.7) % (Math.PI * 2);
    scene.add(group);
    tintAvatar(group);
    avatars.set(key, {
      group,
      appearanceKey: `${avatarAppearanceKey(style, avatarState, quietMode)}|${majlisIndex}|${seatIndex}|${localMajlisIndex}|${isSelf}`,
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
  buildAvatar(
    "local-pending",
    options.avatarStyle,
    options.avatarState,
    options.quietMode,
    0,
    0,
    true,
  );

  const applySnapshot = (snapshot: VisitorSnapshot[]) => {
    const self = snapshot.find((visitor) => visitor.connectionId === selfConnectionId);
    if (self) {
      localMajlisIndex = self.majlisIndex;
      selfSeatIndex = self.seatIndex;
    }

    const keep = new Set<string>();
    for (const visitor of snapshot) {
      const isSelf = visitor.connectionId === selfConnectionId;
      const appearanceKey = `${avatarAppearanceKey(visitor.avatarStyle, visitor.avatarState, visitor.quietMode)}|${visitor.majlisIndex}|${visitor.seatIndex}|${localMajlisIndex}|${isSelf}`;
      keep.add(visitor.connectionId);
      const existing = avatars.get(visitor.connectionId);
      if (existing && existing.appearanceKey === appearanceKey) continue;
      removeAvatar(visitor.connectionId);
      buildAvatar(
        visitor.connectionId,
        visitor.avatarStyle,
        visitor.avatarState,
        visitor.quietMode,
        visitor.majlisIndex,
        visitor.seatIndex,
        isSelf,
      );
    }

    for (const key of [...avatars.keys()]) {
      if (key === "local-pending") {
        if (snapshot.length > 0) removeAvatar(key);
        continue;
      }
      if (!keep.has(key)) removeAvatar(key);
    }

    // Populated clusters gain a passive, wordless warmth glow.
    const counts = new Array<number>(MAJLIS_CLUSTER_SLOTS.length).fill(0);
    for (const visitor of snapshot) {
      if (visitor.majlisIndex >= 0 && visitor.majlisIndex < counts.length) {
        counts[visitor.majlisIndex] += 1;
      }
    }
    for (const glow of clusterGlows) {
      // slotIndex 0 is the local cluster; rotate counts the same way as seats.
      const clusterIndex = (localMajlisIndex + glow.clusterIndex) % MAJLIS_CLUSTER_SLOTS.length;
      const populated = counts[clusterIndex] ?? 0;
      glow.baseOpacity = populated > 0 ? 0.24 + Math.min(populated, 5) * 0.07 : 0.08;
      (glow.sprite.material as THREE.SpriteMaterial).opacity = glow.baseOpacity;
    }
  };

  const getSelfTarget = (): DiegeticHitTarget | null => {
    const entry = selfConnectionId ? avatars.get(selfConnectionId) : avatars.get("local-pending");
    if (!entry) return null;

    // The canvas is a fixed full-viewport stage, so cached dimensions plus the
    // known silhouette height avoid per-frame layout reads and Box3 allocations.
    selfTargetPoint.set(
      entry.group.position.x,
      entry.group.position.y + (AVATAR_NATURAL_HEIGHT * entry.group.scale.y) / 2,
      entry.group.position.z,
    );
    selfTargetPoint.project(stage.camera);

    const x = (selfTargetPoint.x * 0.5 + 0.5) * viewportWidth;
    const y = (-selfTargetPoint.y * 0.5 + 0.5) * viewportHeight;
    const radius = Math.max(30, viewportSpan() * 0.12);
    return { x, y, radius };
  };

  const getTeaTrayTarget = (): DiegeticHitTarget | null => {
    teaTrayScreenPoint.copy(teaTrayPoint).project(stage.camera);
    const x = (teaTrayScreenPoint.x * 0.5 + 0.5) * viewportWidth;
    const y = (-teaTrayScreenPoint.y * 0.5 + 0.5) * viewportHeight;
    const radius = Math.max(28, viewportSpan() * 0.075);
    return { x, y, radius };
  };

  const updateSelfAppearance = (
    style: AvatarStyle,
    avatarState: AvatarState,
    quietMode: boolean,
  ) => {
    const key = selfConnectionId ?? "local-pending";
    const existing = avatars.get(key);
    if (!existing) return;
    const pending = key === "local-pending";
    removeAvatar(key);
    buildAvatar(
      key,
      style,
      avatarState,
      quietMode,
      pending ? 0 : localMajlisIndex,
      pending ? 0 : selfSeatIndex,
      true,
    );
  };

  let lastRenderAt = Number.NEGATIVE_INFINITY;

  const animate = () => {
    if (!running) return;
    animationFrame = requestAnimationFrame(animate);

    // Present at ~30 fps: the scene breathes slowly and mobile TBDR GPUs (and
    // software WebGL test runners) keep their fill-rate budget for the plate.
    const frameNow = performance.now();
    if (frameNow - lastRenderAt < 32) return;
    lastRenderAt = frameNow;

    const elapsed = (frameNow - startedAt) / 1000;
    skyUniforms.uTime.value = elapsed;
    skyUniforms.uFrame.value = Math.floor(elapsed * 60) % 1024;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    skyUniforms.uResolution.value.set(size.x, size.y);

    for (const entry of avatars.values()) {
      const baseY = Number(entry.group.userData.baseY ?? 0);
      const phase = Number(entry.group.userData.phase ?? 0);
      entry.group.position.y = baseY + Math.sin(elapsed * 0.7 + phase) * 0.16;
    }

    warmthLevel = Math.max(0, warmthLevel - 0.012);
    (warmth.material as THREE.SpriteMaterial).opacity = warmthLevel * 0.72;
    warmthLight.intensity = warmthLevel * 260;

    ripples.update(elapsed);

    // Passive co-presence glow breathes very slowly over populated Majlis.
    for (const glow of clusterGlows) {
      const breath = 0.92 + 0.08 * Math.sin(elapsed * 0.9 + glow.phase);
      (glow.sprite.material as THREE.SpriteMaterial).opacity = glow.baseOpacity * breath;
    }

    options.onSelfTarget?.(getSelfTarget());
    options.onTeaTrayTarget?.(getTeaTrayTarget());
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
    viewportWidth = Math.max(1, canvas.clientWidth || window.innerWidth);
    viewportHeight = Math.max(1, canvas.clientHeight || window.innerHeight);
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
      ripples.trigger((performance.now() - startedAt) / 1000);
    },
    setSelf(connectionId, majlisIndex) {
      selfConnectionId = connectionId;
      localMajlisIndex = majlisIndex;
    },
    applySnapshot(snapshot) {
      applySnapshot(snapshot);
    },
    setCaravanActive(active) {
      plateMaterial.uniforms.uOpacity.value = active ? 0.16 : 1;
    },
    updateSelfAppearance(style, avatarState, quietMode) {
      updateSelfAppearance(style, avatarState, quietMode);
    },
    getSelfTarget,
    getTeaTrayTarget,
    markConnected() {
      warmthLevel = Math.max(warmthLevel, 0.35);
    },
    setAtmosphere(atmosphere) {
      applyAtmosphere(atmosphere);
    },
    dispose() {
      running = false;
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      for (const key of [...avatars.keys()]) removeAvatar(key);
      ripples.dispose();
      glowTexture.dispose();
      plateMaterial.dispose();
      skyMaterial.dispose();
      stage.dispose();
    },
  };
}

// Re-exported for callers that need the camera fit math.
export { VIEW_HEIGHT };
