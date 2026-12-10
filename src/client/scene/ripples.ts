import * as THREE from "three";

/**
 * Golden warmth ripple for Pass Tea & Dates (Spec #22 §6 / ticket #28).
 *
 * A single pulse expands one soft ring across every open-front Majlis cluster,
 * foreground first, so crowded simultaneous taps still read as one calm swell.
 */
export const WARMTH_RIPPLE = {
  /** Seconds for one cluster's ring to expand and fade. */
  duration: 1.25,
  /** Seconds between neighbouring clusters so the wave travels around the Courtyard. */
  stagger: 0.08,
  /** Ring radius at birth, relative to the cluster radius. */
  startRadius: 0.35,
  /** Ring radius when it has fully faded, relative to the cluster radius. */
  endRadius: 1.85,
  maxOpacity: 0.68,
} as const;

export interface WarmthRippleFrame {
  active: boolean;
  /** 0 at birth, 1 at full fade. */
  progress: number;
  opacity: number;
  /** Multiplier applied to the cluster radius. */
  radiusScale: number;
}

/**
 * Pure per-cluster frame used by both the scene and its unit test.
 */
export function warmthRippleFrame(
  elapsed: number,
  startedAt: number,
  clusterIndex: number,
): WarmthRippleFrame {
  const local = (elapsed - startedAt - clusterIndex * WARMTH_RIPPLE.stagger) / WARMTH_RIPPLE.duration;
  if (local <= 0 || local >= 1) {
    return { active: false, progress: 0, opacity: 0, radiusScale: WARMTH_RIPPLE.startRadius };
  }
  return {
    active: true,
    progress: local,
    opacity: (1 - local) * WARMTH_RIPPLE.maxOpacity,
    radiusScale: WARMTH_RIPPLE.startRadius + local * (WARMTH_RIPPLE.endRadius - WARMTH_RIPPLE.startRadius),
  };
}

export interface WarmthRippleCluster {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface WarmthRipples {
  /** Begin a fresh space-wide ripple at the scene's current elapsed time. */
  trigger(elapsed: number): void;
  update(elapsed: number): void;
  dispose(): void;
}

/**
 * Six soft golden rings laid over the open-front Majlis floor. The camera faces
 * the scene, so each ring is a flattened ellipse in the same plane as the rugs.
 */
export function createWarmthRipples(
  parent: THREE.Object3D,
  clusters: readonly WarmthRippleCluster[],
): WarmthRipples {
  const group = new THREE.Group();
  group.name = "warmth-ripples";
  group.renderOrder = 5;

  const geometry = new THREE.RingGeometry(0.82, 1, 48);
  const rings = clusters.map((cluster, index) => {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffd68c,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cluster.x, cluster.y + cluster.radius * 0.16, cluster.z + 0.2);
    mesh.scale.set(cluster.radius, cluster.radius * 0.54, 1);
    mesh.visible = false;
    mesh.renderOrder = 6 + index;
    group.add(mesh);
    return { mesh, material, cluster };
  });

  parent.add(group);
  let startedAt = Number.NEGATIVE_INFINITY;

  return {
    trigger(elapsed) {
      startedAt = elapsed;
    },
    update(elapsed) {
      rings.forEach((ring, index) => {
        const frame = warmthRippleFrame(elapsed, startedAt, index);
        if (!frame.active) {
          if (ring.mesh.visible) ring.mesh.visible = false;
          return;
        }
        ring.mesh.visible = true;
        ring.mesh.scale.set(
          ring.cluster.radius * frame.radiusScale,
          ring.cluster.radius * frame.radiusScale * 0.54,
          1,
        );
        ring.material.opacity = frame.opacity;
      });
    },
    dispose() {
      geometry.dispose();
      for (const ring of rings) ring.material.dispose();
      group.removeFromParent();
    },
  };
}
