import * as THREE from "three";

import type { AvatarState, AvatarStyle } from "../../shared/types";
import { AVATAR_NATURAL_HEIGHT } from "./avatar-mesh";

/**
 * Paper-cutout travelers, cut from the Traveller-Chibi sheet.
 *
 * assets/art/traveler-chibi-sheet.jpg holds one character in eight drawn poses:
 * four walk frames on the top row and four seated poses on the bottom.
 * scripts/slice-chibi-sheet.mjs keys the paper background away and packs those
 * poses into two atlases, standing every frame on a shared baseline at a shared
 * scale, so walking is a stepped filmstrip rather than a tweened billboard.
 *
 * A traveler is therefore a flat sheet with an ink outline, exactly like the
 * reference: no meshes, no lighting, no re-drawing.
 */

/**
 * Atlas cell geometry, produced by scripts/slice-chibi-sheet.mjs. If the sheet is
 * re-sliced at a different size, these numbers move with CELL_* in that script.
 */
const CELL_WIDTH = 256;
const CELL_HEIGHT = 340;
/** Row the sandals stand on inside a cell. */
const BASELINE = 326;
/** Vertical padding above the tallest frame, so the drawn height is known. */
const TOP_PAD = 14;
/** Height of the tallest frame in cell pixels; maps to AVATAR_NATURAL_HEIGHT. */
const CHARACTER_HEIGHT = BASELINE - TOP_PAD;

/** Poses baked into each atlas. */
export const AVATAR_SPRITE_FRAMES = 4;
/** Seconds for one four-frame stride. Paper reads best a touch quick. */
const STRIDE_SECONDS = 0.62;

const WALK_ATLAS = "/sprites/traveler-walk.png";
const SIT_ATLAS = "/sprites/traveler-sit.png";

// ---------- Atlas textures ----------

const atlasCache = new Map<string, THREE.Texture>();

function atlasTexture(url: string): THREE.Texture {
  const cached = atlasCache.get(url);
  if (cached) return cached;
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  // The cell margins are transparent, so mipmap bleed stays invisible.
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  atlasCache.set(url, texture);
  return texture;
}

/** Soft ground contact shadow shared by every paper traveler. */
let shadowTexture: THREE.CanvasTexture | null = null;

function getShadowTexture(): THREE.CanvasTexture {
  if (shadowTexture) return shadowTexture;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(42, 24, 14, 0.5)");
    gradient.addColorStop(0.5, "rgba(42, 24, 14, 0.22)");
    gradient.addColorStop(1, "rgba(42, 24, 14, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  shadowTexture = new THREE.CanvasTexture(canvas);
  shadowTexture.colorSpace = THREE.SRGBColorSpace;
  return shadowTexture;
}

/**
 * Quiet Mode halo as a thin moonlit ring. An additive blob would blow the cream
 * paper out to white against a bright plate, so this rings the sheet instead.
 */
let haloTexture: THREE.CanvasTexture | null = null;

function getHaloTexture(): THREE.CanvasTexture {
  if (haloTexture) return haloTexture;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.strokeStyle = "rgba(186, 214, 255, 0.9)";
    ctx.lineWidth = 3;
    ctx.shadowColor = "rgba(160, 196, 255, 0.85)";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 12, 0, Math.PI * 2);
    ctx.stroke();
  }
  haloTexture = new THREE.CanvasTexture(canvas);
  haloTexture.colorSpace = THREE.SRGBColorSpace;
  return haloTexture;
}

// ---------- Frame stepping ----------

/** Point one plane's UVs at a single cell of a four-wide atlas. */
function applyFrame(sheet: THREE.Mesh, frame: number): void {
  const uv = sheet.geometry.getAttribute("uv") as THREE.BufferAttribute;
  const width = 1 / AVATAR_SPRITE_FRAMES;
  const left = frame * width;
  const right = left + width;
  uv.setXY(0, left, 1);
  uv.setXY(1, right, 1);
  uv.setXY(2, left, 0);
  uv.setXY(3, right, 0);
  uv.needsUpdate = true;
}

// ---------- Scene-facing group ----------

export interface AvatarSpriteOptions {
  avatarState?: AvatarState;
  quietMode?: boolean;
}

/**
 * A drop-in replacement for createAvatarMesh: same name, origin at the sandals
 * and the same userData hooks the scene already reads (contact shadow, walk
 * phase). Resting companions hold their seated pose; everyone else steps
 * through the walk atlas.
 */
export function createAvatarSprite(
  style: AvatarStyle,
  isSelf: boolean,
  options: AvatarSpriteOptions = {},
): THREE.Group {
  const avatarState = options.avatarState ?? "travelling";
  const seated = avatarState === "resting";

  const height = (AVATAR_NATURAL_HEIGHT * CELL_HEIGHT) / CHARACTER_HEIGHT;
  const width = height * (CELL_WIDTH / CELL_HEIGHT);
  // Register the sandal line to the group origin so the scene's ground anchor,
  // label projection and lane offsets keep working untouched.
  const centerY =
    height / 2 - ((CELL_HEIGHT - BASELINE) * AVATAR_NATURAL_HEIGHT) / CHARACTER_HEIGHT;

  const group = new THREE.Group();
  group.name = "visitor-silhouette";

  const paper = new THREE.Group();
  paper.name = "paper-sheet";
  group.add(paper);

  const material = new THREE.MeshBasicMaterial({
    map: atlasTexture(seated ? SIT_ATLAS : WALK_ATLAS),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  sheet.position.y = centerY;
  paper.add(sheet);
  applyFrame(sheet, 0);

  const contactShadow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getShadowTexture(),
      color: 0x000000,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
  );
  contactShadow.scale.set(2.4, 0.6, 1);
  contactShadow.position.set(0, 0.06, -0.25);
  contactShadow.renderOrder = -1;
  group.add(contactShadow);

  let frameIndex = 0;
  const animate = (elapsed: number, walking: boolean): void => {
    // A seated traveler holds one drawn pose: cross-fading between sitting
    // poses would read as fidgeting rather than breathing.
    if (seated) return;
    // Standing around the hearth still shifts weight, just far slower than a
    // stride down the road.
    const seconds = walking ? STRIDE_SECONDS : STRIDE_SECONDS * 3;
    const phase = group.userData.walkPhase as number;
    const cycle = (elapsed / seconds + phase * 0.12) % 1;
    const next = Math.floor(cycle * AVATAR_SPRITE_FRAMES) % AVATAR_SPRITE_FRAMES;
    if (next === frameIndex) return;
    frameIndex = next;
    applyFrame(sheet, next);
    // Paper lands heavy and lifts light.
    const planted = next === 0 || next === 2;
    sheet.scale.set(planted ? 1.02 : 0.995, planted ? 0.985 : 1.012, 1);
  };

  /**
   * Yaw becomes a shallow card twist instead of a full rotation: a flat sheet
   * turned past a few degrees would read as a vanishing sliver.
   */
  const setFacing = (angle: number): void => {
    const mirrored = Math.cos(angle) < 0;
    paper.scale.x = mirrored ? -1 : 1;
    const twist = Math.max(-0.34, Math.min(0.34, angle * 0.12));
    paper.rotation.y = mirrored ? -twist : twist;
  };

  if (options.quietMode) {
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getHaloTexture(),
        color: 0xdce9ff,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    halo.scale.set(5.2, 5.2, 1);
    halo.position.set(0, 3.4, -0.1);
    halo.name = "quiet-halo";
    group.add(halo);
  }

  if (isSelf) group.userData.selfSheet = true;

  group.userData.style = style;
  group.userData.avatarState = avatarState;
  group.userData.quietMode = options.quietMode === true;
  group.userData.contactShadow = contactShadow;
  group.userData.animate = animate;
  group.userData.setFacing = setFacing;
  group.userData.walkPhase = 0;
  group.userData.paperSheet = paper;
  return group;
}

/** Drop the shared atlas textures, for a full scene teardown. */
export function disposeAvatarSpriteResources(): void {
  for (const texture of atlasCache.values()) texture.dispose();
  atlasCache.clear();
}