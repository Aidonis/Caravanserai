import * as THREE from "three";

import { kettleTierLevel, type KettleWarmthTier } from "../../shared/kettle";

/** One local unit keeps the hearth props legible beside an ~80 px silhouette. */
const CAMP_UNIT = 8;

interface EmberMote {
  sprite: THREE.Sprite;
  speed: number;
  phase: number;
  spread: number;
}

function clothMaterial(color: number, roughness = 0.9): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.04,
    flatShading: true,
    emissive: new THREE.Color(color).multiplyScalar(0.2),
    emissiveIntensity: 0.4,
  });
}

function brassMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xc9934e,
    roughness: 0.36,
    metalness: 0.7,
    emissive: 0x3a2410,
    emissiveIntensity: 0.6,
    flatShading: true,
  });
}

function ironMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x241d18,
    roughness: 0.72,
    metalness: 0.4,
    flatShading: true,
  });
}

function woodMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x5b3b27,
    roughness: 0.82,
    metalness: 0.06,
    flatShading: true,
  });
}

function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  scale: [number, number, number],
  position: [number, number, number],
): THREE.Mesh {
  const object = new THREE.Mesh(geometry, material);
  object.scale.set(scale[0], scale[1], scale[2]);
  object.position.set(position[0], position[1], position[2]);
  return object;
}

function glowSprite(
  texture: THREE.Texture,
  color: number,
  size: number,
  position: [number, number, number],
  opacity: number,
): THREE.Sprite {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  sprite.scale.set(size, size, 1);
  sprite.position.set(position[0], position[1], position[2]);
  return sprite;
}


/** A soft teardrop flame billboard: reads as fire under the orthographic camera. */
function makeFlameTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 192;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(
    width / 2,
    height * 0.82,
    2,
    width / 2,
    height * 0.66,
    height * 0.56,
  );
  gradient.addColorStop(0, "rgba(255, 246, 214, 1)");
  gradient.addColorStop(0.22, "rgba(255, 214, 130, 0.96)");
  gradient.addColorStop(0.5, "rgba(255, 150, 48, 0.8)");
  gradient.addColorStop(0.78, "rgba(255, 96, 16, 0.4)");
  gradient.addColorStop(1, "rgba(255, 70, 8, 0)");
  context.fillStyle = gradient;
  context.beginPath();
  context.moveTo(width / 2, 0);
  context.bezierCurveTo(width * 0.88, height * 0.42, width * 0.94, height * 0.78, width / 2, height);
  context.bezierCurveTo(width * 0.06, height * 0.78, width * 0.12, height * 0.42, width / 2, 0);
  context.closePath();
  context.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export interface CampsiteStaging {
  campfire: THREE.Group;
  kettle: THREE.Group;
  teaTray: THREE.Group;
  lanternRack: THREE.Group;
  tentNook: THREE.Group;
  /** Every fixture group, so the scene can place and toggle them together. */
  groups: readonly THREE.Group[];
  setKettleWarmth(tier: KettleWarmthTier): void;
  pulseKettleBloom(): void;
  update(elapsed: number, warmthLevel: number): void;
  dispose(): void;
}

/**
 * The hearth-centred Campsite staging: a central campfire, a simmering Welcome
 * Kettle tripod, a foreground Tea & Dates tray, a right-side Belongings Lantern
 * Rack, and the cushions of the left tent nook where Resting silhouettes settle.
 * The painted tent and clearing stay in the alpha-cutout plate beneath.
 */
export function createCampsiteStaging(glowTexture: THREE.Texture): CampsiteStaging {
  const embers: EmberMote[] = [];
  const steam: Array<{ sprite: THREE.Sprite; speed: number; phase: number; drift: number }> = [];
  let kettleWarmth = 0;
  let kettleBloom = 0;
  let lastElapsed = 0;

  // ---------- Central campfire ----------
  const campfire = new THREE.Group();
  campfire.name = "campsite-campfire";
  const log = woodMaterial();
  const flameTexture = makeFlameTexture();

  // The painted plate already carries the stone hearth ring and its ash bed,
  // so the 3D fire only stacks kindling inside it. A 3D stone loop would
  // collapse into a flat row of pebbles under the orthographic camera.

  for (const [index, angle] of [0.62, -0.62, 0.06].entries()) {
    const kindling = mesh(
      new THREE.CylinderGeometry(1, 1, 1, 5),
      log,
      [0.055 * CAMP_UNIT, 0.5 * CAMP_UNIT, 0.055 * CAMP_UNIT],
      [(index - 1) * 0.16 * CAMP_UNIT, 0.09 * CAMP_UNIT, 0],
    );
    kindling.rotation.z = angle;
    campfire.add(kindling);
  }

  const flame = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flameTexture,
      color: 0xffc06a,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  flame.scale.set(0.52 * CAMP_UNIT, 0.98 * CAMP_UNIT, 1);
  flame.position.set(0, 0.5 * CAMP_UNIT, 0.2);
  campfire.add(flame);

  const innerFlame = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flameTexture,
      color: 0xfff0c2,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  innerFlame.scale.set(0.3 * CAMP_UNIT, 0.62 * CAMP_UNIT, 1);
  innerFlame.position.set(0, 0.33 * CAMP_UNIT, 0.24);
  campfire.add(innerFlame);

  const fireGlow = glowSprite(glowTexture, 0xffa54e, 6.4 * CAMP_UNIT, [0, 0.46 * CAMP_UNIT, 0.4], 0.52);
  campfire.add(fireGlow);

  const fireLight = new THREE.PointLight(0xff9c40, 1.05, 40, 1.5);
  fireLight.position.set(0, 1.1 * CAMP_UNIT, 2.4);
  campfire.add(fireLight);

  for (let index = 0; index < 9; index++) {
    const sprite = glowSprite(
      glowTexture,
      0xffb15a,
      0.5 * CAMP_UNIT,
      [0, 0.4 * CAMP_UNIT, 0.2],
      0.42,
    );
    campfire.add(sprite);
    embers.push({
      sprite,
      speed: 0.12 + Math.random() * 0.2,
      phase: Math.random(),
      spread: (Math.random() - 0.5) * 0.5 * CAMP_UNIT,
    });
  }

  // ---------- Simmering Welcome Kettle tripod ----------
  const kettle = new THREE.Group();
  kettle.name = "campsite-kettle";
  const iron = ironMaterial();
  const brass = brassMaterial();

  const apex = new THREE.Vector3(0, 1.08 * CAMP_UNIT, 0);
  for (let index = 0; index < 3; index++) {
    const angle = (index / 3) * Math.PI * 2;
    const base = new THREE.Vector3(
      Math.cos(angle) * 0.34 * CAMP_UNIT,
      0,
      Math.sin(angle) * 0.34 * CAMP_UNIT,
    );
    const direction = new THREE.Vector3().subVectors(apex, base);
    const length = direction.length();
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035 * CAMP_UNIT, 0.035 * CAMP_UNIT, length, 5), iron);
    leg.position.copy(base).addScaledVector(direction, 0.5);
    leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    kettle.add(leg);
  }

  const pot = mesh(
    new THREE.SphereGeometry(1, 8, 6),
    brass,
    [0.26 * CAMP_UNIT, 0.24 * CAMP_UNIT, 0.26 * CAMP_UNIT],
    [0, 0.58 * CAMP_UNIT, 0],
  );
  kettle.add(pot);

  const lid = mesh(
    new THREE.ConeGeometry(1, 1, 6),
    brass,
    [0.16 * CAMP_UNIT, 0.1 * CAMP_UNIT, 0.16 * CAMP_UNIT],
    [0, 0.8 * CAMP_UNIT, 0],
  );
  kettle.add(lid);

  const spout = mesh(
    new THREE.ConeGeometry(1, 1, 6),
    brass,
    [0.06 * CAMP_UNIT, 0.2 * CAMP_UNIT, 0.06 * CAMP_UNIT],
    [0.28 * CAMP_UNIT, 0.68 * CAMP_UNIT, 0],
  );
  spout.rotation.z = -0.9;
  kettle.add(spout);

  const handle = mesh(
    new THREE.TorusGeometry(1, 0.18, 5, 10),
    iron,
    [0.18 * CAMP_UNIT, 0.18 * CAMP_UNIT, 0.03 * CAMP_UNIT],
    [0, 0.76 * CAMP_UNIT, 0],
  );
  handle.rotation.x = Math.PI / 2;
  kettle.add(handle);

  const kettleGlow = glowSprite(
    glowTexture,
    0xffc478,
    3.2 * CAMP_UNIT,
    [0, 0.58 * CAMP_UNIT, 0.4],
    0.38,
  );
  kettle.add(kettleGlow);

  const kettleEmberGlow = glowSprite(
    glowTexture,
    0xff9c46,
    2.4 * CAMP_UNIT,
    [0, 0.22 * CAMP_UNIT, 0.3],
    0.14,
  );
  kettle.add(kettleEmberGlow);

  const kettleLight = new THREE.PointLight(0xffa858, 0.8, 22, 1.6);
  kettleLight.position.set(0, 0.7 * CAMP_UNIT, 1.6);
  kettle.add(kettleLight);

  for (let index = 0; index < 4; index++) {
    const sprite = glowSprite(
      glowTexture,
      0xffe2b8,
      1.5 * CAMP_UNIT,
      [0, 0.9 * CAMP_UNIT, 0.3],
      0.3,
    );
    kettle.add(sprite);
    steam.push({
      sprite,
      speed: 0.24 + index * 0.05,
      phase: index / 4,
      drift: (index % 2 === 0 ? 1 : -1) * (0.1 + index * 0.03),
    });
  }

  // ---------- Foreground Tea & Dates tray ----------
  const teaTray = new THREE.Group();
  teaTray.name = "campsite-tea-tray";
  const rug = clothMaterial(0x7c3438, 0.94);
  const wood = woodMaterial();
  const floorRug = mesh(
    new THREE.BoxGeometry(1, 1, 1),
    rug,
    [0.95 * CAMP_UNIT, 0.06 * CAMP_UNIT, 0.58 * CAMP_UNIT],
    [0, 0.03 * CAMP_UNIT, 0],
  );
  teaTray.add(floorRug);

  const tray = mesh(
    new THREE.CylinderGeometry(1, 1, 1, 8),
    wood,
    [0.34 * CAMP_UNIT, 0.06 * CAMP_UNIT, 0.34 * CAMP_UNIT],
    [0, 0.1 * CAMP_UNIT, 0],
  );
  teaTray.add(tray);

  const teapot = mesh(
    new THREE.SphereGeometry(1, 7, 5),
    brass,
    [0.13 * CAMP_UNIT, 0.12 * CAMP_UNIT, 0.13 * CAMP_UNIT],
    [-0.12 * CAMP_UNIT, 0.24 * CAMP_UNIT, 0],
  );
  teaTray.add(teapot);

  for (let index = 0; index < 3; index++) {
    const cup = mesh(
      new THREE.CylinderGeometry(1, 1, 1, 6),
      brass,
      [0.05 * CAMP_UNIT, 0.05 * CAMP_UNIT, 0.05 * CAMP_UNIT],
      [(0.02 + index * 0.11) * CAMP_UNIT, 0.2 * CAMP_UNIT, 0],
    );
    teaTray.add(cup);
  }

  const dateMaterial = clothMaterial(0x6b3a24, 0.95);
  for (let index = 0; index < 4; index++) {
    const date = mesh(
      new THREE.SphereGeometry(1, 5, 4),
      dateMaterial,
      [0.035 * CAMP_UNIT, 0.025 * CAMP_UNIT, 0.035 * CAMP_UNIT],
      [(-0.1 + index * 0.06) * CAMP_UNIT, 0.15 * CAMP_UNIT, 0.12 * CAMP_UNIT],
    );
    teaTray.add(date);
  }

  const trayGlow = glowSprite(
    glowTexture,
    0xffc478,
    2.4 * CAMP_UNIT,
    [0, 0.28 * CAMP_UNIT, 0.2],
    0.24,
  );
  teaTray.add(trayGlow);

  // ---------- Right-side Belongings Lantern Rack ----------
  const lanternRack = new THREE.Group();
  lanternRack.name = "campsite-lantern-rack";
  const rackWood = woodMaterial();
  const basketMaterial = clothMaterial(0x7c3438, 0.94);
  for (const dx of [-0.34, 0.34]) {
    const post = mesh(
      new THREE.CylinderGeometry(1, 1, 1, 5),
      rackWood,
      [0.05 * CAMP_UNIT, 1.0 * CAMP_UNIT, 0.05 * CAMP_UNIT],
      [dx * CAMP_UNIT, 0.5 * CAMP_UNIT, 0],
    );
    lanternRack.add(post);
  }
  [0.32, 0.62, 0.92].forEach((height, index) => {
    const shelf = mesh(
      new THREE.BoxGeometry(1, 1, 1),
      rackWood,
      [0.78 * CAMP_UNIT, 0.04 * CAMP_UNIT, 0.32 * CAMP_UNIT],
      [0, height * CAMP_UNIT, 0],
    );
    lanternRack.add(shelf);
    const basket = mesh(
      new THREE.BoxGeometry(1, 1, 1),
      basketMaterial,
      [0.24 * CAMP_UNIT, 0.14 * CAMP_UNIT, 0.2 * CAMP_UNIT],
      [(index % 2 === 0 ? -0.15 : 0.15) * CAMP_UNIT, (height + 0.1) * CAMP_UNIT, 0],
    );
    lanternRack.add(basket);
  });

  const lanternGlass = new THREE.MeshStandardMaterial({
    color: 0x6a4a26,
    emissive: 0xff9c46,
    emissiveIntensity: 2.2,
    roughness: 0.35,
    metalness: 0.15,
    transparent: true,
    opacity: 0.86,
  });
  const rackChain = mesh(
    new THREE.CylinderGeometry(1, 1, 1, 4),
    iron,
    [0.02 * CAMP_UNIT, 0.3 * CAMP_UNIT, 0.02 * CAMP_UNIT],
    [0, 1.36 * CAMP_UNIT, 0],
  );
  lanternRack.add(rackChain);
  const rackLantern = mesh(
    new THREE.CylinderGeometry(1, 1, 1, 6),
    lanternGlass,
    [0.15 * CAMP_UNIT, 0.3 * CAMP_UNIT, 0.15 * CAMP_UNIT],
    [0, 1.12 * CAMP_UNIT, 0],
  );
  lanternRack.add(rackLantern);
  const rackBase = mesh(
    new THREE.CylinderGeometry(1, 1, 1, 6),
    iron,
    [0.14 * CAMP_UNIT, 0.05 * CAMP_UNIT, 0.14 * CAMP_UNIT],
    [0, 0.95 * CAMP_UNIT, 0],
  );
  lanternRack.add(rackBase);
  const rackCap = mesh(
    new THREE.ConeGeometry(1, 1, 6),
    iron,
    [0.18 * CAMP_UNIT, 0.14 * CAMP_UNIT, 0.18 * CAMP_UNIT],
    [0, 1.32 * CAMP_UNIT, 0],
  );
  lanternRack.add(rackCap);
  const rackGlow = glowSprite(
    glowTexture,
    0xffc478,
    4.6 * CAMP_UNIT,
    [0, 1.12 * CAMP_UNIT, 0.4],
    0.5,
  );
  lanternRack.add(rackGlow);

  // ---------- Left tent nook cushions ----------
  const tentNook = new THREE.Group();
  tentNook.name = "campsite-tent-nook";
  const cushionMaterial = clothMaterial(0x8a4a34, 0.92);
  const blanketMaterial = clothMaterial(0x4c3558, 0.94);
  const cushion = mesh(
    new THREE.BoxGeometry(1, 1, 1),
    cushionMaterial,
    [0.62 * CAMP_UNIT, 0.2 * CAMP_UNIT, 0.5 * CAMP_UNIT],
    [0, 0.12 * CAMP_UNIT, 0],
  );
  cushion.rotation.y = 0.12;
  tentNook.add(cushion);
  const bolster = mesh(
    new THREE.BoxGeometry(1, 1, 1),
    cushionMaterial,
    [0.4 * CAMP_UNIT, 0.16 * CAMP_UNIT, 0.26 * CAMP_UNIT],
    [0.12 * CAMP_UNIT, 0.28 * CAMP_UNIT, 0.02 * CAMP_UNIT],
  );
  bolster.rotation.y = -0.24;
  tentNook.add(bolster);
  const backCushion = mesh(
    new THREE.BoxGeometry(1, 1, 1),
    cushionMaterial,
    [0.5 * CAMP_UNIT, 0.24 * CAMP_UNIT, 0.16 * CAMP_UNIT],
    [0, 0.28 * CAMP_UNIT, -0.22 * CAMP_UNIT],
  );
  backCushion.rotation.x = -0.24;
  tentNook.add(backCushion);
  const blanket = mesh(
    new THREE.BoxGeometry(1, 1, 1),
    blanketMaterial,
    [0.34 * CAMP_UNIT, 0.06 * CAMP_UNIT, 0.42 * CAMP_UNIT],
    [0.5 * CAMP_UNIT, 0.04 * CAMP_UNIT, 0.05 * CAMP_UNIT],
  );
  blanket.rotation.y = 0.2;
  tentNook.add(blanket);
  const nookGlow = glowSprite(
    glowTexture,
    0xffb070,
    2.2 * CAMP_UNIT,
    [0, 0.4 * CAMP_UNIT, 0.2],
    0.18,
  );
  tentNook.add(nookGlow);

  // The staging is authored in compact local units; these scales let the
  // live props sit legibly inside the painted clearing without swallowing the
  // companions seated around them.
  campfire.scale.setScalar(1.15);
  kettle.scale.setScalar(1);
  teaTray.scale.setScalar(1.02);
  lanternRack.scale.setScalar(1);
  tentNook.scale.setScalar(0.95);

  const groups = [campfire, kettle, teaTray, lanternRack, tentNook] as const;

  return {
    campfire,
    kettle,
    teaTray,
    lanternRack,
    tentNook,
    groups,
    setKettleWarmth(tier) {
      kettleWarmth = kettleTierLevel(tier);
    },
    pulseKettleBloom() {
      kettleBloom = 1;
    },
    update(elapsed, warmthLevel) {
      const dt = Math.min(0.1, Math.max(0, elapsed - lastElapsed));
      lastElapsed = elapsed;
      kettleBloom = Math.max(0, kettleBloom - dt * 1.2);
      const flicker = Math.sin(elapsed * 9.2) * 0.5 + Math.sin(elapsed * 5.7) * 0.5;
      flame.scale.y = 0.98 * CAMP_UNIT * (0.93 + flicker * 0.12);
      flame.scale.x = 0.52 * CAMP_UNIT * (0.96 + flicker * 0.05);
      innerFlame.scale.y = 0.62 * CAMP_UNIT * (0.9 + flicker * 0.16);
      (flame.material as THREE.SpriteMaterial).opacity = 0.86 + flicker * 0.1;
      (innerFlame.material as THREE.SpriteMaterial).opacity = 0.9 + flicker * 0.08;
      fireLight.intensity = 1 + flicker * 0.25 + warmthLevel * 1.1;
      (fireGlow.material as THREE.SpriteMaterial).opacity =
        0.4 + flicker * 0.08 + warmthLevel * 0.25;

      for (const mote of embers) {
        const t = (elapsed * mote.speed + mote.phase) % 1;
        mote.sprite.position.y = (0.4 + t * 1.9) * CAMP_UNIT;
        mote.sprite.position.x = mote.spread * (0.5 + t * 0.7) + Math.sin(elapsed * 2.1 + mote.phase * 9) * 0.4;
        (mote.sprite.material as THREE.SpriteMaterial).opacity = (1 - t) * 0.45;
      }

      // A single wisp becomes rising curls and then braided steam as the
      // kettle warms; a fresh pour blooms every wisp at once.
      const activeWisps =
        kettleBloom > 0.02 ? 4 : kettleWarmth === 2 ? 3 : kettleWarmth >= 3 ? 4 : 1;
      const steamStrength = 0.16 + kettleWarmth * 0.11 + kettleBloom * 0.48;
      for (const [index, wisp] of steam.entries()) {
        const t = (elapsed * wisp.speed + wisp.phase) % 1;
        wisp.sprite.visible = index < activeWisps;
        wisp.sprite.position.y = (0.92 + t * 0.85) * CAMP_UNIT;
        wisp.sprite.position.x =
          Math.sin(elapsed * 1.7 + wisp.phase * 8) * 0.18 * CAMP_UNIT + wisp.drift * t * CAMP_UNIT;
        wisp.sprite.scale.setScalar((1.2 + kettleWarmth * 0.18 + kettleBloom * 0.55) * CAMP_UNIT);
        (wisp.sprite.material as THREE.SpriteMaterial).opacity =
          Math.sin(t * Math.PI) * steamStrength;
      }

      (kettleGlow.material as THREE.SpriteMaterial).opacity =
        0.26 + kettleWarmth * 0.09 + kettleBloom * 0.34 + Math.sin(elapsed * 2.4) * 0.03;
      (kettleEmberGlow.material as THREE.SpriteMaterial).opacity =
        0.1 + kettleWarmth * 0.08 + kettleBloom * 0.3;
      kettleLight.intensity = 0.7 + kettleWarmth * 0.3 + kettleBloom * 0.95;

      lanternGlass.emissiveIntensity = 2 + Math.sin(elapsed * 2.1) * 0.22 + warmthLevel * 1;
      (rackGlow.material as THREE.SpriteMaterial).opacity =
        0.34 + Math.sin(elapsed * 2.3) * 0.06 + warmthLevel * 0.3;
      (trayGlow.material as THREE.SpriteMaterial).opacity = 0.2 + warmthLevel * 0.2;
      (nookGlow.material as THREE.SpriteMaterial).opacity = 0.16 + warmthLevel * 0.16;
    },
    dispose() {
      for (const group of groups) {
        group.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.geometry.dispose();
          }
          if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) {
            const material = object.material;
            if (Array.isArray(material)) {
              for (const entry of material) entry.dispose();
            } else if (material) {
              material.dispose();
            }
          }
        });
      }
      flameTexture.dispose();
      embers.length = 0;
      steam.length = 0;
    },
  };
}
