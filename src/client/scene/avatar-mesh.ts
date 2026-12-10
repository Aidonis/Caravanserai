import * as THREE from "three";

import { AVATAR_PALETTES } from "../../shared/constants";
import type { AvatarStyle } from "../../shared/types";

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

/**
 * A low-poly, faceted silhouette in the spirit of Journey: dark warm cloth with
 * a thin twilight rim, two softly glowing eyes, and modular headwear / garment /
 * scarf / palette pieces so anonymous visitors still feel personal.
 */
export function createAvatarMesh(style: AvatarStyle, isSelf: boolean): THREE.Group {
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

  const addPart = (mesh: THREE.Mesh, rim = true) => {
    group.add(mesh);
    if (!rim) return mesh;
    const shell = new THREE.Mesh(mesh.geometry, rimMaterial);
    shell.position.copy(mesh.position);
    shell.rotation.copy(mesh.rotation);
    shell.scale.copy(mesh.scale).multiplyScalar(1.055);
    shell.renderOrder = 1;
    group.add(shell);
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

  // Seated arms reaching toward the tea tray.
  for (const direction of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 1.05, 5), robe);
    arm.position.set(direction * 0.5, 2.35, 0.18);
    arm.rotation.z = direction * 0.34;
    addPart(arm);
  }

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), robe);
  head.position.y = 3.78;
  addPart(head);

  const headwear = new THREE.Group();
  switch (style.headwearId) {
    case 0:
      break;
    case 1: {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.62, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), robe);
      cap.position.y = 4.02;
      headwear.add(cap);
      break;
    }
    case 2: {
      const turban = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.13, 4, 8), scarf);
      turban.rotation.x = Math.PI / 2;
      turban.position.y = 4.06;
      headwear.add(turban);
      break;
    }
    case 3: {
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.68, 8, 5), robe);
      hood.scale.set(1, 1.08, 1);
      hood.position.y = 3.86;
      headwear.add(hood);
      break;
    }
    case 4: {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.4, 6), scarf);
      wrap.position.y = 3.98;
      headwear.add(wrap);
      break;
    }
    case 5: {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.58, 6), robe);
      cap.position.y = 4.2;
      headwear.add(cap);
      break;
    }
    case 6: {
      const circlet = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.04, 4, 12), trim);
      circlet.rotation.x = Math.PI / 2;
      circlet.position.y = 4.06;
      headwear.add(circlet);
      break;
    }
  }
  group.add(headwear);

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

  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xffddab, toneMapped: false });
  for (const direction of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 4), eyeMaterial);
    eye.position.set(direction * 0.2, 3.8, 0.53);
    group.add(eye);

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
    glow.position.set(direction * 0.2, 3.8, 0.58);
    group.add(glow);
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
  return group;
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