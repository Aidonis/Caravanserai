# Time-of-Day Lighting & Color Grading Without Haze in Three.js

> **Research Ticket:** [Research: Time-of-day lighting & color grading without haze in Three.js](https://github.com/Aidonis/Caravanserai/issues/9)  
> **Pipeline Context:** Three.js (`OrthographicCamera`), 2.5D hybrid (3D low-poly silhouette characters over 2D Abstract & Silhouettes plates), continuous 5-prayer cycle (Fajr, Dhuhr, Asr, Maghrib, Isha), real Hijri lunar phase, and Suhoor Glow (`-90m/+15m` Fajr) & Iftar Glow (`-60m/+45m` Maghrib) across 3 scenes (**On the Road**, **Campsite**, **Station Courtyard**).

---

## Executive Recommendation

**Adopt Approach 2 (Hybrid): Procedural GLSL Sky Backdrop + Alpha-Cutout Foreground/Midground Silhouette Plates + Uniform-Driven Rim/Shadow-Toe Grading — rendered in a single forward WebGL2 pass (no `EffectComposer`).**

- **Why this wins for BuildGood:** Separating the sky into a lightweight `THREE.ShaderMaterial` quad behind transparent cutout silhouette plates eliminates haze at the architectural level. Foreground arches, dunes, tents, and 3D characters retain crisp, deep charcoal/indigo blacks while the sky behind them transitions freely through all 5 prayer palettes in perceptual Oklab space (`mixOklab`).
- **How it directly serves Ticket #10 (Courtyard Majlis & 5-prayer atmosphere):**
  - **Continuous 5-prayer cycle:** Driven by a single normalized solar-elevation / prayer-phase uniform set updated on the CPU, interpolating zenith, horizon, glow, and bounce colors without texture swaps.
  - **Real Hijri lunar phase:** Rendered analytically in the sky shader via `lunarDiskLight(xy, lightDirection)` (Lambertian projected hemisphere from `.agents/skills/shader-art-coding/glsl/atmosphere.glsl`) paired with an antialiased disk (`fillAA`) — zero extra moon-phase sprites or textures.
  - **Suhoor Glow & Iftar Glow:** Rendered as HDR linear horizon/zenith radiance lobes (`> 1.0` linear) that roll off organically through `AgX` tone mapping (`THREE.AgXToneMapping`), paired with a subtle luma-protected rim/bounce tint on foreground cutouts and 3D silhouettes.
  - **Solo-dev & mobile budget:** Requires only **1 transparent cutout plate per scene (3 textures total)** instead of 9–15 full-sky plates, avoids `EffectComposer` multi-pass half-float render-target ping-pong on mobile tile-based GPUs, and leverages verified GLSL functions already in `.agents/skills/shader-art-coding/glsl/`.

---

## Why Multiplicative Tint + Screen Wash Fails

The earlier spike shifted a single baked 2D plate using multiplicative tinting plus a screen/additive wash. That fails visually for three compounding reasons:

1. **Screen/additive wash destroys the black floor:** Any screen blend (`1 - (1 - a)(1 - b)`) or additive wash adds a non-zero offset to `rgb = (0, 0, 0)`. Deep silhouette blacks lift into milky orange or dusty blue, which the eye reads as flat atmospheric haze rather than lighting change.
2. **Multiplicative tinting cannot relight a baked sky without crushing shadows:** Multiplying an entire plate by a warm or cool tint darkens already-dark silhouettes unevenly while leaving baked sky gradients stuck with their original contrast and sun direction. Compensating with brightness or wash lifts blacks again.
3. **Non-linear (sRGB) math and gamma mismatch muddies transitions:** Tinting or interpolating colors in sRGB instead of linear working space produces dark, muddy midtones and hue shifts. Using an approximate `pow(c, 1/2.2)` instead of exact sRGB encoding visibly lifts shadows near black (linear `0.001` encodes to `0.013` with exact sRGB vs. `0.043` with gamma `2.2` — over 3× brighter in the shadow toe, creating instant shadow fog; see `.agents/skills/shader-art-coding/glsl/color.glsl` and `references/formula-code-couples-materials.md` §22).

---

## Side-by-Side Comparison Matrix

| Criterion | Approach 1: Single 2D Plate + Grading Shader / LUT | Approach 2 (Recommended): Procedural GLSL Sky + Cutout Foreground Plates | Approach 3: Dedicated Generated Plates per Time-of-Day |
| :--- | :--- | :--- | :--- |
| **Visual Quality & Zero Haze** | **Good with luma-keyed custom shader; Poor with global LUT/wash.** A custom `ShaderMaterial` using lift/gamma/gain + shadow-toe protection (`smoothstep(0.05, 0.35, luma)`) preserves deep blacks, but cannot easily move the sun, add stars, or shift sky gradient direction on a baked sky. `LUTPass` applies globally and struggles to separate sky from silhouettes without a mask. | **Highest.** Sky radiance and foreground silhouettes are physically decoupled. Deep blacks remain anchored (`0.01–0.04` linear), sky gradients are smooth HDR with `ditherTPDF` (zero 8-bit banding), and foreground cutouts/3D meshes receive crisp, directional warm/cool rim separation. | **High in stills; Poor in motion.** Each plate looks rich on its own, but crossfading between AI-generated plates introduces ghosting, double edges, and silhouette drift wherever architecture or dunes shift by even 2–4 pixels. |
| **5-Prayer Cycle, Hijri Lunar Phase & Suhoor/Iftar Glows** | **Limited.** Can shift palette across 5 prayers, but requires extra overlaid sprites/shaders anyway for moving sun/moon arcs, real lunar crescents, stars, and localized Suhoor/Iftar horizon glows. | **Native & Continuous.** All 5 prayers, sun/moon arcs, Hijri lunar phase (`lunarDiskLight`), twinkling starfield (`hash12`), and HDR Suhoor/Iftar horizon glows are driven directly by shader uniforms in one unified sky pass. | **Poor.** Requires 5 plates per scene plus separate sun/moon/glow overlays anyway; cannot smoothly animate solar/lunar elevation or Hijri phase from static plates. |
| **Solo-Dev Effort & Asset Cost** | **Low–Medium.** 3 plates total, plus authoring either 5 `.cube` LUTs (external tool + `LUTCubeLoader`) or a custom luma-keyed grading shader + sky mask per scene. | **Low.** 3 alpha-cutout silhouette plates total (1 per scene — crisp edges make cutting out easy) + 1 reusable procedural sky `ShaderMaterial` + 1 lightweight cutout-plate `ShaderMaterial`. | **High.** 9–15 full-res 9:16 plates (3 scenes × 3–5 times of day), heavy prompt-engineering/inpainting to lock silhouettes pixel-for-pixel across generations, and manual retouching. |
| **Mobile WebGL2 Performance & Payload** | **Low (custom `ShaderMaterial`) / Medium–High (`EffectComposer` + `LUTPass`).** `EffectComposer` allocates `HalfFloatType` (`RGBA16F`) offscreen render targets and adds full-screen blit passes, increasing mobile TBDR memory bandwidth. 3D LUT adds 3D texture sampling + `OutputPass`. | **Best.** Single forward pass directly to the default framebuffer (zero `EffectComposer` RTs). Analytic sky shader (no volumetric raymarch) costs < 0.5 ms on mobile GPUs. Payload is only 3 compressed WebP/PNG cutout plates (~300–600 KB total). | **Worst Payload & VRAM.** 15 × 1080×1920 RGBA textures consume ~124 MB uncompressed GPU VRAM (or ~30–40 MB even with Basis/KTX2) and add multi-megabyte mobile download/decode hitches when crossfading. |
| **Verdict** | **Fallback / Companion.** Use Approach 1's *shadow-toe-preserving luma grading* on the foreground cutout plates inside Approach 2, not as a standalone single-plate solution. Skip `LUTPass` and `EffectComposer`. | **RECOMMENDED.** Cleanest architecture, zero haze, lowest asset count, best mobile performance, and native support for every Ticket #10 requirement. | **REJECT.** High solo-dev production risk, crossfade ghosting, heavy mobile VRAM/network cost, and still needs dynamic sky/moon layers. |

---

## Recommended Three.js + GLSL Architecture

### 1. Renderer, Color Space & Tone Mapping (Single Forward Pass)

Do **not** use `EffectComposer`, `LUTPass`, or `OutputPass`. On mobile Tile-Based Deferred Rendering (TBDR) GPUs (Apple Silicon, Adreno, Mali), rendering directly to the default framebuffer in a single forward pass avoids offscreen `RGBA16F` render-target spills and memory-bus bandwidth overhead.

Configure `THREE.WebGLRenderer` using modern Three.js (r152+) color management:

```js
THREE.ColorManagement.enabled = true; // default since r152; linear working space (LinearSRGBColorSpace)

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // cap DPR for mobile fill-rate budget
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping; // smooth HDR highlight rolloff without hue skew on Suhoor/Iftar glows
renderer.toneMappingExposure = 1.0;

// For every 2D cutout color plate (PNG/WebP):
plateTexture.colorSpace = THREE.SRGBColorSpace; // hardware sRGB -> linear decode on sample
// For any optional mask/height/data texture:
maskTexture.colorSpace = THREE.NoColorSpace;
```

- **Why `AgXToneMapping` over `ACESFilmicToneMapping` or `NeutralToneMapping`:**
  - `ACESFilmicToneMapping` is darker and shifts bright blues toward purple and warm golds toward chalky yellow.
  - `NeutralToneMapping` (Khronos PBR Neutral) leaves `[0, 0.76]` untouched for product-color fidelity, whereas `AgXToneMapping` handles HDR sun disks, horizon scatter, and Suhoor/Iftar glows with smooth desaturation toward white and zero hue skew.
- **Critical `ShaderMaterial` rule in Three.js:** Custom `ShaderMaterial` does **not** automatically apply `renderer.toneMapping` or `renderer.outputColorSpace`. Every custom fragment shader outputting **linear** color must set `toneMapped: true` on the material and end with Three.js's built-in chunks **in this exact order**:
  ```glsl
  gl_FragColor = vec4(linearHdrColor, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ```
  *(Never run both a manual `tonemapAgX`/`linearToSrgb` AND Three.js's `#include` chunks — double-encoding immediately washes out dark shadows into haze.)*

### 2. Uniform-Driven 5-Prayer Palette Interpolation (Perceptual Oklab)

Define 5 prayer keyframes (in linear RGB, decoded once on CPU via `THREE.Color` or in GLSL via `srgbToLinear`):
- **Fajr (Dawn):** Deep indigo zenith → muted rose/amber horizon, high star visibility fading out.
- **Dhuhr (Noon):** Rich desert cerulean zenith → warm pale sand-gold horizon, high sun.
- **Asr (Afternoon):** Deeper cobalt zenith → warm ochre/apricot horizon, angled sun.
- **Maghrib (Sunset):** Twilight violet zenith → molten crimson-gold horizon, low sun.
- **Isha (Night):** Midnight navy/obsidian zenith → deep slate-indigo horizon, full starfield + moon.

**Interpolate between adjacent prayer palettes in Oklab (`mixOklab` from `glsl/color.glsl`)** rather than raw RGB. Linear RGB interpolation between blue zeniths and warm amber horizons passes through desaturated grey/brown midtones; Oklab preserves perceptual lightness and chroma across every transition.

Layer **Suhoor Glow** (`uSuhoorGlow` in `[0, 1]`, peaking `-90m` to `+15m` around Fajr) and **Iftar Glow** (`uIftarGlow` in `[0, 1]`, peaking `-60m` to `+45m` around Maghrib) as **additive linear HDR radiance terms** concentrated near the horizon band and sun azimuth — never as a flat screen-wide wash.

### 3. Procedural Sky, Sun, Moon & Starfield Shader (Back Quad, `z = -10`)

Render a single full-viewport quad behind the scene using an **analytic** fragment shader (avoid `atmosphereSky`'s 16×8 raymarch loop on mobile; keep per-pixel ALU tiny and fully art-directable):

1. **Sky Gradient:** Horizon-to-zenith curve `mixOklab(uHorizonColor, uZenithColor, pow(clamp(y, 0.0, 1.0), uGradPower))`.
2. **Horizon Scatter & Suhoor/Iftar Glow:** Anisotropic forward-scatter lobe around the solar/lunar azimuth (`pow(max(dot(rd, sunDir), 0.0), p)` + Gaussian horizon band `exp(-k * y * y)`) boosted by `uSuhoorGlow` (soft luminous pre-dawn pearl/amber) or `uIftarGlow` (rich golden-amber HDR radiance `1.2–2.0`).
3. **Sun Disk:** `sunDisk(rd, uSunDir, angularRadius, pixelAngle)` from `glsl/atmosphere.glsl` multiplied by HDR sun radiance (`8.0–20.0`), naturally compressed by `AgXToneMapping`.
4. **Real Hijri Lunar Phase:** Position the moon along its nightly arc and shade its disk with `lunarDiskLight(localXY, uMoonPhaseLightDir)` from `glsl/atmosphere.glsl` (where `uMoonPhaseLightDir` rotates `0..2π` over the 29.53-day Hijri synodic month, producing exact New Moon, Waxing Crescent, First Quarter, Full Moon, and Waning Crescent terminators with soft earthshine on the dark limb). Antialias the outer disk edge with `fillAA` (`glsl/post.glsl`).
5. **Procedural Starfield:** Grid-cell sparse stars using bit-exact PCG integer hash `hash12` / `hash22` (`glsl/hash.glsl` — never `fract(sin(...))`, which diverges across mobile GPUs), masked by `uNightFactor * smoothstep(0.05, 0.35, y)` so stars fade cleanly near the horizon and during daylight.
6. **Anti-Banding Dithering (Critical for Dark Skies):** Add `ditherTPDF(gl_FragCoord.xy, uFrame)` (`glsl/post.glsl`, ±1 LSB triangular-PDF dither) **after** `#include <colorspace_fragment>` (in 8-bit sRGB output space). This completely eliminates visible 8-bit contour bands across dark Fajr, Maghrib, and Isha gradients.

### 4. Cutout Foreground Silhouette Plates & 3D Character Separation

- **2D Cutout Plates (`z = -5` midground, `z = -2` foreground):**
  - Author 1 alpha-masked WebP/PNG plate per scene with clean dark silhouettes (midground dunes/minarets/arches slightly lighter than foreground silhouettes for natural depth separation).
  - Use a lightweight `ShaderMaterial` (`transparent: true`, `depthWrite: false`, `toneMapped: true`) that preserves the **shadow toe**:
    - Compute linear `luma = luminance(tex.rgb)` (`glsl/color.glsl`).
    - Anchor deep blacks (`luma < 0.04`) to a dark, low-value shadow-tint (`uShadowTint`, e.g., deep indigo-black at Isha, warm umber-black at Maghrib) rather than adding a bright wash.
    - Apply time-of-day atmospheric bounce **only** to midtones/edges or upper-altitude silhouette fringes (via `smoothstep(0.04, 0.30, luma)` and subtle bottom-to-top aerial haze on midground layers only — never on foreground silhouettes).
- **3D Low-Poly Silhouette Characters (`z = 0`):**
  - Keep base albedo dark charcoal/deep cloth (`0.03–0.08` linear) so characters read as *Journey*-style silhouettes.
  - Drive a directional key/back light + subtle Fresnel rim (`rimLight(n, v, 3.0)` from `glsl/shading.glsl`) colored by the current prayer's horizon/glow color. During Suhoor/Iftar Glows, the warm rim light kisses character edges while their core silhouettes stay razor-crisp against the glowing sky.

### 5. Reusable `shader-art-coding` Building Blocks

All functions below exist, are MIT-licensed, and are compile-checked in `.agents/skills/shader-art-coding/glsl/`:

| Function | Local Library File | Role in Project: Caravan |
| :--- | :--- | :--- |
| `mixOklab`, `srgbToLinear`, `linearToSrgb`, `luminance`, `saturation` | `glsl/color.glsl` | Perceptual 5-prayer sky & bounce interpolation; shadow-toe luma mask |
| `sunDisk`, `lunarDiskLight`, `simpleSky` | `glsl/atmosphere.glsl` | Limb-darkened sun, **real Hijri lunar crescent/phase**, analytic sky base |
| `hash12`, `hash22`, `pcg3d` | `glsl/hash.glsl` | Cross-GPU deterministic starfield & dither PRNG (no `sin()` hash) |
| `ditherTPDF`, `fillAA` | `glsl/post.glsl` | Post-sRGB ±1 LSB sky de-banding; crisp antialiased moon/star edges |
| `rimLight`, `hemisphereLight` | `glsl/shading.glsl` | 3D character silhouette rim separation & sky/ground ambient fill |
| `tonemapAgX`, `tonemapAgXPunchy` | `glsl/tonemap.glsl` | Reference AgX curves (or use Three.js's built-in `THREE.AgXToneMapping`) |

---

## Primary Sources

1. **Three.js Manual — Color Management:** https://threejs.org/manual/#en/color-management
2. **Three.js Source — Tone Mapping Shader Chunks (`AgXToneMapping`, `NeutralToneMapping`, `ACESFilmicToneMapping`):** https://github.com/mrdoob/three.js/blob/dev/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js
3. **Three.js Source — Post-Processing `LUTPass`:** https://github.com/mrdoob/three.js/blob/dev/examples/jsm/postprocessing/LUTPass.js
4. **Khronos Group — PBR Neutral Tone Mapping Specification:** https://github.com/KhronosGroup/ToneMapping
5. **Local Skill — Rendering Pipeline & Color Order of Operations:** `.agents/skills/shader-art-coding/references/rendering-pipeline.md`
6. **Local Skill — Materials, Color, Tonemapping & Dithering Formulas:** `.agents/skills/shader-art-coding/references/formula-code-couples-materials.md`
7. **Local Skill — Verified GLSL Library Modules:** `.agents/skills/shader-art-coding/glsl/` (`atmosphere.glsl`, `color.glsl`, `tonemap.glsl`, `post.glsl`, `shading.glsl`, `hash.glsl`)
8. **Local Skill — Frame Budgets & Resolution Scaling:** `.agents/skills/shader-art-coding/references/frame-budgets.md`
