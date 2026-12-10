import * as THREE from "three";

import type { ShaderAtmosphereUniforms } from "../../shared/atmosphere";
import { avatarAppearanceKey } from "../../shared/avatar";
import { LANTERN_EMBER_FADE_MS, LANTERN_PENDULUM_GENTLE } from "../../shared/constants";
import { MAJLIS_CLUSTER_SLOTS, majlisSeatPoint } from "../../shared/courtyard-layout";
import { intentionById } from "../../shared/intentions";
import {
  LANTERN_HOOK_LAYOUT,
  createLanternPendulum,
  lanternHookWorldPoint,
  lanternWarmth,
  nudgeLanternPendulum,
  stepLanternPendulum,
  type LanternHookKind,
  type LanternHookLayout,
  type LanternOnWall,
  type LanternPendulumState,
} from "../../shared/lanterns";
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
const PLATE_ASPECT = 9 / 16;
const CAGE_HEIGHT = 3.05;
const CAGE_RADIUS = 1.55;
const GLASS_OFFSET = 1.7;

/**
 * A collective Say Ameen resonance blooms the Courtyard rim and every avatar
 * rim, then decays smoothly back to the active atmosphere baseline.
 */
const RIM_BLOOM_COLOR = new THREE.Color(0xffc478);
const RIM_BLOOM_LIGHT_GAIN = 1.15;
const RIM_BLOOM_AVATAR_GAIN = 0.42;
const RIM_BLOOM_DECAY_PER_SECOND = 2.1;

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

interface LanternNode {
  hook: LanternHookLayout;
  pivot: THREE.Group;
  glassMaterial: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
  glowMaterial: THREE.SpriteMaterial;
  pendulum: LanternPendulumState;
  chainLength: number;
  lit: LanternOnWall | null;
  tint: THREE.Color;
}

interface EmberArc {
  sprite: THREE.Sprite;
  from: THREE.Vector3;
  control: THREE.Vector3;
  to: THREE.Vector3;
  startedAt: number;
  duration: number;
}

export interface LanternTarget {
  hookIndex: number;
  x: number;
  y: number;
  radius: number;
  lit: boolean;
  kind: LanternHookKind;
}

export interface CourtyardSceneOptions {
  avatarStyle: AvatarStyle;
  avatarState: AvatarState;
  quietMode: boolean;
  /** Streams the projected foreground self-avatar for diegetic hit-testing. */
  onSelfTarget?(target: DiegeticHitTarget | null): void;
  /** Streams the sixteen projected hanging cages for hit-testing and glints. */
  onLanternTargets?(targets: LanternTarget[]): void;
  /** Streams the projected foreground Majlis tea & dates tray. */
  onTeaTrayTarget?(target: DiegeticHitTarget | null): void;
  /** Streams the projected diegetic Lantern Stand that opens the Board. */
  onLanternStandTarget?(target: DiegeticHitTarget | null): void;
}

export interface CourtyardScene {
  start(): void;
  stop(): void;
  pulseWarmth(): void;
  /** A shared Say Ameen resonance swells Courtyard warmth by collective tier. */
  pulseAmeen(resonanceTier: number): void;
  setSelf(connectionId: string, majlisIndex: number): void;
  applySnapshot(snapshot: VisitorSnapshot[]): void;
  setCaravanActive(active: boolean): void;
  /** Optimistically restyle/restate the local silhouette before the echo arrives. */
  updateSelfAppearance(style: AvatarStyle, avatarState: AvatarState, quietMode: boolean): void;
  getSelfTarget(): DiegeticHitTarget | null;
  /** Sync the sixteen wall hooks and animate a newly lit hook's ember arc. */
  applyLanterns(
    hooks: (LanternOnWall | null)[],
    litHookIndex?: number | null,
    sourcePoint?: { x: number; y: number } | null,
  ): void;
  nudgeLantern(hookIndex: number): void;
  /** A gentle re-kindling shimmer on one wall lantern, or a soft room bloom. */
  rekindleLantern(hookIndex: number | null): void;
  /** The nearest hanging cage under a screen point, or null. */
  lanternTargetAt(clientX: number, clientY: number): number | null;
  getTeaTrayTarget(): DiegeticHitTarget | null;
  /** The diegetic Lantern Stand (also reachable as Board in the dock). */
  getLanternStandTarget(): DiegeticHitTarget | null;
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
 * A single combined line geometry for the wrought-iron cage: six upright bars,
 * a top and bottom hexagonal ring, and soft diagonal braces. One draw call.
 */
function makeCageGeometry(): THREE.BufferGeometry {
  const points: number[] = [];
  const ring = (y: number): void => {
    for (let index = 0; index < 6; index++) {
      const a0 = (index * Math.PI) / 3;
      const a1 = ((index + 1) * Math.PI) / 3;
      points.push(
        Math.cos(a0) * CAGE_RADIUS,
        y,
        Math.sin(a0) * CAGE_RADIUS,
        Math.cos(a1) * CAGE_RADIUS,
        y,
        Math.sin(a1) * CAGE_RADIUS,
      );
    }
  };
  ring(CAGE_HEIGHT / 2);
  ring(-CAGE_HEIGHT / 2);
  for (let index = 0; index < 6; index++) {
    const angle = (index * Math.PI) / 3;
    const x = Math.cos(angle) * CAGE_RADIUS;
    const z = Math.sin(angle) * CAGE_RADIUS;
    points.push(x, -CAGE_HEIGHT / 2, z, x, CAGE_HEIGHT / 2, z);
    // A subtle inward brace makes the silhouette read as a real cage.
    const braceAngle = ((index + 0.5) * Math.PI) / 3;
    points.push(
      x,
      CAGE_HEIGHT / 2,
      z,
      Math.cos(braceAngle) * CAGE_RADIUS * 0.72,
      CAGE_HEIGHT * 0.1,
      Math.sin(braceAngle) * CAGE_RADIUS * 0.72,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return geometry;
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
  plate.scale.set(VIEW_HEIGHT * PLATE_ASPECT, VIEW_HEIGHT, 1);
  plate.position.set(0, 0, -6);
  plate.renderOrder = -50;
  scene.add(plate);

  // The procedural sky shades the colonnade columns only outside the painted
  // plate. Recompute that half-panel whenever the plate's true aspect or the
  // viewport width changes.
  const updatePanelMask = (): void => {
    skyUniforms.uPanelHalf.value =
      plate.scale.x >= stage.viewWidth ? 2 : plate.scale.x / 2 / stage.viewWidth;
  };

  const textureLoader = new THREE.TextureLoader();
  textureLoader.load(
    PLATE_URL,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      plateMaterial.uniforms.uMap.value = texture;
      plateMaterial.uniforms.uReady.value = 1;
      const aspect = texture.image.width / texture.image.height;
      plate.scale.set(VIEW_HEIGHT * aspect, VIEW_HEIGHT, 1);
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

  // The active atmosphere owns the rim baseline; Say Ameen adds a temporary
  // bloom on top that decays back to it every frame.
  let baselineRimIntensity = rimLight.intensity;
  let rimBloomLevel = 0;
  let lastAvatarBloom = -1;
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

  // ---------- The sixteen physical hanging Dua Lanterns ----------
  const ironMaterial = new THREE.MeshStandardMaterial({
    color: 0x1b1613,
    roughness: 0.74,
    metalness: 0.58,
  });
  const cageMaterial = new THREE.LineBasicMaterial({
    // A faint warm iron sheen keeps all sixteen dark cages legible against the
    // deep colonnade shadows without ever reading as lit.
    color: 0x4a382a,
    transparent: true,
    opacity: 0.96,
  });
  const cageGeometry = makeCageGeometry();
  const lanternNodes: LanternNode[] = [];

  for (const hook of LANTERN_HOOK_LAYOUT) {
    const anchor = lanternHookWorldPoint(hook, VIEW_HEIGHT, PLATE_ASPECT);
    const pivot = new THREE.Group();
    pivot.position.set(anchor.x, anchor.y, anchor.z);
    pivot.scale.setScalar(hook.scale);

    const chainLength = hook.chain * VIEW_HEIGHT;
    const chain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, chainLength, 5),
      ironMaterial,
    );
    chain.position.y = -chainLength / 2;
    pivot.add(chain);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.12, 0.92, 6), ironMaterial);
    cap.position.y = -chainLength - 0.35;
    pivot.add(cap);

    const cage = new THREE.LineSegments(cageGeometry, cageMaterial);
    cage.position.y = -chainLength - 0.35 - CAGE_HEIGHT / 2;
    pivot.add(cage);

    const glassMaterial = new THREE.MeshStandardMaterial({
      color: 0x1c1713,
      emissive: 0x24170e,
      emissiveIntensity: 0.18,
      roughness: 0.42,
      metalness: 0.15,
      transparent: true,
      opacity: 0.92,
    });
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(CAGE_RADIUS * 0.78, CAGE_RADIUS * 0.68, CAGE_HEIGHT * 0.88, 6),
      glassMaterial,
    );
    glass.position.y = -chainLength - 0.35 - CAGE_HEIGHT / 2;
    pivot.add(glass);

    const base = new THREE.Mesh(new THREE.ConeGeometry(0.96, 0.7, 6), ironMaterial);
    base.position.y = -chainLength - 0.35 - CAGE_HEIGHT - 0.15;
    pivot.add(base);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.17, 6, 5), ironMaterial);
    finial.position.y = -chainLength;
    pivot.add(finial);

    const glowMaterial = new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffc478,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glow = new THREE.Sprite(glowMaterial);
    glow.position.y = -chainLength - 0.35 - CAGE_HEIGHT / 2;
    glow.scale.set(9, 9, 1);
    pivot.add(glow);

    scene.add(pivot);
    lanternNodes.push({
      hook,
      pivot,
      glassMaterial,
      glow,
      glowMaterial,
      pendulum: createLanternPendulum({ angle: 0, angVel: 0 }),
      chainLength,
      lit: null,
      tint: new THREE.Color(0xffc478),
    });
  }

  // A catenary cord through the six garland anchors, so they read as garlands.
  const garlandPoints = LANTERN_HOOK_LAYOUT.filter((hook) => hook.kind === "garland").map((hook) => {
    const anchor = lanternHookWorldPoint(hook, VIEW_HEIGHT, PLATE_ASPECT);
    return new THREE.Vector3(anchor.x, anchor.y + 0.4, anchor.z - 0.05);
  });
  if (garlandPoints.length >= 2) {
    const cordGeometry = new THREE.BufferGeometry().setFromPoints(garlandPoints);
    scene.add(
      new THREE.Line(
        cordGeometry,
        new THREE.LineBasicMaterial({ color: 0x2a201a, transparent: true, opacity: 0.8 }),
      ),
    );
  }

  // ---------- The diegetic Lantern Stand (Board fixture) ----------
  // A small roadside stand at the right foreground: a wooden post, an arched
  // top and a hanging board of tiny warm lantern glyphs. Tapping it (or its
  // Hide UI glint) opens the compact Station Lantern Board, so the fourth dock
  // action always has a 1:1 in-world fixture.
  const standWood = new THREE.MeshStandardMaterial({
    color: 0x3b2a1c,
    roughness: 0.84,
    metalness: 0.12,
  });
  const standBoardMaterial = new THREE.MeshStandardMaterial({
    color: 0x241a12,
    roughness: 0.6,
    metalness: 0.18,
    emissive: 0x2a1a0c,
    emissiveIntensity: 0.6,
  });
  const lanternStand = new THREE.Group();
  lanternStand.position.set(19.4, -31.2, 2.4);

  const standBase = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.0, 0.8, 8), standWood);
  standBase.position.y = -6.2;
  lanternStand.add(standBase);

  const standPost = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 12.4, 6), standWood);
  standPost.position.y = 0.1;
  lanternStand.add(standPost);

  const standArch = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.22, 5, 10, Math.PI), standWood);
  standArch.position.y = 6.3;
  lanternStand.add(standArch);

  const standPanel = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.4, 0.32), standBoardMaterial);
  standPanel.position.y = 3.4;
  lanternStand.add(standPanel);

  for (let index = -1; index <= 1; index++) {
    const glyph = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 6, 5),
      new THREE.MeshStandardMaterial({
        color: 0xffc478,
        emissive: 0xffb066,
        emissiveIntensity: 1.6,
        roughness: 0.4,
      }),
    );
    glyph.position.set(index * 1.6, 3.5, 0.24);
    lanternStand.add(glyph);
  }

  const standGlowMaterial = new THREE.SpriteMaterial({
    map: glowTexture,
    color: 0xffc478,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const standGlow = new THREE.Sprite(standGlowMaterial);
  standGlow.scale.set(14, 14, 1);
  standGlow.position.set(0, 3.4, 0.6);
  lanternStand.add(standGlow);
  scene.add(lanternStand);

  const lanternStandPoint = new THREE.Vector3(19.4, -28.2, 3.1);
  const lanternStandScreenPoint = new THREE.Vector3();

  const emberArcs: EmberArc[] = [];
  const lanternWorldPoint = new THREE.Vector3();
  const lanternScreenPoint = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  let cachedLanternTargets: LanternTarget[] = [];

  const screenToWorld = (x: number, y: number): THREE.Vector3 => {
    const ndcX = (x / Math.max(1, viewportWidth)) * 2 - 1;
    const ndcY = -(y / Math.max(1, viewportHeight)) * 2 + 1;
    return new THREE.Vector3((ndcX * stage.viewWidth) / 2, (ndcY * stage.viewHeight) / 2, 4);
  };

  const spawnEmberArc = (
    hookIndex: number,
    source: { x: number; y: number } | null | undefined,
  ): void => {
    const node = lanternNodes[hookIndex];
    if (!node) return;

    lanternWorldPoint.set(0, -(node.chainLength + 0.35 + GLASS_OFFSET), 0);
    lanternWorldPoint.applyAxisAngle(zAxis, node.pendulum.angle);
    lanternWorldPoint.add(node.pivot.position);

    const from = source ? screenToWorld(source.x, source.y) : new THREE.Vector3(0, -30, 4);
    const control = from.clone().lerp(lanternWorldPoint, 0.5);
    control.y += 14;

    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: node.tint,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    sprite.scale.set(3.4, 3.4, 1);
    sprite.position.copy(from);
    scene.add(sprite);
    emberArcs.push({
      sprite,
      from,
      control,
      to: lanternWorldPoint.clone(),
      startedAt: performance.now(),
      duration: 520,
    });
  };

  const updateEmberArcs = (now: number): void => {
    for (let index = emberArcs.length - 1; index >= 0; index--) {
      const arc = emberArcs[index];
      const t = Math.min(1, Math.max(0, (now - arc.startedAt) / arc.duration));
      const inverse = 1 - t;
      arc.sprite.position
        .copy(arc.from)
        .multiplyScalar(inverse * inverse)
        .addScaledVector(arc.control, 2 * inverse * t)
        .addScaledVector(arc.to, t * t);
      (arc.sprite.material as THREE.SpriteMaterial).opacity = 0.95 * (1 - t * t);
      arc.sprite.scale.setScalar(3.4 - t * 1.6);
      if (t >= 1) {
        scene.remove(arc.sprite);
        (arc.sprite.material as THREE.SpriteMaterial).dispose();
        emberArcs.splice(index, 1);
      }
    }
  };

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
    const bloom = rimBloomLevel;
    setAvatarAtmosphere(group, {
      rimColor: new THREE.Color()
        .setRGB(
          lastAtmosphere.horizon[0] * 0.72 + lastAtmosphere.light[0] * 0.28,
          lastAtmosphere.horizon[1] * 0.72 + lastAtmosphere.light[1] * 0.28,
          lastAtmosphere.horizon[2] * 0.72 + lastAtmosphere.light[2] * 0.28,
        )
        .lerp(RIM_BLOOM_COLOR, bloom * 0.5),
      rimIntensity:
        0.18 +
        lastAtmosphere.nightFactor * 0.12 +
        Math.max(lastAtmosphere.suhoorGlow, lastAtmosphere.iftarGlow) * 0.55 +
        bloom * RIM_BLOOM_AVATAR_GAIN,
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
    baselineRimIntensity =
      0.55 + atmosphere.nightFactor * 0.35 + Math.max(atmosphere.suhoorGlow, atmosphere.iftarGlow) * 0.7;
    rimLight.intensity = baselineRimIntensity + rimBloomLevel * RIM_BLOOM_LIGHT_GAIN;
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
  let lastFrameAt = 0;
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

  const getLanternStandTarget = (): DiegeticHitTarget | null => {
    lanternStandScreenPoint.copy(lanternStandPoint).project(stage.camera);
    const x = (lanternStandScreenPoint.x * 0.5 + 0.5) * viewportWidth;
    const y = (-lanternStandScreenPoint.y * 0.5 + 0.5) * viewportHeight;
    const radius = Math.max(32, viewportSpan() * 0.085);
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

  /** Reset one cage to the dark wrought-iron look of an unlit hook. */
  const settleLanternUnlit = (node: LanternNode): void => {
    node.tint.setHex(0xffc478);
    node.glassMaterial.color.setHex(0x1c1713);
    node.glassMaterial.emissive.setHex(0x24170e);
    node.glassMaterial.emissiveIntensity = 0.18;
    node.glowMaterial.color.setHex(0xffc478);
    node.glowMaterial.opacity = 0;
  };

  const applyLanterns = (
    hooks: (LanternOnWall | null)[],
    litHookIndex: number | null = null,
    sourcePoint: { x: number; y: number } | null = null,
  ): void => {
    for (let index = 0; index < lanternNodes.length; index++) {
      const node = lanternNodes[index];
      const next = (hooks[index] as LanternOnWall | null | undefined) ?? null;
      const changed = node.lit?.id !== next?.id;
      node.lit = next;

      if (next) {
        const meta = intentionById(next.intentionId);
        node.tint.set(meta.tint);
        node.glassMaterial.color.set(meta.tint);
        node.glassMaterial.emissive.set(meta.tint);
        node.glowMaterial.color.set(meta.tint);
        if (changed && litHookIndex === index) {
          node.pendulum.angle = 0.04;
          node.pendulum.angVel = LANTERN_PENDULUM_GENTLE.hangImpulse;
          spawnEmberArc(index, sourcePoint);
        }
      } else {
        settleLanternUnlit(node);
      }
    }
  };

  const nudgeLantern = (hookIndex: number): void => {
    const node = lanternNodes[hookIndex];
    if (!node || !node.lit) return;
    const direction = node.pendulum.angle >= 0 ? -1 : 1;
    nudgeLanternPendulum(node.pendulum, direction as 1 | -1);
  };

  /**
   * A quiet Say Ameen on an older lantern: the ember climbs to that hook again
   * and the chain sways once. Lanterns already off the wall simply warm the
   * room rim a touch. Either way, no new Ameen Window opens.
   */
  const rekindleLantern = (hookIndex: number | null): void => {
    if (hookIndex !== null) {
      const node = lanternNodes[hookIndex];
      if (node) {
        const direction = node.pendulum.angle >= 0 ? -1 : 1;
        nudgeLanternPendulum(node.pendulum, direction as 1 | -1);
        spawnEmberArc(hookIndex, null);
      }
    }
    warmthLevel = Math.max(warmthLevel, 0.22);
    rimBloomLevel = Math.min(1, Math.max(rimBloomLevel, 0.2));
    applyRimBloom();
  };

  const lanternTargetAt = (clientX: number, clientY: number): number | null => {
    let bestIndex: number | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const target of cachedLanternTargets) {
      const distance = Math.hypot(clientX - target.x, clientY - target.y);
      if (distance <= target.radius && distance < bestDistance) {
        bestDistance = distance;
        bestIndex = target.hookIndex;
      }
    }
    return bestIndex;
  };

  const updateLanternTargets = (): void => {
    const radius = Math.max(20, Math.min(viewportWidth, viewportHeight) * 0.042);
    let changed = cachedLanternTargets.length !== lanternNodes.length;

    const nextTargets = lanternNodes.map((node) => {
      lanternWorldPoint.set(0, -(node.chainLength + 0.35 + GLASS_OFFSET), 0);
      lanternWorldPoint.applyAxisAngle(zAxis, node.pendulum.angle);
      lanternWorldPoint.add(node.pivot.position);
      lanternScreenPoint.copy(lanternWorldPoint).project(stage.camera);
      return {
        hookIndex: node.hook.hookIndex,
        x: (lanternScreenPoint.x * 0.5 + 0.5) * viewportWidth,
        y: (-lanternScreenPoint.y * 0.5 + 0.5) * viewportHeight,
        radius,
        lit: node.lit !== null,
        kind: node.hook.kind,
      } satisfies LanternTarget;
    });

    if (!changed) {
      for (let index = 0; index < nextTargets.length; index++) {
        const previous = cachedLanternTargets[index];
        const next = nextTargets[index];
        if (
          Math.abs(previous.x - next.x) > 0.5 ||
          Math.abs(previous.y - next.y) > 0.5 ||
          previous.lit !== next.lit
        ) {
          changed = true;
          break;
        }
      }
    }

    if (changed) {
      cachedLanternTargets = nextTargets;
      options.onLanternTargets?.(nextTargets);
    }
  };

  /**
   * Swell the Courtyard rim and every silhouette's fresnel rim from the active
   * atmosphere baseline. Avatar tints refresh only on a coarse quantization, so
   * a decaying bloom never allocates a color per avatar per frame.
   */
  const applyRimBloom = (): void => {
    rimLight.intensity = baselineRimIntensity + rimBloomLevel * RIM_BLOOM_LIGHT_GAIN;
    if (rimBloomLevel > 0 && Math.abs(rimBloomLevel - lastAvatarBloom) < 0.04) return;
    lastAvatarBloom = rimBloomLevel;
    for (const entry of avatars.values()) tintAvatar(entry.group);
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
    // Chain physics steps on real elapsed time, so the present-rate gate never
    // slows the pendulums down.
    const dt = Math.min(0.06, Math.max(0, (frameNow - lastFrameAt) / 1000));
    lastFrameAt = frameNow;
    skyUniforms.uTime.value = elapsed;
    skyUniforms.uFrame.value = Math.floor(elapsed * 60) % 1024;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    skyUniforms.uResolution.value.set(size.x, size.y);

    for (const entry of avatars.values()) {
      const baseY = Number(entry.group.userData.baseY ?? 0);
      const phase = Number(entry.group.userData.phase ?? 0);
      entry.group.position.y = baseY + Math.sin(elapsed * 0.7 + phase) * 0.16;
    }

    const wallNow = Date.now();
    for (const node of lanternNodes) {
      stepLanternPendulum(node.pendulum, dt, elapsed);
      node.pivot.rotation.z = node.pendulum.angle;

      // A lantern's three-hour wall life ends quietly: the hook clears, the
      // cage returns to dark wrought iron and updateLanternTargets() reports
      // it unlit for taps and glints without waiting for a server sync.
      if (node.lit && wallNow - node.lit.litAt >= LANTERN_EMBER_FADE_MS) {
        node.lit = null;
        settleLanternUnlit(node);
      }

      const warmth = node.lit
        ? lanternWarmth(node.lit.litAt, wallNow, LANTERN_EMBER_FADE_MS)
        : 0;
      if (node.lit) {
        node.glassMaterial.emissiveIntensity = 0.65 + 2.55 * warmth;
        node.glowMaterial.opacity = 0.16 + 0.5 * warmth;
        const glowScale = 8.5 + 4 * warmth;
        node.glow.scale.set(glowScale, glowScale, 1);
      } else {
        node.glassMaterial.emissiveIntensity = 0.18;
        node.glowMaterial.opacity = 0;
      }
    }

    updateEmberArcs(frameNow);

    warmthLevel = Math.max(0, warmthLevel - 0.012);
    (warmth.material as THREE.SpriteMaterial).opacity = warmthLevel * 0.72;
    warmthLight.intensity = warmthLevel * 260;

    if (rimBloomLevel > 0) {
      rimBloomLevel *= Math.exp(-dt * RIM_BLOOM_DECAY_PER_SECOND);
      if (rimBloomLevel < 0.01) rimBloomLevel = 0;
      applyRimBloom();
    }

    updateLanternTargets();
    ripples.update(elapsed);

    // Passive co-presence glow breathes very slowly over populated Majlis.
    for (const glow of clusterGlows) {
      const breath = 0.92 + 0.08 * Math.sin(elapsed * 0.9 + glow.phase);
      (glow.sprite.material as THREE.SpriteMaterial).opacity = glow.baseOpacity * breath;
    }
    standGlowMaterial.opacity = 0.18 + 0.05 * Math.sin(elapsed * 0.8);
    options.onSelfTarget?.(getSelfTarget());
    options.onTeaTrayTarget?.(getTeaTrayTarget());
    options.onLanternStandTarget?.(getLanternStandTarget());
    stage.render();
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
      lastFrameAt = startedAt;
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
    pulseAmeen(resonanceTier) {
      const tier = Math.max(1, Math.min(4, Math.round(resonanceTier)));
      warmthLevel = Math.max(warmthLevel, 0.52 + tier * 0.12);
      rimBloomLevel = Math.min(1, Math.max(rimBloomLevel, 0.45 + tier * 0.14));
      applyRimBloom();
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
    applyLanterns,
    nudgeLantern,
    rekindleLantern,
    lanternTargetAt,
    getTeaTrayTarget,
    getLanternStandTarget,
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
      for (const arc of emberArcs) {
        scene.remove(arc.sprite);
        (arc.sprite.material as THREE.SpriteMaterial).dispose();
      }
      emberArcs.length = 0;
      for (const node of lanternNodes) {
        node.glassMaterial.dispose();
        node.glowMaterial.dispose();
      }
      standGlowMaterial.dispose();
      standWood.dispose();
      standBoardMaterial.dispose();
      cageGeometry.dispose();
      cageMaterial.dispose();
      ironMaterial.dispose();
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
