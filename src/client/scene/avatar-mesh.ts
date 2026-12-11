import * as THREE from "three";

import { AVATAR_PALETTES } from "../../shared/constants";
import type { AvatarState, AvatarStyle } from "../../shared/types";

export const AVATAR_NATURAL_HEIGHT = 4.2;

function clothMaterial(color: THREE.ColorRepresentation, roughness = 0.86): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.05,
    flatShading: true,
    emissive: new THREE.Color(color).multiplyScalar(0.32),
    emissiveIntensity: 0.7,
  });
}

function createGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255, 232, 190, 0.95)");
  gradient.addColorStop(0.35, "rgba(255, 190, 118, 0.48)");
  gradient.addColorStop(1, "rgba(255, 150, 70, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

let glowTexture: THREE.CanvasTexture | null = null;

function getGlowTexture(): THREE.CanvasTexture {
  if (!glowTexture) glowTexture = createGlowTexture();
  return glowTexture;
}

function createShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(0, 0, 0, 0.62)");
  gradient.addColorStop(0.55, "rgba(0, 0, 0, 0.24)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

let shadowTexture: THREE.CanvasTexture | null = null;

function getShadowTexture(): THREE.CanvasTexture {
  if (!shadowTexture) shadowTexture = createShadowTexture();
  return shadowTexture;
}

export interface AvatarAtmosphereTint {
  rimColor: THREE.Color;
  rimIntensity: number;
  ambientColor: THREE.Color;
  ambientIntensity: number;
}

/**
 * Prayer-tinted Fresnel rim + restrained Badr lunar fill for one silhouette.
 * The rim shell sits on each mesh (see addPart) so posed limbs stay separated
 * from the glowing sky without a detached outline.
 */
export function setAvatarAtmosphere(group: THREE.Group, tint: AvatarAtmosphereTint): void {
  const rimMaterials = group.userData.rimMaterials as THREE.MeshBasicMaterial[] | undefined;
  if (rimMaterials) {
    for (const material of rimMaterials) {
      material.color.copy(tint.rimColor);
      material.opacity = Math.max(0.08, Math.min(0.72, 0.12 + tint.rimIntensity * 0.42));
    }
  }

  const fill = group.userData.ambientFill as THREE.MeshBasicMaterial | undefined;
  if (fill) {
    fill.color.copy(tint.ambientColor);
    fill.opacity = Math.max(0.02, Math.min(0.2, tint.ambientIntensity * 0.1));
  }

  const shadow = group.userData.contactShadow as THREE.Sprite | undefined;
  if (shadow) {
    (shadow.material as THREE.SpriteMaterial).opacity = 0.26 + Math.min(0.22, tint.ambientIntensity * 0.16);
  }
}

export interface AvatarMeshOptions {
  avatarState?: AvatarState;
  quietMode?: boolean;
}

/**
 * A low-poly, faceted silhouette in the spirit of Journey: dark warm cloth with
 * a thin twilight rim, two softly glowing eyes, and modular headwear / garment /
 * scarf / palette pieces so anonymous visitors still feel personal. Each Avatar
 * State adds a distinct readable pose, while Quiet Mode wraps the silhouette in
 * a serene moonlit halo.
 */
export function createAvatarMesh(
  style: AvatarStyle,
  isSelf: boolean,
  options: AvatarMeshOptions = {},
): THREE.Group {
  const avatarState = options.avatarState ?? "travelling";
  const quietMode = options.quietMode === true;
  const palette = AVATAR_PALETTES[style.paletteId] ?? AVATAR_PALETTES[0];
  const robe = clothMaterial(palette.robe);
  const scarf = clothMaterial(palette.scarf, 0.92);
  const trim = new THREE.MeshStandardMaterial({
    color: palette.trim,
    roughness: 0.4,
    metalness: 0.55,
    emissive: new THREE.Color(palette.trim).multiplyScalar(0.5),
    emissiveIntensity: 1.2,
    flatShading: true,
  });

  const group = new THREE.Group();
  group.name = "visitor-silhouette";

  const rimMaterial = new THREE.MeshBasicMaterial({
    color: 0xf0a866,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const rimMaterials: THREE.MeshBasicMaterial[] = [rimMaterial];

  const addPart = (mesh: THREE.Mesh, rim = true) => {
    group.add(mesh);
    if (!rim) return mesh;
    // The rim shell rides on the mesh itself so state poses never leave a
    // detached glimmer behind when a limb or the torso moves.
    const shell = new THREE.Mesh(mesh.geometry, rimMaterial);
    shell.scale.setScalar(1.055);
    shell.renderOrder = 1;
    shell.raycast = () => {};
    mesh.add(shell);
    return mesh;
  };

  const bodyGeometry =
    style.garmentId === 0
      ? new THREE.ConeGeometry(0.72, 3.4, 6)
      : style.garmentId === 1
        ? new THREE.ConeGeometry(0.86, 3.25, 7)
        : style.garmentId === 2
          ? new THREE.CylinderGeometry(0.46, 0.68, 3.25, 6)
          : new THREE.ConeGeometry(0.62, 3.55, 5);
  const body = new THREE.Mesh(bodyGeometry, robe);
  body.position.y = 1.72;
  addPart(body);

  const shoulders = new THREE.Mesh(new THREE.OctahedronGeometry(0.66, 0), robe);
  shoulders.scale.set(1.14, 0.4, 0.8);
  shoulders.position.y = 3.02;
  addPart(shoulders);

  // Seated arms reaching toward the tea tray; posed per Avatar State below.
  const arms: Array<{ mesh: THREE.Mesh; direction: number }> = [];
  for (const direction of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 1.05, 5), robe);
    arm.position.set(direction * 0.5, 2.35, 0.18);
    arm.rotation.z = direction * 0.34;
    addPart(arm);
    arms.push({ mesh: arm, direction });
  }

  // Head and everything that rides on it move together for state poses.
  const headGroup = new THREE.Group();
  headGroup.position.y = 3.78;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), robe);
  headGroup.add(head);

  const headwear = new THREE.Group();
  switch (style.headwearId) {
    case 0:
      break;
    case 1: {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.62, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), robe);
      cap.position.y = 0.24;
      headwear.add(cap);
      break;
    }
    case 2: {
      const turban = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.13, 4, 8), scarf);
      turban.rotation.x = Math.PI / 2;
      turban.position.y = 0.28;
      headwear.add(turban);
      break;
    }
    case 3: {
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.68, 8, 5), robe);
      hood.scale.set(1, 1.08, 1);
      hood.position.y = 0.08;
      headwear.add(hood);
      break;
    }
    case 4: {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.4, 6), scarf);
      wrap.position.y = 0.2;
      headwear.add(wrap);
      break;
    }
    case 5: {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.58, 6), robe);
      cap.position.y = 0.42;
      headwear.add(cap);
      break;
    }
    case 6: {
      const circlet = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.04, 4, 12), trim);
      circlet.rotation.x = Math.PI / 2;
      circlet.position.y = 0.28;
      headwear.add(circlet);
      break;
    }
  }
  headGroup.add(headwear);

  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xffddab, toneMapped: false });
  for (const direction of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 4), eyeMaterial);
    eye.position.set(direction * 0.2, 0.02, 0.53);
    headGroup.add(eye);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: 0xffc078,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    glow.scale.setScalar(0.3);
    glow.position.set(direction * 0.2, 0.02, 0.58);
    headGroup.add(glow);
  }
  group.add(headGroup);

  if (style.scarfId === 1) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.09, 4, 8), scarf);
    band.rotation.x = Math.PI / 2;
    band.position.y = 3.24;
    addPart(band);
  } else if (style.scarfId === 2) {
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 0.5), trim);
    sash.position.set(0, 2.55, 0.28);
    sash.rotation.z = 0.32;
    addPart(sash);
  } else if (style.scarfId === 3) {
    const drape = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.5, 0.32), scarf);
    drape.position.set(0.46, 2.6, 0.2);
    drape.rotation.z = 0.48;
    addPart(drape);
  }

  applyStatePose({ avatarState, body, shoulders, arms, headGroup, trim, scarf, addPart });

  // Subtle contact shadow keeps every faceted silhouette anchored to the plate
  // without a full shadow-map pass on mobile GPUs.
  const contactShadow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getShadowTexture(),
      color: 0x000000,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      depthTest: true,
    }),
  );
  contactShadow.scale.set(2.3, 0.72, 1);
  contactShadow.position.set(0, 0.06, -0.25);
  contactShadow.renderOrder = -1;
  group.add(contactShadow);

  const ambientFill = new THREE.MeshBasicMaterial({
    color: 0x3a4a72,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const fillShell = new THREE.Mesh(bodyGeometry, ambientFill);
  fillShell.scale.setScalar(1.02);
  fillShell.raycast = () => {};
  body.add(fillShell);

  group.userData.rimMaterials = rimMaterials;
  group.userData.ambientFill = ambientFill;
  group.userData.contactShadow = contactShadow;

  if (quietMode) {
    const halo = new THREE.Group();
    halo.name = "quiet-halo";
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.03, 4, 24),
      new THREE.MeshBasicMaterial({
        color: 0xbfd8ff,
        transparent: true,
        opacity: 0.9,
        toneMapped: false,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 4.52;
    halo.add(ring);

    const moonGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: 0x9fc6ff,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    moonGlow.scale.setScalar(2.4);
    moonGlow.position.y = 4.62;
    halo.add(moonGlow);
    group.add(halo);
  }

  if (isSelf) {
    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: 0xffc47e,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    aura.scale.set(2.4, 0.9, 1);
    aura.position.set(0, 0.12, 0.4);
    aura.name = "self-aura";
    group.add(aura);
  }

  group.userData.style = style;
  group.userData.avatarState = avatarState;
  group.userData.quietMode = quietMode;
  return group;
}

interface StatePoseInput {
  avatarState: AvatarState;
  body: THREE.Mesh;
  shoulders: THREE.Mesh;
  arms: Array<{ mesh: THREE.Mesh; direction: number }>;
  headGroup: THREE.Group;
  trim: THREE.MeshStandardMaterial;
  scarf: THREE.MeshStandardMaterial;
  addPart(mesh: THREE.Mesh, rim?: boolean): THREE.Mesh;
}

/** Distinct readable silhouettes for all six zero-guilt Avatar States. */
function applyStatePose(input: StatePoseInput): void {
  const { avatarState, body, shoulders, arms, headGroup, trim, scarf, addPart } = input;

  switch (avatarState) {
    case "resting": {
      body.position.y = 1.46;
      body.scale.y = 0.82;
      shoulders.position.y = 2.66;
      headGroup.position.y = 3.28;
      headGroup.rotation.x = -0.12;
      for (const { mesh, direction } of arms) {
        mesh.position.y = 2.02;
        mesh.position.z = 0.32;
        mesh.rotation.z = direction * 0.9;
      }
      const cushion = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.2, 0.3, 8), scarf);
      cushion.position.set(0, 0.16, 0.5);
      cushion.scale.set(1.25, 1, 0.95);
      addPart(cushion);
      break;
    }
    case "reading": {
      headGroup.rotation.x = 0.22;
      headGroup.position.y = 3.68;
      for (const { mesh, direction } of arms) {
        mesh.position.set(direction * 0.36, 2.62, 0.48);
        mesh.rotation.x = -0.72;
        mesh.rotation.z = direction * 0.08;
      }
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.08, 0.56), trim);
      book.position.set(0, 2.86, 0.72);
      book.rotation.x = 0.36;
      addPart(book);
      break;
    }
    case "reflecting": {
      headGroup.position.y = 3.66;
      headGroup.rotation.x = 0.2;
      for (const { mesh, direction } of arms) {
        mesh.position.set(direction * 0.22, 2.55, 0.36);
        mesh.rotation.z = direction * 0.06;
        mesh.rotation.x = -0.46;
      }
      break;
    }
    case "cooking": {
      body.rotation.x = 0.08;
      headGroup.position.y = 3.74;
      headGroup.rotation.x = 0.12;
      for (const { mesh, direction } of arms) {
        mesh.position.set(direction * 0.42, 2.38, 0.48);
        mesh.rotation.x = -0.62;
        mesh.rotation.z = direction * 0.2;
      }
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.24, 6), trim);
      cup.position.set(0.28, 2.54, 0.78);
      addPart(cup);
      break;
    }
    case "working": {
      headGroup.position.y = 3.7;
      headGroup.rotation.x = 0.16;
      for (const { mesh, direction } of arms) {
        mesh.position.set(direction * 0.34, 2.58, 0.34);
        mesh.rotation.z = direction * 0.2;
        mesh.rotation.x = -0.5;
      }
      const scroll = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.46), trim);
      scroll.position.set(0, 2.92, 0.66);
      scroll.rotation.x = 0.42;
      addPart(scroll);
      break;
    }
    case "travelling":
    default:
      break;
  }
}

export function disposeAvatar(group: THREE.Group): void {
  group.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) {
      object.geometry?.dispose?.();
      const material = object.material;
      if (Array.isArray(material)) {
        for (const entry of material) entry.dispose();
      } else if (material) {
        material.dispose();
      }
    }
  });
}
