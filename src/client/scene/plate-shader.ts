import * as THREE from "three";

export interface PlateMaterialOptions {
  cutY: number;
  cutFeather: number;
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
  uniform vec3 uShadowTint;
  uniform vec3 uWarmTint;
  uniform float uOpacity;

  void main() {
    vec4 texel = texture(uMap, vUv);
    vec3 base = texel.rgb;

    float luma = dot(base, vec3(0.2126, 0.7152, 0.0722));
    // Preserve the shadow toe: deep silhouette blacks stay anchored near 0.02.
    vec3 graded = mix(uShadowTint * luma, base, smoothstep(0.02, 0.3, luma));
    graded += uWarmTint * smoothstep(0.35, 0.95, luma) * 0.05;

    float cut = 1.0 - smoothstep(uCutY - uCutFeather, uCutY + uCutFeather, vUv.y);
    float alpha = cut * uReady * uOpacity;

    fragColor = vec4(graded, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createPlateMaterial(options: PlateMaterialOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: true,
    uniforms: {
      uMap: { value: null },
      uReady: { value: 0 },
      uCutY: { value: options.cutY },
      uCutFeather: { value: options.cutFeather },
      uShadowTint: { value: new THREE.Color(0x120e1c) },
      uWarmTint: { value: new THREE.Color(0xffb066) },
      uOpacity: { value: 1 },
    },
  });
}