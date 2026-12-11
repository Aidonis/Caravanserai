import * as THREE from "three";

export interface PlateMaterialOptions {
  cutY: number;
  cutFeather: number;
}

export interface PlateUniforms {
  uMap: { value: THREE.Texture | null };
  uReady: { value: number };
  uCutY: { value: number };
  uCutFeather: { value: number };
  /** Optional alpha-cutout skyline in plate UV space (bottom-origin). */
  uSkyline: { value: THREE.Vector2[] };
  uSkylineCount: { value: number };
  uShadowTint: { value: THREE.Color };
  uWarmTint: { value: THREE.Color };
  uOpacity: { value: number };
  uGradeLuma: { value: number };
  uGlowStrength: { value: number };
}

const vertexShader = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  in vec2 vUv;
  out vec4 fragColor;
  #define gl_FragColor fragColor

  uniform sampler2D uMap;
  uniform float uReady;
  uniform float uCutY;
  uniform float uCutFeather;
  #define SKYLINE_MAX 16
  uniform vec2 uSkyline[SKYLINE_MAX];
  uniform int uSkylineCount;
  uniform vec3 uShadowTint;
  uniform vec3 uWarmTint;
  uniform float uOpacity;
  uniform float uGradeLuma;
  uniform float uGlowStrength;

  void main() {
    vec4 texel = texture(uMap, vUv);
    vec3 base = texel.rgb;

    float luma = dot(base, vec3(0.2126, 0.7152, 0.0722));
    // Shadow-toe preserving grading: deep silhouette darks stay anchored around
    // 0.01-0.04 linear. Only midtones and upper fringes take the bounce tint, so
    // nights never wash out into grey haze.
    float toe = smoothstep(0.012, 0.3, luma);
    vec3 graded = mix(uShadowTint, base * uGradeLuma, toe);
    graded += uWarmTint * smoothstep(0.34, 0.92, luma) * (0.035 + 0.05 * uGlowStrength);

    // Alpha cutout: the painted sky is removed so the live GLSL3 sky shows
    // through, with a hairline feather for clean antialiasing. When a skyline
    // profile is supplied (On the Road), the cut follows the painted dunes or
    // palms instead of a flat horizon line.
    float cutBoundary = uCutY;
    if (uSkylineCount > 1) {
      cutBoundary = uSkyline[0].y;
      for (int i = 0; i < SKYLINE_MAX - 1; i++) {
        if (i + 1 >= uSkylineCount) break;
        vec2 a = uSkyline[i];
        vec2 b = uSkyline[i + 1];
        if (vUv.x >= a.x && vUv.x <= b.x) {
          float t = (vUv.x - a.x) / max(b.x - a.x, 0.0001);
          cutBoundary = mix(a.y, b.y, t);
          break;
        }
      }
    }
    float cut = 1.0 - smoothstep(cutBoundary - uCutFeather, cutBoundary + uCutFeather, vUv.y);
    float alpha = cut * uReady * uOpacity * step(0.001, texel.a);

    fragColor = vec4(graded, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createPlateMaterial(options: PlateMaterialOptions): THREE.ShaderMaterial {
  const uniforms: PlateUniforms = {
    uMap: { value: null },
    uReady: { value: 0 },
    uCutY: { value: options.cutY },
    uCutFeather: { value: options.cutFeather },
    uSkyline: {
      value: Array.from({ length: 16 }, () => new THREE.Vector2(0, 0)),
    },
    uSkylineCount: { value: 0 },
    uShadowTint: { value: new THREE.Color(0x120e1c) },
    uWarmTint: { value: new THREE.Color(0xffb066) },
    uOpacity: { value: 1 },
    uGradeLuma: { value: 1 },
    uGlowStrength: { value: 0 },
  };

  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: true,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
  });
}
