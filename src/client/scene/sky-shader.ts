import * as THREE from "three";

export interface SkyUniforms {
  uResolution: { value: THREE.Vector2 };
  uTime: { value: number };
  uNight: { value: number };
  uIftarGlow: { value: number };
  uSuhoorGlow: { value: number };
  uPanelHalf: { value: number };
  uZenith: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
}

const vertexShader = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  in vec2 vUv;
  out vec4 fragColor;
  #define gl_FragColor fragColor

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uNight;
  uniform float uIftarGlow;
  uniform float uSuhoorGlow;
  uniform float uPanelHalf;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;

  uint pcgHash(uint v) {
    uint s = v * 747796405u + 2891336453u;
    uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return (w >> 22u) ^ w;
  }
  float uintToUnit(uint h) { return float(h >> 8u) * (1.0 / 16777216.0); }
  float hash12(vec2 p) {
    uvec2 q = uvec2(ivec2(floor(p)));
    return uintToUnit(pcgHash(q.x + pcgHash(q.y)));
  }
  vec2 hash22(vec2 p) {
    uvec2 q = uvec2(ivec2(floor(p)));
    uint h1 = pcgHash(q.x + pcgHash(q.y));
    uint h2 = pcgHash(h1 ^ 0x9e3779b9u);
    return vec2(uintToUnit(h1), uintToUnit(h2));
  }

  vec3 linearSrgbToOklab(vec3 c) {
    vec3 lms = c * mat3(
      0.4122214708, 0.5363325363, 0.0514459929,
      0.2119034982, 0.6806995451, 0.1073969566,
      0.0883024619, 0.2817188376, 0.6299787005
    );
    lms = sign(lms) * pow(abs(lms), vec3(1.0 / 3.0));
    return lms * mat3(
      0.2104542553, 0.7936177850, -0.0040720468,
      1.9779984951, -2.4285922050, 0.4505937099,
      0.0259040371, 0.7827717662, -0.8086757660
    );
  }
  vec3 oklabToLinearSrgb(vec3 lab) {
    vec3 lms = lab * mat3(
      1.0, 0.3963377774, 0.2158037573,
      1.0, -0.1055613458, -0.0638541728,
      1.0, -0.0894841775, -1.2914855480
    );
    lms = lms * lms * lms;
    return lms * mat3(
      4.0767416621, -3.3077115913, 0.2309699292,
      -1.2684380046, 2.6097574011, -0.3413193965,
      -0.0041960863, -0.7034186147, 1.7076147010
    );
  }
  vec3 mixOklab(vec3 a, vec3 b, float t) {
    return max(oklabToLinearSrgb(mix(linearSrgbToOklab(a), linearSrgbToOklab(b), t)), 0.0);
  }
  float fillAA(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }
  vec3 ditherTPDF(vec2 fc, float frame) {
    vec2 r = hash22(floor(fc) + 7919.0 * mod(frame, 1024.0));
    return vec3((r.x + r.y - 1.0) / 255.0);
  }

  void main() {
    vec2 sUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    float aspect = uResolution.x / max(uResolution.y, 1.0);

    // Horizon sits where the painted plate begins (~80% up the viewport).
    vec2 skyP = vec2((sUv.x - 0.5) * 2.0 * aspect, (sUv.y - 0.795) * 2.2);
    float y = clamp(skyP.y * 1.55, 0.0, 1.0);

    vec3 col = mixOklab(uHorizon, uZenith, pow(y, 0.62));

    float horBand = exp(-11.0 * y * y);
    float wideBand = exp(-3.0 * y * y);
    col += uSuhoorGlow * (vec3(0.42, 0.54, 0.96) * wideBand * 0.5 + vec3(1.05, 0.66, 0.44) * horBand * 0.9);
    col += uIftarGlow * (vec3(1.35, 0.52, 0.18) * horBand * 0.85 + vec3(0.9, 0.32, 0.22) * wideBand * 0.34);

    if (skyP.y > -0.02) {
      vec2 starUv = skyP * 44.0;
      vec2 cell = floor(starUv);
      vec2 f = fract(starUv) - 0.5;
      float rnd = hash12(cell);
      if (rnd > 0.938) {
        vec2 jitter = (hash22(cell + 17.0) - 0.5) * 0.68;
        float dist = length(f - jitter);
        float twinkle = 0.65 + 0.35 * sin(uTime * (1.8 + rnd * 3.5) + rnd * 62.8);
        float starBright = smoothstep(0.11, 0.015, dist) * twinkle * smoothstep(0.02, 0.24, y);
        vec3 starTint = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.91, 0.76), hash12(cell + 91.0));
        col += starTint * starBright * uNight * 1.35;
      }
    }

    // A quiet crescent, matching the painted plate's Hijri moon.
    vec2 moonUv = (sUv - vec2(0.79, 0.885)) * vec2(aspect, 1.0);
    float moonR = 0.028;
    vec2 moonLocal = moonUv / moonR;
    float disk = fillAA(length(moonLocal) - 1.0, 2.0 / (max(uResolution.y, 1.0) * moonR));
    float cutter = fillAA(length(moonLocal - vec2(0.52, 0.14)) - 1.0, 2.0 / (max(uResolution.y, 1.0) * moonR));
    float crescent = clamp(disk - cutter, 0.0, 1.0);
    float halo = exp(-2.6 * length(moonLocal)) * 0.14;
    col += vec3(0.72, 0.82, 1.0) * halo * uNight;
    col = mix(col, vec3(1.0, 0.95, 0.84) * 2.4, crescent * uNight * 0.9);

    // On wide desktop viewports the painted 9:16 panel sits in a dark room.
    float side = smoothstep(uPanelHalf - 0.02, uPanelHalf + 0.14, abs(sUv.x - 0.5));
    col = mix(col, mix(col, vec3(0.02, 0.015, 0.04), 0.82), side);

    fragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    fragColor.rgb += ditherTPDF(gl_FragCoord.xy, floor(uTime * 60.0));
  }
`;

export function createSkyMaterial(): THREE.ShaderMaterial {
  const uniforms: SkyUniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uNight: { value: 0.92 },
    uIftarGlow: { value: 0.55 },
    uSuhoorGlow: { value: 0 },
    uPanelHalf: { value: 1 },
    uZenith: { value: new THREE.Color(0x1a1438) },
    uHorizon: { value: new THREE.Color(0xa86b5c) },
  };

  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });
}