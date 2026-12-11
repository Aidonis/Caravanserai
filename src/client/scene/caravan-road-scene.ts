import * as THREE from "three";

import type { ShaderAtmosphereUniforms } from "../../shared/atmosphere";
import { avatarAppearanceKey } from "../../shared/avatar";
import {
  CAMPSITE_PLATE,
  CARAVAN_BIOMES,
  CARAVAN_CAMPSITE_FIXTURES,
  CARAVAN_CAMPSITE_TENT_NOOK,
  CARAVAN_HOWDAH_RESTING_SLOT,
  CARAVAN_HOWDAH_SLOT,
  CARAVAN_LANTERN_RACK_CAP,
  CARAVAN_ROAD_FIXTURES,
  CARAVAN_STAGE,
  CARAVAN_TARGET_HORIZON,
  caravanStageToWorld,
  campsiteMemberPosition,
  campsiteNookPosition,
  campsitePlateFrame,
  campsiteRackLanternPosition,
  roadLanternPosition,
  roadMemberPosition,
  roadPlateFrame,
  type BiomeId,
  type CaravanFixture,
  type CaravanLanternAnchor,
  type CaravanSceneLane,
  type SceneMode,
} from "../../shared/caravan-layout";
import { kettleTierLevel, type KettleWarmthTier } from "../../shared/kettle";
import { caravanLanternWarmth } from "../../shared/lanterns";
import type {
  AvatarState,
  AvatarStyle,
  CaravanLantern,
  CaravanMemberView,
  CaravanSnapshot,
} from "../../shared/types";
import { AVATAR_NATURAL_HEIGHT, createAvatarMesh, disposeAvatar, setAvatarAtmosphere } from "./avatar-mesh";
import { createAvatarSprite } from "./avatar-sprite";
import type { DiegeticHitTarget } from "./diegetic-hit";
import { createCampsiteStaging, type CampsiteStaging } from "./campsite-scene";
import { createDuaLanternMesh, type DuaLanternMesh } from "./lantern-mesh";
import { createPlateMaterial } from "./plate-shader";
import { createStageRenderer, VIEW_HEIGHT, type StageRenderer } from "./renderer";
import { createSkyMaterial, type SkyUniforms } from "./sky-shader";

const ROAD_AVATAR_SCALE = 2.8;
const HOWDAH_SCALE_X = 1.28;
const HOWDAH_SCALE_Y = 1.42;
const HOWDAH_SCALE_Z = 1;
/** Top of the pavilion platform in Howdah model space. */
const HOWDAH_PLATFORM_TOP = 6.46;
const DUST_COUNT = 26;

interface AvatarEntry {
  group: THREE.Group;
  aura: THREE.Sprite;
  appearanceKey: string;
  member: CaravanMemberView;
  /** Stage-space anchor, kept so resize can re-project without drift. */
  nx: number;
  ny: number;
  z: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  resting: boolean;
  lane: CaravanSceneLane;
  phase: number;
}

interface DustMote {
  sprite: THREE.Sprite;
  speed: number;
  drift: number;
}

interface RidgeLayer {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  texture: THREE.CanvasTexture;
  /** Average world Y of the painted crest. */
  crestY: number;
  height: number;
  z: number;
  /** World units per second of forward travel. */
  speed: number;
  /** World width of one seamless texture tile. */
  patternWidth: number;
  /** How strongly the ridge takes the prayer-tinted horizon colour. */
  tintMix: number;
}

export interface CaravanRoadMemberTarget {
  userId: string;
  displayName: string;
  avatarState: AvatarState;
  online: boolean;
  resting: boolean;
  isSelf: boolean;
  lane: CaravanSceneLane;
  x: number;
  y: number;
  /** Screen-space foot line, so display names sit below the silhouette. */
  labelY: number;
  radius: number;
  scale: number;
}

export interface CaravanSceneLanternTarget {
  id: string;
  userId: string;
  x: number;
  y: number;
  radius: number;
}

/** A named lantern under a screen point plus its centre distance in CSS px. */
export interface CaravanLanternHit {
  lantern: CaravanLantern;
  distance: number;
}

/**
 * Which traveler sheet the scene draws. "mesh" is the faceted 3D silhouette,
 * "sprite" the Paper Mario style cutout experiment behind ?art=sprites.
 */
export type AvatarArtMode = "mesh" | "sprite";

export interface CaravanRoadSceneOptions {
  /** Defaults to "mesh"; the paper cutout experiment opts in explicitly. */
  artMode?: AvatarArtMode;
  onSelfTarget?(target: DiegeticHitTarget | null): void;
  onTeaTarget?(target: DiegeticHitTarget | null): void;
  onLanternTarget?(target: DiegeticHitTarget | null): void;
  onHowdahTarget?(target: DiegeticHitTarget | null): void;
  /** The Campsite kettle tripod or the road convoy's brass travel kettle. */
  onKettleTarget?(target: DiegeticHitTarget | null): void;
  /** The left tent nook where Resting silhouettes settle at the Campsite. */
  onTentTarget?(target: DiegeticHitTarget | null): void;
  /** Streams every projected silhouette for below-avatar labels and tap hints. */
  onMemberTargets?(targets: CaravanRoadMemberTarget[]): void;
  /** Streams every active named Caravan lantern for direct in-scene inspect. */
  onLanternTargets?(targets: CaravanSceneLanternTarget[]): void;
}

export interface CaravanRoadScene {
  start(): void;
  stop(): void;
  setBiome(biomeId: BiomeId): void;
  /** Switch only this member's local view between travel and the hearth. */
  setSceneMode(sceneMode: SceneMode): void;
  applyCaravan(caravan: CaravanSnapshot, selfUserId: string | null): void;
  /** Replace the active named lanterns; litLanternId briefly re-kindles one. */
  setLanterns(lanterns: CaravanLantern[], litLanternId?: string | null): void;
  /** A quiet personal shimmer on one older lantern, never a new window. */
  rekindleLantern(lanternId: string): void;
  /**
   * The active named lantern under a screen point, with its centre distance so
   * the pointer resolver can compare it against an overlapping avatar.
   */
  lanternHitAt(clientX: number, clientY: number): CaravanLanternHit | null;
  updateSelfAppearance(style: AvatarStyle, avatarState: AvatarState, quietMode: boolean): void;
  setAtmosphere(atmosphere: ShaderAtmosphereUniforms): void;
  /** Deepen the simmering kettle's steam and ember glow across the tiers. */
  setKettleTier(tier: KettleWarmthTier): void;
  /** One soft steam bloom when the member pours a cup. */
  pulseKettleBloom(): void;
  pulseWarmth(): void;
  /** A shared Say Ameen resonance swells Caravan warmth by collective tier. */
  pulseAmeen(resonanceTier: number): void;
  /** The top-most companion silhouette under a screen point, or null. */
  memberAt(clientX: number, clientY: number): CaravanRoadMemberTarget | null;
  dispose(): void;
}

function makeGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255, 228, 178, 0.96)");
  gradient.addColorStop(0.38, "rgba(255, 184, 104, 0.44)");
  gradient.addColorStop(1, "rgba(255, 146, 62, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * A seamless dune/wadi crest as an alpha-cutout strip. The top edge is
 * transparent, the crest fades in, and the lower body is nearly opaque, so the
 * plane can slide horizontally forever without a visible seam.
 */
function makeRidgeTexture(seed: number, amplitudeRatio: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const baseline = height * 0.7;
  const amplitude = height * amplitudeRatio;

  context.clearRect(0, 0, width, height);
  context.beginPath();
  context.moveTo(0, height);
  for (let x = 0; x <= width; x += 4) {
    const turn = (x / width) * Math.PI * 2;
    const ridge =
      Math.sin(turn * 2 + seed) * 0.5 +
      Math.sin(turn * 5 + seed * 1.7) * 0.28 +
      Math.sin(turn * 9 + seed * 2.3) * 0.12;
    context.lineTo(x, baseline - ridge * amplitude);
  }
  context.lineTo(width, height);
  context.closePath();

  const gradient = context.createLinearGradient(0, baseline - amplitude, 0, height);
  gradient.addColorStop(0, "rgba(255,255,255,0.42)");
  gradient.addColorStop(0.55, "rgba(255,255,255,0.82)");
  gradient.addColorStop(1, "rgba(255,255,255,0.96)");
  context.fillStyle = gradient;
  context.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

function clothMaterial(color: number, roughness = 0.84): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.06,
    flatShading: true,
    emissive: new THREE.Color(color).multiplyScalar(0.24),
    emissiveIntensity: 0.55,
  });
}

function brassMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xc79454,
    roughness: 0.34,
    metalness: 0.66,
    emissive: 0x3a2410,
    emissiveIntensity: 0.6,
    flatShading: true,
  });
}

function ironMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x241d18,
    roughness: 0.7,
    metalness: 0.45,
    flatShading: true,
  });
}

/**
 * Ground-first 9:16 On the Road scene: a live five-prayer GLSL3 sky above a
 * painted alpha-cutout biome plate, a leading Howdah, and one consistent
 * left-to-right two-column procession of warm companions.
 */
export function createCaravanRoadScene(
  canvas: HTMLCanvasElement,
  options: CaravanRoadSceneOptions = {},
): CaravanRoadScene {
  const stage: StageRenderer = createStageRenderer(canvas);
  const { renderer, scene } = stage;
  const artMode: AvatarArtMode = options.artMode ?? "mesh";

  // ---------- Live sky + painted plate ----------
  const skyMaterial = createSkyMaterial();
  const skyUniforms = skyMaterial.uniforms as unknown as SkyUniforms;
  skyUniforms.uHorizonY.value = 1 - CARAVAN_TARGET_HORIZON;
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  scene.add(sky);

  const plateMaterial = createPlateMaterial({
    cutY: 1 - CARAVAN_TARGET_HORIZON,
    cutFeather: 0.0035,
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), plateMaterial);
  plate.renderOrder = -50;
  plate.position.z = -6;
  scene.add(plate);

  const textureLoader = new THREE.TextureLoader();
  const plateTextures = new Map<string, THREE.Texture>();
  let biomeId: BiomeId = "dunes";
  let sceneMode: SceneMode = "on_the_road";
  let plateAspect = 9 / 16;
  let textureToken = 0;

  const currentPlateUrl = (): string =>
    sceneMode === "campsite" ? CAMPSITE_PLATE.plate : CARAVAN_BIOMES[biomeId].plate;

  const applyPlateFrame = (): void => {
    const frame = sceneMode === "campsite" ? campsitePlateFrame() : roadPlateFrame(biomeId);
    const height = VIEW_HEIGHT * frame.scale;
    const width = VIEW_HEIGHT * plateAspect * frame.scale;
    plate.scale.set(width, height, 1);
    plate.position.y = -VIEW_HEIGHT / 2 + height / 2;
    plateMaterial.uniforms.uCutY.value = frame.cutY;
    skyUniforms.uHorizonY.value = 1 - CARAVAN_TARGET_HORIZON;
    skyUniforms.uPanelHalf.value =
      width >= stage.viewWidth ? 2 : width / 2 / stage.viewWidth;
  };

  const applySkyline = (): void => {
    const skyline =
      sceneMode === "campsite" ? CAMPSITE_PLATE.skyline : CARAVAN_BIOMES[biomeId].skyline;
    const points = plateMaterial.uniforms.uSkyline.value as THREE.Vector2[];
    for (let index = 0; index < points.length; index++) {
      const source = skyline[Math.min(index, skyline.length - 1)];
      // Skyline data is top-origin; the shader works in bottom-origin plate UV.
      points[index].set(source.x, 1 - source.y);
    }
    plateMaterial.uniforms.uSkylineCount.value = Math.min(16, skyline.length);
    plateMaterial.uniforms.uCutFeather.value = 0.0035;
  };

  const setPlateTexture = (texture: THREE.Texture): void => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    plateMaterial.uniforms.uMap.value = texture;
    plateMaterial.uniforms.uReady.value = 1;
    const image = texture.image as { width: number; height: number };
    plateAspect = image.width / image.height;
    applyPlateFrame();
    applySkyline();
  };

  const loadPlate = (): void => {
    const url = currentPlateUrl();
    applySkyline();
    applyPlateFrame();
    const cached = plateTextures.get(url);
    if (cached) {
      setPlateTexture(cached);
      return;
    }
    const token = ++textureToken;
    textureLoader.load(
      url,
      (texture) => {
        if (token !== textureToken) {
          texture.dispose();
          return;
        }
        plateTextures.set(url, texture);
        setPlateTexture(texture);
      },
      undefined,
      () => {
        if (token === textureToken) plateMaterial.uniforms.uReady.value = 0;
      },
    );
  };

  applyPlateFrame();
  applySkyline();
  loadPlate();

  // ---------- Restrained prayer-tinted light ----------
  const hemisphere = new THREE.HemisphereLight(0x9a8fb8, 0x3a241c, 1.1);
  scene.add(hemisphere);
  const key = new THREE.DirectionalLight(0xffc08a, 2.2);
  key.position.set(14, 26, 24);
  scene.add(key);
  const rimLight = new THREE.DirectionalLight(0xd99a6a, 0.9);
  rimLight.position.set(-18, 12, 10);
  scene.add(rimLight);
  const lunarFill = new THREE.HemisphereLight(0x9fb8ff, 0x141a2e, 0);
  lunarFill.position.set(-14, 24, 12);
  scene.add(lunarFill);

  const glowTexture = makeGlowTexture();
  const warmth = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffbf76,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  warmth.scale.set(70, 42, 1);
  warmth.position.set(0, -6, 4);
  scene.add(warmth);
  let warmthLevel = 0;
  let kettleTier: KettleWarmthTier = "idle";
  let kettleBloom = 0;

  // ---------- The leading Howdah and its fixtures ----------
  const howdah = new THREE.Group();
  {
    const camel = clothMaterial(0x6d4a2f);
    const rug = clothMaterial(0x7c2f37);
    const wood = clothMaterial(0x4a3322);
    const brass = brassMaterial();

    const body = new THREE.Mesh(new THREE.SphereGeometry(4.3, 8, 6), camel);
    body.scale.set(1, 0.62, 0.52);
    body.position.y = 4.2;
    howdah.add(body);

    for (const [dx, dz] of [
      [-2.1, -1.4],
      [2.1, -1.4],
      [-2.1, 1.4],
      [2.1, 1.4],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 3.4, 5), camel);
      leg.position.set(dx, 1.7, dz);
      howdah.add(leg);
    }

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.52, 5.2, 6), camel);
    neck.position.set(2.5, 5.6, -1.8);
    neck.rotation.z = -0.72;
    howdah.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(1.0, 7, 5), camel);
    head.position.set(3.9, 7.6, -2.5);
    head.scale.set(1, 0.8, 0.7);
    howdah.add(head);

    const platform = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.42, 4.2), wood);
    platform.position.y = 6.25;
    howdah.add(platform);

    // Raised pavilion posts give a Resting silhouette real headroom under the
    // canopy instead of perching it on the platform rim.
    for (const [dx, dz] of [
      [-2.0, -1.5],
      [2.0, -1.5],
      [-2.0, 1.5],
      [2.0, 1.5],
    ]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.6, 5), wood);
      post.position.set(dx, 8.26, dz);
      howdah.add(post);
    }

    const canopy = new THREE.Mesh(new THREE.ConeGeometry(3.3, 2.3, 6), rug);
    canopy.position.y = 11.21;
    howdah.add(canopy);

    const brazier = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.16, 5, 8), brass);
    brazier.rotation.x = Math.PI / 2;
    brazier.position.set(-1.5, 6.62, 0.6);
    howdah.add(brazier);

    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.1, 5), brass);
    tassel.position.set(2.2, 6.35, 0.9);
    howdah.add(tassel);
  }
  const howdahWorld = new THREE.Vector3();
  let howdahVisible = true;
  scene.add(howdah);

  const teaSatchel = new THREE.Group();
  {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.1, 2.2), clothMaterial(0x573c28));
    crate.position.y = 0.6;
    teaSatchel.add(crate);
    const rug = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 1.7), clothMaterial(0x7e3438));
    rug.position.y = 1.35;
    teaSatchel.add(rug);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.46, 6), brassMaterial());
    cup.position.set(0.7, 1.8, 0.2);
    teaSatchel.add(cup);
  }
  teaSatchel.scale.setScalar(1.35);
  scene.add(teaSatchel);

  const lanternFixture = new THREE.Group();
  const lanternGlassMaterial = new THREE.MeshStandardMaterial({
    color: 0xd9a45e,
    emissive: 0xff9c46,
    emissiveIntensity: 0.9,
    roughness: 0.35,
    metalness: 0.2,
    transparent: true,
    opacity: 0.94,
  });
  {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 8.4, 5), ironMaterial());
    post.position.y = 4.2;
    lanternFixture.add(post);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 2.6, 5), ironMaterial());
    arm.rotation.z = Math.PI / 2;
    arm.position.set(1.2, 8.2, 0);
    lanternFixture.add(arm);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 5), ironMaterial());
    chain.position.set(2.3, 7.6, 0);
    lanternFixture.add(chain);
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.58, 1.5, 6), lanternGlassMaterial);
    cage.position.set(2.3, 6.3, 0);
    lanternFixture.add(cage);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.7, 6), ironMaterial());
    cap.position.set(2.3, 7.1, 0);
    lanternFixture.add(cap);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0xffc478,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    glow.scale.set(7, 7, 1);
    glow.position.set(2.3, 6.3, 0.6);
    lanternFixture.add(glow);
  }
  scene.add(lanternFixture);

  // The brass travel kettle hangs from the Howdah's pack frame, so the Welcome
  // Kettle keeps a diegetic fixture On the Road as well as at the Campsite.
  const travelKettle = new THREE.Group();
  const travelSteam: Array<{ sprite: THREE.Sprite; phase: number; drift: number }> = [];
  let travelKettleGlow: THREE.Sprite | null = null;
  {
    const brass = brassMaterial();
    const cord = ironMaterial();

    // A slim iron hanger rises to a short arm that tucks under the Howdah's
    // pack platform, so the kettle reads as slung from the convoy itself.
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 5.6, 5), cord);
    rope.position.y = 4.4;
    travelKettle.add(rope);

    const hangerArm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.6, 5), cord);
    hangerArm.rotation.z = Math.PI / 2;
    hangerArm.position.set(1.3, 7.2, 0);
    travelKettle.add(hangerArm);

    const pot = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), brass);
    pot.scale.set(1.15, 0.92, 1.15);
    pot.position.y = 1.15;
    travelKettle.add(pot);

    const lid = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.42, 6), brass);
    lid.position.y = 2.12;
    travelKettle.add(lid);

    const spout = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.9, 6), brass);
    spout.position.set(1.02, 1.42, 0.1);
    spout.rotation.z = -1.05;
    travelKettle.add(spout);

    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.07, 5, 10), cord);
    bail.position.y = 2.34;
    bail.scale.set(1, 1.15, 1);
    travelKettle.add(bail);

    const travelGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0xffc478,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    travelGlow.scale.set(4, 4, 1);
    travelGlow.position.set(0, 1.2, 0.5);
    travelKettle.add(travelGlow);
    travelKettleGlow = travelGlow;

    for (let index = 0; index < 3; index++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture,
          color: 0xffe2b8,
          transparent: true,
          opacity: 0.12,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      sprite.scale.set(2.2, 2.2, 1);
      sprite.position.set((index - 1) * 0.32, 2.4, 0.1);
      travelKettle.add(sprite);
      travelSteam.push({
        sprite,
        phase: index / 3,
        drift: (index % 2 === 0 ? 1 : -1) * 0.16,
      });
    }
  }
  scene.add(travelKettle);

  /**
   * Release the travel kettle's own geometry and materials on teardown. The
   * glow map itself is shared with the hearth, so only the material wrappers
   * are disposed here.
   */
  const travelKettleDispose = (): void => {
    const materials = new Set<THREE.Material>();
    travelKettle.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
      if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) {
        const material = object.material;
        if (Array.isArray(material)) {
          for (const entry of material) materials.add(entry);
        } else {
          materials.add(material);
        }
      }
    });
    for (const material of materials) material.dispose();
  };

  // ---------- Campsite hearth staging (hidden On the Road) ----------
  const campsite: CampsiteStaging = createCampsiteStaging(glowTexture);
  for (const group of campsite.groups) scene.add(group);
  const campsiteTray = campsite.teaTray;
  const rack = campsite.lanternRack;
  const kettle = campsite.kettle;
  const campsiteNook = campsite.tentNook;

  // ---------- Continuous forward parallax: layered dune ridges ----------
  const horizonWorldY = VIEW_HEIGHT / 2 - CARAVAN_TARGET_HORIZON * VIEW_HEIGHT;
  const ridgeLayers: RidgeLayer[] = [];
  {
    const specs: Array<{
      seed: number;
      crestY: number;
      height: number;
      z: number;
      speed: number;
      patternWidth: number;
      color: number;
      opacity: number;
      tintMix: number;
      amplitude: number;
    }> = [
      {
        seed: 0.7,
        crestY: horizonWorldY,
        height: 18,
        z: -2.4,
        speed: 1.8,
        patternWidth: 120,
        color: 0x6b4a32,
        opacity: 0.5,
        tintMix: 0.62,
        amplitude: 0.18,
      },
      {
        seed: 2.4,
        crestY: horizonWorldY - 6,
        height: 90,
        z: -0.6,
        speed: 5.2,
        patternWidth: 180,
        color: 0x3a2418,
        opacity: 0.38,
        tintMix: 0.4,
        amplitude: 0.06,
      },
    ];

    for (const spec of specs) {
      const texture = makeRidgeTexture(spec.seed, spec.amplitude);
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
      scene.add(mesh);
      ridgeLayers.push({
        mesh,
        texture,
        crestY: spec.crestY,
        height: spec.height,
        z: spec.z,
        speed: spec.speed,
        patternWidth: spec.patternWidth,
        tintMix: spec.tintMix,
      });
    }
  }

  const layoutRidges = (): void => {
    const planeWidth = stage.viewWidth + 4;
    for (const ridge of ridgeLayers) {
      // The painted crest sits 30% down the texture; keep it on its horizon.
      const top = ridge.crestY + ridge.height * 0.3;
      ridge.mesh.scale.set(planeWidth, ridge.height, 1);
      ridge.mesh.position.set(0, top - ridge.height / 2, ridge.z);
      ridge.texture.repeat.x = planeWidth / ridge.patternWidth;
    }
  };
  layoutRidges();

  // ---------- Forward drift: soft dust motes sliding right-to-left ----------
  const dust: DustMote[] = [];
  for (let index = 0; index < DUST_COUNT; index++) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0xf0c890,
        transparent: true,
        opacity: 0.08 + Math.random() * 0.15,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const size = 0.5 + Math.random() * 1.3;
    sprite.scale.set(size, size, 1);
    sprite.position.set(
      (Math.random() - 0.5) * Math.max(40, stage.viewWidth),
      -18 + Math.random() * 34,
      3 + Math.random() * 3,
    );
    scene.add(sprite);
    dust.push({ sprite, speed: 2.2 + Math.random() * 3.4, drift: Math.random() * Math.PI * 2 });
  }

  // ---------- Companions ----------
  const avatars = new Map<string, AvatarEntry>();
  let caravan: CaravanSnapshot | null = null;
  let selfUserId: string | null = null;
  let selfStyle: AvatarStyle | null = null;
  let selfState: AvatarState = "travelling";
  let selfQuiet = false;
  let memberTargets: CaravanRoadMemberTarget[] = [];
  let lastAtmosphere: ShaderAtmosphereUniforms | null = null;

  interface LanternEntry {
    mesh: DuaLanternMesh;
    lantern: CaravanLantern;
    /** Brief re-kindling shimmer, decayed every frame. */
    rekindle: number;
    target: CaravanSceneLanternTarget;
  }

  const lanternEntries = new Map<string, LanternEntry>();
  const ROAD_LANTERN_MODEL_SCALE = 1.8;

  // One shared, undistorted projection: the 390 x 693 stage keeps its shape on
  // any viewport and rests on the bottom edge, so a tall phone adds sky above
  // the caravan instead of stretching it (see caravanStageToWorld).
  const toWorld = (
    nx: number,
    ny: number,
    z: number,
  ): { x: number; y: number; z: number } => ({
    ...caravanStageToWorld(nx, ny, stage.viewWidth, stage.viewHeight),
    z,
  });

  const placeHowdah = (): void => {
    const point = toWorld(CARAVAN_HOWDAH_SLOT.nx, CARAVAN_HOWDAH_SLOT.ny, CARAVAN_HOWDAH_SLOT.z);
    howdah.position.set(point.x, point.y, point.z);
    const slotScale = CARAVAN_HOWDAH_SLOT.scale;
    // A tall, slightly narrow pavilion: taller than every walking silhouette
    // while still clearing the right edge of a 390 px frame.
    howdah.scale.set(
      HOWDAH_SCALE_X * slotScale,
      HOWDAH_SCALE_Y * slotScale,
      HOWDAH_SCALE_Z * slotScale,
    );
    howdahWorld.set(point.x, point.y, point.z);
  };
  placeHowdah();

  const placeFixture = (group: THREE.Group, fixture: { nx: number; ny: number; z: number }): void => {
    const point = toWorld(fixture.nx, fixture.ny, fixture.z);
    group.position.set(point.x, point.y, point.z);
  };
  placeFixture(teaSatchel, CARAVAN_ROAD_FIXTURES.teaSatchel);
  placeFixture(lanternFixture, CARAVAN_ROAD_FIXTURES.lantern);
  placeFixture(travelKettle, CARAVAN_ROAD_FIXTURES.kettle);
  const travelKettleWorld = travelKettle.position.clone();

  const placeCampsiteFixtures = (): void => {
    placeFixture(campsite.campfire, CARAVAN_CAMPSITE_FIXTURES.campfire);
    placeFixture(campsite.kettle, CARAVAN_CAMPSITE_FIXTURES.kettle);
    placeFixture(campsite.teaTray, CARAVAN_CAMPSITE_FIXTURES.teaTray);
    placeFixture(campsite.lanternRack, CARAVAN_CAMPSITE_FIXTURES.lanternRack);
    placeFixture(campsite.tentNook, CARAVAN_CAMPSITE_TENT_NOOK);
  };
  placeCampsiteFixtures();

  const restingWorldPoint = (): THREE.Vector3 => {
    const x = toWorld(CARAVAN_HOWDAH_RESTING_SLOT.nx, CARAVAN_HOWDAH_RESTING_SLOT.ny, 0).x;
    // Feet on the pavilion platform, head below the raised canopy roof.
    return new THREE.Vector3(
      x,
      howdahWorld.y + HOWDAH_PLATFORM_TOP * howdah.scale.y,
      CARAVAN_HOWDAH_SLOT.z + 0.4,
    );
  };

  const entryWorldPoint = (entry: AvatarEntry): { x: number; y: number; z: number } => {
    // A Campsite nook seat carries its own resolved cushion offset; a road
    // Resting silhouette always sits on the Howdah pavilion platform.
    if (!entry.resting || sceneMode === "campsite") return toWorld(entry.nx, entry.ny, entry.z);
    return restingWorldPoint();
  };

  /** Every silhouette turns gently toward the hearth when the Caravan settles. */
  const facingFor = (nx: number, resting: boolean): number => {
    if (sceneMode !== "campsite") return Math.PI * 0.42;
    if (resting) return 0.3;
    return nx < CARAVAN_STAGE.width / 2 ? 0.32 : -0.32;
  };

  /**
   * A faceted mesh can take a full yaw; a flat paper sheet would disappear edge
   * on, so the sprite turns a yaw into a shallow card twist plus a mirror.
   */
  const applyFacing = (group: THREE.Group, nx: number, resting: boolean): void => {
    const angle = facingFor(nx, resting);
    const setFacing = group.userData.setFacing as ((next: number) => void) | undefined;
    if (setFacing) {
      setFacing(angle);
      return;
    }
    group.rotation.y = angle;
  };

  interface MemberPlacement {
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    scale: number;
    lane: CaravanSceneLane;
  }

  const resolveMemberPlacement = (
    memberIndex: number,
    memberCount: number,
    online: boolean,
    resting: boolean,
    restingIndex: number,
    restingCount: number,
  ): MemberPlacement => {
    if (sceneMode === "campsite") {
      if (resting) {
        const seat = campsiteNookPosition(restingIndex, restingCount);
        const world = toWorld(seat.nx, seat.ny, seat.z);
        return {
          ...world,
          nx: seat.nx,
          ny: seat.ny,
          scale: seat.scale,
          lane: "tent",
        };
      }
      const slot = campsiteMemberPosition(memberIndex);
      const world = toWorld(slot.nx, slot.ny, slot.z);
      return {
        ...world,
        nx: slot.nx,
        ny: slot.ny,
        scale: slot.scale,
        lane: "campsite",
      };
    }

    if (resting) {
      const world = restingWorldPoint();
      return {
        x: world.x,
        y: world.y,
        z: world.z,
        nx: CARAVAN_HOWDAH_RESTING_SLOT.nx,
        ny: CARAVAN_HOWDAH_RESTING_SLOT.ny,
        scale: CARAVAN_HOWDAH_RESTING_SLOT.scale,
        lane: "howdah",
      };
    }

    const lanePosition = roadMemberPosition(memberIndex, memberCount, online);
    const world = toWorld(lanePosition.nx, lanePosition.ny, lanePosition.z);
    return {
      x: world.x,
      y: world.y,
      z: world.z,
      nx: lanePosition.nx,
      ny: lanePosition.ny,
      scale: lanePosition.scale,
      lane: lanePosition.lane,
    };
  };

  const tintAvatar = (group: THREE.Group): void => {
    if (!lastAtmosphere) return;
    setAvatarAtmosphere(group, {
      rimColor: new THREE.Color().setRGB(
        lastAtmosphere.horizon[0] * 0.72 + lastAtmosphere.light[0] * 0.28,
        lastAtmosphere.horizon[1] * 0.72 + lastAtmosphere.light[1] * 0.28,
        lastAtmosphere.horizon[2] * 0.72 + lastAtmosphere.light[2] * 0.28,
      ),
      rimIntensity:
        0.2 +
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

  /**
   * Cutout sheets are flat and unlit, so the additive companion aura reads as a
   * ghost glow around the paper. Mesh silhouettes keep it; sprites do not.
   */
  const auraFor = (member: CaravanMemberView): number => {
    if (!member.online) return 0;
    return artMode === "sprite" ? 0 : 0.34;
  };

  /** Wide cutouts crowd the procession, so they stand a little smaller. */
  const avatarScaleFor = (scale: number): number =>
    ROAD_AVATAR_SCALE * scale * (artMode === "sprite" ? 0.9 : 1);

  const buildAvatar = (
    member: CaravanMemberView,
    position: {
      x: number;
      y: number;
      z: number;
      scale: number;
      lane: CaravanSceneLane;
      nx: number;
      ny: number;
    },
    resting: boolean,
    isSelf: boolean,
    phase: number,
  ): AvatarEntry => {
    const group =
      artMode === "sprite"
        ? createAvatarSprite(member.avatarStyle, isSelf, {
            avatarState: member.avatarState,
            quietMode: member.quietMode,
          })
        : createAvatarMesh(member.avatarStyle, isSelf, {
            avatarState: member.avatarState,
            quietMode: member.quietMode,
          });
    group.position.set(position.x, position.y, position.z);
    group.scale.setScalar(avatarScaleFor(position.scale));
    applyFacing(group, position.nx, resting);
    group.userData.walkPhase = phase;

    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: member.quietMode ? 0xa8c8ff : 0xffc478,
        transparent: true,
        opacity: auraFor(member),
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    aura.scale.set(4.4, 3.4, 1);
    aura.position.set(0, 2.1, 0.3);
    group.add(aura);

    scene.add(group);
    tintAvatar(group);

    return {
      group,
      aura,
      appearanceKey: `${avatarAppearanceKey(member.avatarStyle, member.avatarState, member.quietMode)}|${isSelf}`,
      member,
      nx: position.nx,
      ny: position.ny,
      z: position.z,
      targetX: position.x,
      targetY: position.y,
      targetZ: position.z,
      resting,
      lane: position.lane,
      phase,
    };
  };

  const removeAvatar = (userId: string): void => {
    const entry = avatars.get(userId);
    if (!entry) return;
    scene.remove(entry.group);
    disposeAvatar(entry.group);
    avatars.delete(userId);
  };

  const applyCaravan = (next: CaravanSnapshot, nextSelfUserId: string | null): void => {
    caravan = next;
    selfUserId = nextSelfUserId;
    const members = [...next.members].sort((a, b) => a.slotIndex - b.slotIndex).slice(0, 8);
    const count = members.length;
    const seen = new Set<string>();

    // Resolve every member's effective state once so the Campsite nook can seat
    // multiple Resting silhouettes side by side in a stable order.
    const resolved = members.map((member) => {
      const isSelf = member.userId === selfUserId;
      const effective =
        isSelf && selfStyle
          ? { ...member, avatarStyle: selfStyle, avatarState: selfState, quietMode: selfQuiet }
          : member;
      return { member, effective, isSelf, resting: effective.avatarState === "resting" };
    });
    const restingMembers = resolved.filter((entry) => entry.resting);
    const restingIndexById = new Map(
      restingMembers.map((entry, index) => [entry.member.userId, index]),
    );

    resolved.forEach(({ member, effective, isSelf, resting }, memberIndex) => {
      const restingIndex = restingIndexById.get(member.userId) ?? 0;
      const position = resolveMemberPlacement(
        memberIndex,
        count,
        effective.online,
        resting,
        restingIndex,
        restingMembers.length,
      );

      seen.add(member.userId);
      const appearanceKey = `${avatarAppearanceKey(effective.avatarStyle, effective.avatarState, effective.quietMode)}|${isSelf}`;
      let entry = avatars.get(member.userId);

      if (!entry || entry.appearanceKey !== appearanceKey) {
        removeAvatar(member.userId);
        entry = buildAvatar(effective, position, resting, isSelf, memberIndex * 0.9);
        avatars.set(member.userId, entry);
      } else {
        entry.member = effective;
        entry.resting = resting;
        entry.lane = position.lane;
        entry.nx = position.nx;
        entry.ny = position.ny;
        entry.z = position.z;
        entry.targetX = position.x;
        entry.targetY = position.y;
        entry.targetZ = position.z;
        entry.group.scale.setScalar(avatarScaleFor(position.scale));
        applyFacing(entry.group, position.nx, resting);
        const auraMaterial = entry.aura.material as THREE.SpriteMaterial;
        auraMaterial.color.setHex(effective.quietMode ? 0xa8c8ff : 0xffc478);
        auraMaterial.opacity = auraFor(effective);
      }
    });

    for (const userId of [...avatars.keys()]) {
      if (!seen.has(userId)) removeAvatar(userId);
    }

    // Lantern anchors follow the member's lane and the current scene.
    positionLanterns();
  };

  const updateSelfAppearance = (
    style: AvatarStyle,
    avatarState: AvatarState,
    quietMode: boolean,
  ): void => {
    selfStyle = style;
    selfState = avatarState;
    selfQuiet = quietMode;
    if (caravan) applyCaravan(caravan, selfUserId);
  };

  const screenPoint = new THREE.Vector3();
  /** One projection path for hit targets, labels and tap hints. */
  const projectToScreen = (x: number, y: number, z: number): { x: number; y: number } => {
    screenPoint.set(x, y, z).project(stage.camera);
    const width = Math.max(1, canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || window.innerHeight);
    return {
      x: (screenPoint.x * 0.5 + 0.5) * width,
      y: (-screenPoint.y * 0.5 + 0.5) * height,
    };
  };

  const viewportPoint = (x: number, y: number, z: number, radiusPx: number): DiegeticHitTarget => ({
    ...projectToScreen(x, y, z),
    radius: radiusPx,
  });

  const viewportSpan = (): number =>
    Math.min(
      Math.max(1, canvas.clientWidth || window.innerWidth),
      Math.max(1, canvas.clientHeight || window.innerHeight),
    );
  const positionLanterns = (): void => {
    const memberOrder = new Map<string, number>();
    if (caravan) {
      [...caravan.members]
        .sort((left, right) => left.slotIndex - right.slotIndex)
        .forEach((member, index) => {
          memberOrder.set(member.userId, index);
        });
    }
    const memberCount = caravan ? Math.max(1, Math.min(8, caravan.members.length)) : 1;

    const ordered = [...lanternEntries.values()].sort((left, right) => {
      const leftIndex = memberOrder.get(left.lantern.userId) ?? Number.MAX_SAFE_INTEGER;
      const rightIndex = memberOrder.get(right.lantern.userId) ?? Number.MAX_SAFE_INTEGER;
      return leftIndex - rightIndex || left.lantern.litAt - right.lantern.litAt;
    });

    const epochNow = Date.now();
    ordered.forEach((entry, rank) => {
      let anchor: CaravanLanternAnchor;
      const active = caravanLanternWarmth(entry.lantern.litAt, epochNow) > 0;
      if (sceneMode === "campsite") {
        anchor = campsiteRackLanternPosition(Math.min(rank, CARAVAN_LANTERN_RACK_CAP - 1));
        entry.mesh.group.visible = active && rank < CARAVAN_LANTERN_RACK_CAP;
      } else {
        const memberIndex = memberOrder.get(entry.lantern.userId) ?? rank;
        const member = caravan?.members.find(
          (candidate) => candidate.userId === entry.lantern.userId,
        );
        anchor = roadLanternPosition(memberIndex, memberCount, member?.online === true);
        entry.mesh.group.visible = active;
      }
      const world = toWorld(anchor.nx, anchor.ny, anchor.z);
      entry.mesh.group.position.set(world.x, world.y, world.z);
      entry.mesh.group.scale.setScalar(ROAD_LANTERN_MODEL_SCALE * anchor.scale);
    });
  };

  /**
   * Replace the named lantern set. A lantern that just lit (or is being
   * re-kindled) gets one soft shimmer; nothing else in the scene restarts.
   */
  const applyLanterns = (
    next: CaravanLantern[],
    litLanternId: string | null = null,
  ): void => {
    const epochNow = Date.now();
    const seen = new Set<string>();
    for (const lantern of next.slice(0, CARAVAN_LANTERN_RACK_CAP)) {
      // Expired lanterns rest out of the scene entirely, even if a list
      // broadcast arrives late.
      if (caravanLanternWarmth(lantern.litAt, epochNow) <= 0) continue;
      seen.add(lantern.id);
      let entry = lanternEntries.get(lantern.id);
      if (!entry) {
        const mesh = createDuaLanternMesh(glowTexture);
        scene.add(mesh.group);
        entry = {
          mesh,
          lantern,
          rekindle: 0,
          target: { id: lantern.id, userId: lantern.userId, x: 0, y: 0, radius: 0 },
        };
        lanternEntries.set(lantern.id, entry);
      }
      entry.lantern = lantern;
      entry.target = {
        id: lantern.id,
        userId: lantern.userId,
        x: entry.target.x,
        y: entry.target.y,
        radius: entry.target.radius,
      };
      if (lantern.id === litLanternId) entry.rekindle = 1.2;
    }

    for (const [id, entry] of [...lanternEntries]) {
      if (seen.has(id)) continue;
      scene.remove(entry.mesh.group);
      entry.mesh.dispose();
      lanternEntries.delete(id);
    }

    positionLanterns();
  };

  const rekindleLantern = (lanternId: string): void => {
    const entry = lanternEntries.get(lanternId);
    if (entry) entry.rekindle = 1.2;
  };

  const lanternHitAt = (clientX: number, clientY: number): CaravanLanternHit | null => {
    const epochNow = Date.now();
    let best: LanternEntry | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const entry of lanternEntries.values()) {
      if (!entry.mesh.group.visible) continue;
      // A lantern past its rolling day is never rendered or tappable.
      if (caravanLanternWarmth(entry.lantern.litAt, epochNow) <= 0) continue;
      const distance = Math.hypot(clientX - entry.target.x, clientY - entry.target.y);
      if (distance <= entry.target.radius && distance < bestDistance) {
        bestDistance = distance;
        best = entry;
      }
    }
    return best ? { lantern: best.lantern, distance: bestDistance } : null;
  };


  const memberTarget = (entry: AvatarEntry): CaravanRoadMemberTarget => {
    const center = projectToScreen(
      entry.group.position.x,
      entry.group.position.y + (AVATAR_NATURAL_HEIGHT * entry.group.scale.y) / 2,
      entry.group.position.z,
    );
    const foot = projectToScreen(
      entry.group.position.x,
      entry.group.position.y,
      entry.group.position.z,
    );
    return {
      userId: entry.member.userId,
      displayName: entry.member.displayName,
      avatarState: entry.member.avatarState,
      online: entry.member.online,
      resting: entry.resting,
      isSelf: entry.member.userId === selfUserId,
      lane: entry.lane,
      x: center.x,
      y: center.y,
      labelY: foot.y,
      radius: Math.min(52, Math.max(30, viewportSpan() * (entry.member.online ? 0.085 : 0.07))),
      scale: entry.group.scale.y / ROAD_AVATAR_SCALE,
    };
  };

  const memberAt = (clientX: number, clientY: number): CaravanRoadMemberTarget | null => {
    let best: CaravanRoadMemberTarget | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const target of memberTargets) {
      const distance = Math.hypot(clientX - target.x, clientY - target.y);
      if (distance <= target.radius && distance < bestDistance) {
        bestDistance = distance;
        best = target;
      }
    }
    return best;
  };

  let selfTargetCache: DiegeticHitTarget | null = null;
  let teaTargetCache: DiegeticHitTarget | null = null;
  let lanternTargetCache: DiegeticHitTarget | null = null;
  let howdahTargetCache: DiegeticHitTarget | null = null;
  let kettleTargetCache: DiegeticHitTarget | null = null;
  let tentTargetCache: DiegeticHitTarget | null = null;

  /** One projection path for every fixture tap target. */
  const fixtureTarget = (
    source: THREE.Object3D,
    fixture: CaravanFixture,
  ): DiegeticHitTarget =>
    viewportPoint(
      source.position.x + (fixture.hitOffsetX ?? 0),
      source.position.y + fixture.hitOffsetY,
      source.position.z,
      fixture.radius,
    );

  const updateTargets = (): void => {
    const span = viewportSpan();

    const nextMembers: CaravanRoadMemberTarget[] = [];
    for (const entry of avatars.values()) nextMembers.push(memberTarget(entry));
    nextMembers.sort((a, b) => a.x - b.x);
    memberTargets = nextMembers;
    options.onMemberTargets?.(nextMembers);

    const epochNow = Date.now();
    const nextLanterns: CaravanSceneLanternTarget[] = [];
    for (const entry of lanternEntries.values()) {
      if (!entry.mesh.group.visible) continue;
      if (caravanLanternWarmth(entry.lantern.litAt, epochNow) <= 0) continue;
      const point = projectToScreen(
        entry.mesh.group.position.x,
        entry.mesh.group.position.y + 0.55,
        entry.mesh.group.position.z,
      );
      entry.target = {
        ...entry.target,
        x: point.x,
        y: point.y,
        radius: Math.max(28, Math.min(38, span * 0.045)),
      };
      nextLanterns.push(entry.target);
    }
    options.onLanternTargets?.(nextLanterns);

    const selfEntry = selfUserId ? avatars.get(selfUserId) : null;
    if (selfEntry) {
      const target = memberTarget(selfEntry);
      selfTargetCache = {
        x: target.x,
        y: selfEntry.resting ? target.y : target.y + target.radius * 0.35,
        // Compact enough that the Hide UI glint never swallows a neighbour.
        radius: Math.max(38, Math.min(48, span * 0.055)),
      };
    } else {
      selfTargetCache = null;
    }
    options.onSelfTarget?.(selfTargetCache);

    const inCampsite = sceneMode === "campsite";
    teaTargetCache = inCampsite
      ? fixtureTarget(campsiteTray, CARAVAN_CAMPSITE_FIXTURES.teaTray)
      : fixtureTarget(teaSatchel, CARAVAN_ROAD_FIXTURES.teaSatchel);
    options.onTeaTarget?.(teaTargetCache);

    lanternTargetCache = inCampsite
      ? fixtureTarget(rack, CARAVAN_CAMPSITE_FIXTURES.lanternRack)
      : fixtureTarget(lanternFixture, CARAVAN_ROAD_FIXTURES.lantern);
    options.onLanternTarget?.(lanternTargetCache);

    if (!inCampsite && howdahVisible) {
      howdahTargetCache = viewportPoint(
        howdah.position.x,
        howdah.position.y + 4.4 * howdah.scale.y,
        howdah.position.z,
        Math.min(64, Math.max(42, span * 0.135)),
      );
    } else {
      howdahTargetCache = null;
    }
    options.onHowdahTarget?.(howdahTargetCache);

    // The Welcome Kettle is reachable in both scenes: the simmering tripod at
    // the Campsite, the brass travel kettle slung from the road Howdah.
    kettleTargetCache = inCampsite
      ? fixtureTarget(kettle, CARAVAN_CAMPSITE_FIXTURES.kettle)
      : fixtureTarget(travelKettle, CARAVAN_ROAD_FIXTURES.kettle);
    tentTargetCache = inCampsite
      ? fixtureTarget(campsiteNook, CARAVAN_CAMPSITE_TENT_NOOK)
      : null;
    options.onKettleTarget?.(kettleTargetCache);
    options.onTentTarget?.(tentTargetCache);
  };

  const applySceneVisibility = (): void => {
    const travelling = sceneMode === "on_the_road";
    howdah.visible = travelling;
    howdahVisible = travelling;
    teaSatchel.visible = travelling;
    lanternFixture.visible = travelling;
    travelKettle.visible = travelling;
    for (const group of campsite.groups) group.visible = !travelling;
    for (const ridge of ridgeLayers) ridge.mesh.visible = travelling;
    for (const mote of dust) mote.sprite.visible = travelling;
  };
  applySceneVisibility();

  // ---------- Atmosphere ----------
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

    for (const ridge of ridgeLayers) {
      ridge.mesh.material.color.setRGB(
        Math.max(0.03, atmosphere.horizon[0] * ridge.tintMix + atmosphere.ambientColor[0] * 0.22),
        Math.max(0.02, atmosphere.horizon[1] * ridge.tintMix + atmosphere.ambientColor[1] * 0.2),
        Math.max(0.02, atmosphere.horizon[2] * ridge.tintMix + atmosphere.ambientColor[2] * 0.24),
      );
    }

    hemisphere.color.setRGB(atmosphere.ambientColor[0], atmosphere.ambientColor[1], atmosphere.ambientColor[2]);
    hemisphere.intensity = atmosphere.ambientIntensity * 1.15;
    key.color.setRGB(atmosphere.light[0], atmosphere.light[1], atmosphere.light[2]);
    key.intensity = atmosphere.lightIntensity * 0.9;
    rimLight.color.setRGB(atmosphere.horizon[0], atmosphere.horizon[1], atmosphere.horizon[2]);
    rimLight.intensity =
      0.55 + atmosphere.nightFactor * 0.35 + Math.max(atmosphere.suhoorGlow, atmosphere.iftarGlow) * 0.7;
    lunarFill.intensity = atmosphere.lunarFill * 2.4;

    for (const entry of avatars.values()) tintAvatar(entry.group);
  };

  // ---------- Render loop ----------
  let running = false;
  let animationFrame = 0;
  let startedAt = 0;
  let lastFrameAt = 0;
  let lastRenderAt = Number.NEGATIVE_INFINITY;

  const animate = (): void => {
    if (!running) return;
    animationFrame = requestAnimationFrame(animate);

    const frameNow = performance.now();
    if (frameNow - lastRenderAt < 32) return;
    lastRenderAt = frameNow;

    const elapsed = (frameNow - startedAt) / 1000;
    const dt = Math.min(0.06, Math.max(0, (frameNow - lastFrameAt) / 1000));
    lastFrameAt = frameNow;
    skyUniforms.uTime.value = elapsed;
    skyUniforms.uFrame.value = Math.floor(elapsed * 60) % 1024;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    skyUniforms.uResolution.value.set(size.x, size.y);

    // On the Road companions ease between lanes and bob with the forward
    // stride; at the Campsite the same silhouettes settle into a warm idle.
    const walking = sceneMode === "on_the_road";
    for (const entry of avatars.values()) {
      const lerp = 1 - Math.exp(-dt * 5.5);
      entry.group.position.x += (entry.targetX - entry.group.position.x) * lerp;
      entry.group.position.z += (entry.targetZ - entry.group.position.z) * lerp;
      const baseY = entry.group.position.y + (entry.targetY - entry.group.position.y) * lerp;
      entry.group.position.y = baseY;
      if (walking && !entry.resting) {
        const walk = elapsed * 2.6 + entry.phase;
        entry.group.position.y = baseY + Math.abs(Math.sin(walk)) * 0.45;
        entry.group.rotation.z = -0.04 + Math.sin(walk) * 0.04;
      } else {
        entry.group.position.y = baseY + Math.sin(elapsed * 1.05 + entry.phase) * 0.045;
        entry.group.rotation.z = Math.sin(elapsed * 1.2 + entry.phase) * (entry.resting ? 0.015 : 0.025);
      }
      // Paper sheets step through baked stride frames instead of tweening.
      const animateSheet = entry.group.userData.animate as
        | ((now: number, moving: boolean) => void)
        | undefined;
      animateSheet?.(elapsed, walking);

      const aura = entry.aura.material as THREE.SpriteMaterial;
      if (entry.member.online && artMode !== "sprite") {
        aura.opacity = 0.28 + 0.08 * Math.sin(elapsed * 2 + entry.phase);
      }
    }

    // Named Caravan lanterns dim from radiant to lingering ember over the
    // shared three-hour fade and rest until their day ends.
    const epochNow = Date.now();
    for (const entry of lanternEntries.values()) {
      entry.rekindle = Math.max(0, entry.rekindle - dt * 0.9);
      const warmth = caravanLanternWarmth(entry.lantern.litAt, epochNow);
      // A lantern dims through its ember and then leaves the rack for good.
      if (warmth <= 0) entry.mesh.group.visible = false;
      entry.mesh.setWarmth(warmth, entry.rekindle);
    }

    if (walking) {
      howdah.rotation.z = Math.sin(elapsed * 1.35) * 0.028;
      howdah.position.y = howdahWorld.y + Math.sin(elapsed * 1.1) * 0.22;

      // Dust drifts right-to-left, so the painted land reads as moving forward.
      const halfWidth = Math.max(24, stage.viewWidth / 2);
      for (const mote of dust) {
        mote.sprite.position.x -= mote.speed * dt;
        mote.sprite.position.y += Math.sin(elapsed * 0.8 + mote.drift) * 0.02;
        if (mote.sprite.position.x < -halfWidth) {
          mote.sprite.position.x = halfWidth;
          mote.sprite.position.y = -18 + Math.random() * 34;
        }
      }

      // Ridges slide right-to-left continuously, so the land itself moves under
      // the Caravan instead of leaving it floating in stationary scenery.
      for (const ridge of ridgeLayers) {
        ridge.texture.offset.x -= (ridge.speed * dt) / ridge.patternWidth;
        if (ridge.texture.offset.x <= -1) ridge.texture.offset.x += 1;
      }

      const lanternGlow = lanternFixture.children[lanternFixture.children.length - 1];
      if (lanternGlow instanceof THREE.Sprite) {
        (lanternGlow.material as THREE.SpriteMaterial).opacity =
          0.4 + 0.14 * Math.sin(elapsed * 2.1) + warmthLevel * 0.3;
      }

      // The slung travel kettle sways half a beat behind the Howdah's stride.
      const sway = elapsed * 1.1 + 0.6;
      travelKettle.position.y = travelKettleWorld.y + Math.sin(sway) * 0.18;
      travelKettle.rotation.z = Math.sin(sway * 0.8) * 0.06;

      // Its brass shimmer and steam deepen across the three warmth tiers and
      // bloom softly when the member pours a cup.
      const kettleLevel = kettleTierLevel(kettleTier);
      if (travelKettleGlow) {
        (travelKettleGlow.material as THREE.SpriteMaterial).opacity =
          0.22 + kettleLevel * 0.1 + kettleBloom * 0.38;
      }
      const activeTravelWisps =
        kettleBloom > 0.02 ? 3 : kettleLevel === 2 ? 2 : kettleLevel >= 3 ? 3 : 1;
      for (const [index, wisp] of travelSteam.entries()) {
        const t = (elapsed * (0.22 + wisp.phase * 0.08) + wisp.phase) % 1;
        wisp.sprite.visible = index < activeTravelWisps;
        wisp.sprite.position.y = 2.35 + t * 3.2;
        wisp.sprite.position.x =
          Math.sin(elapsed * 1.5 + wisp.phase * 9) * 0.3 + wisp.drift * t;
        wisp.sprite.scale.setScalar(1.8 + kettleLevel * 0.35 + kettleBloom * 0.8);
        (wisp.sprite.material as THREE.SpriteMaterial).opacity =
          Math.sin(t * Math.PI) * (0.1 + kettleLevel * 0.11 + kettleBloom * 0.4);
      }
    }

    warmthLevel = Math.max(0, warmthLevel - dt * 0.8);
    kettleBloom = Math.max(0, kettleBloom - dt * 1.2);
    (warmth.material as THREE.SpriteMaterial).opacity = warmthLevel * 0.55;
    // Hearth props only exist at the Campsite; skip their per-frame work while
    // travelling rather than animating a hidden scene.
    if (!walking) campsite.update(elapsed, warmthLevel);

    updateTargets();
    stage.render();
  };

  const snapAvatars = (): void => {
    for (const entry of avatars.values()) {
      const world = entryWorldPoint(entry);
      entry.targetX = world.x;
      entry.targetY = world.y;
      entry.targetZ = world.z;
      entry.group.position.set(world.x, world.y, world.z);
      entry.group.rotation.y = facingFor(entry.nx, entry.resting);
    }
    updateTargets();
  };

  const setSceneMode = (nextMode: SceneMode): void => {
    if (nextMode === sceneMode) return;
    sceneMode = nextMode;
    applySceneVisibility();
    loadPlate();
    if (caravan) applyCaravan(caravan, selfUserId);
    snapAvatars();
    positionLanterns();
  };

  const resize = (): void => {
    stage.resize();
    applyPlateFrame();
    layoutRidges();
    // Keep the howdah and fixtures mapped to the resized stage.
    placeHowdah();
    placeFixture(teaSatchel, CARAVAN_ROAD_FIXTURES.teaSatchel);
    placeFixture(lanternFixture, CARAVAN_ROAD_FIXTURES.lantern);
    placeFixture(travelKettle, CARAVAN_ROAD_FIXTURES.kettle);
    travelKettleWorld.copy(travelKettle.position);
    placeCampsiteFixtures();

    // URL-bar and viewport changes must re-project every companion immediately;
    // otherwise their stored target coordinates drift away from the stage.
    for (const entry of avatars.values()) {
      const world = entryWorldPoint(entry);
      entry.targetX = world.x;
      entry.targetY = world.y;
      entry.targetZ = world.z;
      entry.group.position.set(world.x, world.y, world.z);
    }
    positionLanterns();
    if (avatars.size > 0 || lanternEntries.size > 0) updateTargets();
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
    setBiome(next) {
      biomeId = next;
      // The Campsite keeps the chosen road biome waiting for the next departure.
      if (sceneMode !== "on_the_road") return;
      loadPlate();
    },
    setSceneMode(next) {
      setSceneMode(next);
    },
    applyCaravan(next, nextSelfUserId) {
      applyCaravan(next, nextSelfUserId);
    },
    setLanterns(lanterns, litLanternId = null) {
      applyLanterns(lanterns, litLanternId);
    },
    rekindleLantern(lanternId) {
      rekindleLantern(lanternId);
    },
    lanternHitAt,
    updateSelfAppearance(style, avatarState, quietMode) {
      updateSelfAppearance(style, avatarState, quietMode);
    },
    setAtmosphere(atmosphere) {
      applyAtmosphere(atmosphere);
    },
    setKettleTier(tier) {
      kettleTier = tier;
      campsite.setKettleWarmth(tier);
    },
    pulseKettleBloom() {
      kettleBloom = 1;
      campsite.pulseKettleBloom();
    },
    pulseWarmth() {
      warmthLevel = 1;
    },
    pulseAmeen(resonanceTier) {
      const tier = Math.max(1, Math.min(4, Math.round(resonanceTier)));
      // The shared tier lifts warmth exactly like the Courtyard's bloom.
      warmthLevel = Math.max(warmthLevel, 0.52 + tier * 0.12);
    },
    memberAt,
    dispose() {
      running = false;
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      for (const userId of [...avatars.keys()]) removeAvatar(userId);
      for (const entry of lanternEntries.values()) {
        scene.remove(entry.mesh.group);
        entry.mesh.dispose();
      }
      lanternEntries.clear();
      for (const mote of dust) {
        scene.remove(mote.sprite);
        (mote.sprite.material as THREE.SpriteMaterial).dispose();
      }
      dust.length = 0;
      for (const ridge of ridgeLayers) {
        scene.remove(ridge.mesh);
        ridge.mesh.geometry.dispose();
        ridge.mesh.material.dispose();
        ridge.texture.dispose();
      }
      ridgeLayers.length = 0;
      scene.remove(travelKettle);
      travelKettleDispose();
      travelSteam.length = 0;
      for (const group of campsite.groups) scene.remove(group);
      campsite.dispose();
      scene.remove(warmth);
      (warmth.material as THREE.SpriteMaterial).dispose();
      for (const texture of plateTextures.values()) texture.dispose();
      plateTextures.clear();
      glowTexture.dispose();
      plateMaterial.dispose();
      skyMaterial.dispose();
      stage.dispose();
    },
  };
}
