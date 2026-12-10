import * as THREE from "three";

export interface SkyUniforms {
  uResolution: { value: THREE.Vector2 };
  uTime: { value: number };
  uFrame: { value: number };
  uHorizonY: { value: number };
  uPanelHalf: { value: number };
  uZenithColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uSunPos: { value: THREE.Vector2 };
  uMoonPos: { value: THREE.Vector2 };
  uMoonVisible: { value: number };
  uMoonPhaseDir: { value: THREE.Vector3 };
  uMoonIllum: { value: number };
  uNightFactor: { value: number };
  uSuhoorGlow: { value: number };
  uIftarGlow: { value: number };
  uAmeenShimmer: { value: number };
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
  uniform float uFrame;
  uniform float uHorizonY;
  uniform float uPanelHalf;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec2 uSunPos;
  uniform vec2 uMoonPos;
  uniform float uMoonVisible;
  uniform vec3 uMoonPhaseDir;
  uniform float uMoonIllum;
  uniform float uNightFactor;
  uniform float uSuhoorGlow;
  uniform float uIftarGlow;
  uniform float uAmeenShimmer;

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
  vec3 sunDisk(vec3 rd, vec3 sunDir, float ar, float pa) {
    float ang = acos(clamp(dot(rd, sunDir), -1.0, 1.0));
    float edge = 1.0 - smoothstep(ar - pa, ar + pa, ang);
    float r = clamp(ang / ar, 0.0, 1.0);
    float mu = sqrt(max(1.0 - r * r, 0.0));
    return edge * pow(vec3(mu), vec3(0.397, 0.503, 0.652));
  }
  float lunarDiskLight(vec2 xy, vec3 ld) {
    float r2 = dot(xy, xy);
    if (r2 > 1.0) return 0.0;
    return max(dot(vec3(xy, sqrt(max(1.0 - r2, 0.0))), ld), 0.0);
  }
  float fillAA(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }
  vec3 ditherTPDF(vec2 fc, float frame) {
    vec2 r = hash22(floor(fc) + 7919.0 * mod(frame, 1024.0));
    return vec3((r.x + r.y - 1.0) / 255.0);
  }

  void main() {
    vec2 sUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 skyP = vec2((sUv.x - 0.5) * 2.0 * aspect, (sUv.y - uHorizonY) * 2.2);
    float y = clamp(skyP.y * 1.45, 0.0, 1.0);

    float moonNightLight = uMoonIllum * uMoonVisible * uNightFactor;
    vec3 col = mixOklab(
      uHorizonColor + vec3(0.026, 0.048, 0.088) * moonNightLight,
      uZenithColor + vec3(0.012, 0.024, 0.052) * moonNightLight,
      pow(y, 0.62)
    );

    vec3 rd = normalize(vec3(skyP.x * 0.85, max(skyP.y, -0.15), 1.4));
    vec3 sunDir = normalize(vec3(uSunPos.x * 0.85, uSunPos.y, 1.4));
    float sunAbove = smoothstep(-0.12, 0.06, uSunPos.y);
    float mu = max(dot(rd, sunDir), 0.0);
    vec3 sunTint = mix(vec3(1.0, 0.44, 0.16), vec3(1.0, 0.86, 0.62), smoothstep(0.0, 0.35, uSunPos.y));
    col += sunAbove * sunTint * (0.28 * pow(mu, 5.0) + 0.65 * pow(mu, 36.0));
    float pxAng = 2.0 / (max(uResolution.y, 1.0) * 1.4);
    col += sunAbove * sunDisk(rd, sunDir, 0.042, pxAng * 1.5)
      * mix(vec3(8.5, 3.0, 0.9), vec3(13.0, 11.5, 8.5), smoothstep(0.0, 0.35, uSunPos.y));

    float horBand = exp(-12.0 * y * y);
    float wideBand = exp(-3.2 * y * y);
    col += uSuhoorGlow * (vec3(0.42, 0.54, 0.96) * wideBand * 0.55 + vec3(1.15, 0.72, 0.48) * horBand * 0.95);
    float azimLobe = exp(-2.8 * (skyP.x - uSunPos.x * 0.7) * (skyP.x - uSunPos.x * 0.7));
    col += uIftarGlow * (vec3(1.55, 0.58, 0.18) * horBand * (0.75 + 0.85 * azimLobe) + vec3(0.95, 0.34, 0.22) * wideBand * 0.38);

    if (uNightFactor > 0.02 && skyP.y > -0.02) {
      vec2 starUv = skyP * 44.0;
      vec2 cell = floor(starUv);
      vec2 f = fract(starUv) - 0.5;
      float rnd = hash12(cell);
      if (rnd > 0.935) {
        vec2 jitter = (hash22(cell + 17.0) - 0.5) * 0.68;
        float dist = length(f - jitter);
        float twinkle = 0.65 + 0.35 * sin(uTime * (1.8 + rnd * 3.5) + rnd * 62.8);
        float starBright = smoothstep(0.11, 0.015, dist) * twinkle * smoothstep(0.02, 0.24, y);
        vec3 starTint = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.91, 0.76), hash12(cell + 91.0));
        col += starTint * starBright * uNightFactor * mix(1.0, 0.58, moonNightLight) * 1.45;
      }
    }

    if (uMoonVisible > 0.01 && skyP.y > -0.05) {
      float moonRadius = 0.068;
      vec2 moonLocal = (skyP - uMoonPos) / moonRadius;
      float diskMask = fillAA(length(moonLocal) - 1.0, 2.0 / (max(uResolution.y, 1.0) * moonRadius));
      float haloTight = exp(-2.5 * length(moonLocal)) * (0.06 + 0.20 * uMoonIllum);
      float haloWide = exp(-0.75 * length(moonLocal)) * (0.015 + 0.085 * uMoonIllum);
      col += vec3(0.58, 0.74, 1.0) * (haloTight + haloWide) * uMoonVisible * (0.35 + 0.65 * uNightFactor);
      if (diskMask > 0.001) {
        float lit = lunarDiskLight(moonLocal, uMoonPhaseDir);
        vec3 moonCol = vec3(1.0, 0.95, 0.85) * (lit * 2.2 + 0.035 * (0.3 + 0.7 * uNightFactor));
        col = mix(col, max(col * 0.15, moonCol), diskMask * clamp(lit * 1.6 + uNightFactor * 0.85, 0.0, 1.0) * uMoonVisible);
      }
    }

    col += uAmeenShimmer * vec3(1.0, 0.76, 0.36) * exp(-2.8 * (y - 0.3) * (y - 0.3)) * 0.42;

    // On wide desktop viewports the painted 9:16 panel sits in a dark room.
    float side = smoothstep(uPanelHalf - 0.02, uPanelHalf + 0.14, abs(sUv.x - 0.5));
    col = mix(col, mix(col, vec3(0.02, 0.015, 0.04), 0.82), side);

    fragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    fragColor.rgb += ditherTPDF(gl_FragCoord.xy, uFrame);
  }
`;

export function createSkyMaterial(): THREE.ShaderMaterial {
  const uniforms: SkyUniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uFrame: { value: 0 },
    uHorizonY: { value: 0.795 },
    uPanelHalf: { value: 1 },
    uZenithColor: { value: new THREE.Color(0x1a1438) },
    uHorizonColor: { value: new THREE.Color(0xa86b5c) },
    uSunPos: { value: new THREE.Vector2(0.2, 0.1) },
    uMoonPos: { value: new THREE.Vector2(-0.18, 0.24) },
    uMoonVisible: { value: 0.7 },
    uMoonPhaseDir: { value: new THREE.Vector3(0.6, 0.14, -0.78).normalize() },
    uMoonIllum: { value: 0.1 },
    uNightFactor: { value: 0.4 },
    uSuhoorGlow: { value: 0.0 },
    uIftarGlow: { value: 0.8 },
    uAmeenShimmer: { value: 0.0 },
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
