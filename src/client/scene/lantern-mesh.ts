import * as THREE from "three";

export interface DuaLanternMesh {
  group: THREE.Group;
  /** warmth 0..1 from the shared decay helper; rekindle is a brief shimmer. */
  setWarmth(warmth: number, rekindle?: number): void;
  dispose(): void;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * One small wrought-iron Dua Lantern used for the named Caravan lanterns. Its
 * glass warms from radiant to soft ember across the shared three-hour fade,
 * and a quiet re-kindling briefly lifts it again without a new Ameen Window.
 */
export function createDuaLanternMesh(glowTexture: THREE.Texture): DuaLanternMesh {
  const group = new THREE.Group();

  const iron = new THREE.MeshStandardMaterial({
    color: 0x241d18,
    roughness: 0.72,
    metalness: 0.45,
    flatShading: true,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0xb97a36,
    emissive: 0xff9c46,
    emissiveIntensity: 0.2,
    roughness: 0.4,
    metalness: 0.12,
    transparent: true,
    opacity: 0.62,
    flatShading: true,
  });

  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.8, 4), iron);
  chain.position.y = 1.45;
  group.add(chain);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.44, 6), iron);
  cap.position.y = 1.02;
  group.add(cap);

  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.38, 0.92, 6, 1, true), glass);
  cage.position.y = 0.36;
  group.add(cage);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.16, 6), iron);
  base.position.y = -0.16;
  group.add(base);

  for (const angle of [0, Math.PI / 3, (Math.PI * 2) / 3]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 4), iron);
    bar.position.set(Math.cos(angle) * 0.4, 0.36, Math.sin(angle) * 0.4);
    group.add(bar);
  }

  const glowMaterial = new THREE.SpriteMaterial({
    map: glowTexture,
    color: 0xffc478,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glow = new THREE.Sprite(glowMaterial);
  glow.position.y = 0.38;
  glow.scale.set(2.2, 2.2, 1);
  group.add(glow);

  const setWarmth = (warmth: number, rekindle = 0): void => {
    const warm = clamp01(warmth);
    const shimmer = clamp01(rekindle);
    glass.emissiveIntensity = 0.22 + warm * 2.4 + shimmer * 1.6;
    glass.opacity = 0.5 + warm * 0.42;
    glass.color.setRGB(0.52 + warm * 0.28, 0.34 + warm * 0.24, 0.16 + warm * 0.14);
    glowMaterial.opacity = 0.05 + warm * 0.62 + shimmer * 0.3;
    const size = 2 + warm * 1.5 + shimmer * 1.4;
    glow.scale.set(size, size, 1);
  };
  setWarmth(1);

  return {
    group,
    setWarmth,
    dispose() {
      group.traverse((object) => {
        if (object instanceof THREE.Mesh) object.geometry.dispose();
        if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) {
          const material = object.material;
          if (Array.isArray(material)) {
            for (const entry of material) entry.dispose();
          } else {
            material.dispose();
          }
        }
      });
    },
  };
}
