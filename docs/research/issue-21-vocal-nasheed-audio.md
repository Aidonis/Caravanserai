# Research: CC0 & Open-Source Vocal Nasheed / Ambient Hum Audio for Project: Caravan (Issue #21)

**Issue:** [`Aidonis/Caravanserai#21`](https://github.com/Aidonis/Caravanserai/issues/21) (context from [`Aidonis/Caravanserai#20`](https://github.com/Aidonis/Caravanserai/issues/20))  
**Date:** 2026-12-09  
**Status:** Complete

---

## Executive Summary & Recommendation

1. **Licensing-safe options for web app bundling + commercial / BuildGood submission:**
   - **CC0 1.0 Universal** is the cleanest option (no attribution, no share-alike, commercial/modification/redistribution permitted).
   - **CC BY 4.0 / CC BY 3.0** is also safe for web deployment and commercial use, **provided** you include the required attribution (creator, title, license link, and modification notice) in an About/Credits UI or `NOTICE` file.
   - **Avoid** `CC BY-NC` (blocks commercial/BuildGood eligibility), `CC BY-ND` (blocks clipping/looping into a new derivative asset), `CC BY-SA` (copyleft viral risk if bundled/adapted), `CC Sampling+ 1.0` (retired by Creative Commons in 2011), **Mixkit Stock Music Free License** (explicitly prohibits video games and remixing), and **unverified Archive.org uploads** (many third-party uploads misuse `CC0`/`Public Domain Mark` on copyrighted or extremist-affiliated recordings).
2. **Mobile browser format & looping verdict (iOS Safari + Android Chrome):**
   - **Do not ship `.ogg` (Vorbis or Opus) as the sole format.** WebKit only added native Ogg container support (Opus & Vorbis) in **Safari 18.4 / iOS 18.4**; iOS devices on iOS 15–18.3 will fail to decode `.ogg`.
   - **Use AAC-LC (`.m4a`)** (64–96 kbps mono/stereo) as the primary compressed format (universal on iOS Safari & Android Chrome) with **Web Audio API** (`decodeAudioData` + `AudioBufferSourceNode.loop = true` + `loopStart`/`loopEnd` or short crossfade) to avoid HTML5 `<audio>` encoder-padding gaps.
   - **Bitrate budget (`<= 350 KB`):** At **64 kbps** (8 KB/s), up to ~43s fits under 350 KB; a **15–20s loop** is **120–160 KB**. At **96 kbps** (12 KB/s), a **15–20s loop** is **180–240 KB**.
3. **Exact clip availability & final recommendation:**
   - Genuine **CC0/CC-BY vocal-only, wordless nasheed hum** clips are **scarce** in open repositories. Most "vocal-only nasheed" tracks are full lyric songs (e.g., Wikimedia Commons `File:Jawad_Syed_-_Alhamdulilah_(Vocal_Only_Nasheed).flac`, CC BY 3.0) or lack clear creator provenance (e.g., Freesound `723798`).
   - Verified CC0 **wordless vocal/choral hum** alternatives exist on Freesound—most notably [`armandem/sounds/825228`](https://freesound.org/people/armandem/sounds/825228/) (*Choir Hum Loop for Game Loot*, 4.85s, original human humming, explicitly loopable) and [`BruceTh3Dru1d/sounds/728096`](https://freesound.org/people/BruceTh3Dru1d/sounds/728096/) (*aaaaa-drone*, 181.77s loopable choir drone).
   - **Recommendation:** Keep the **`0 KB` procedural Web Audio `playWarmHum`** as the default baseline for the vertical slice (zero network latency, zero licensing/provenance ambiguity, zero encoder-padding loop seams, key-locked to the Courtyard/Road/Campsite chimes). Only layer an external clipped `.m4a` hum (such as `825228` or a custom-recorded CC0 hum) as a lazy-loaded enhancement if `playWarmHum` alone feels too synthetic after playtesting.

---

## 1. Licensing Analysis for Web App Deployment & Commercial / BuildGood Use

| License / Terms | Web App Bundling & Static Hosting | Commercial / BuildGood Use | Clipping, Looping & Transcoding | Attribution Required? | Verdict | Primary Source |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CC0 1.0 Universal** | Allowed | Allowed | Allowed | No | **Safe (Best)** | [creativecommons.org/publicdomain/zero/1.0/](https://creativecommons.org/publicdomain/zero/1.0/) |
| **CC BY 4.0 / 3.0** | Allowed | Allowed | Allowed (note changes) | **Yes** (creator, title, license URI, changes) | **Safe (with Credits UI)** | [creativecommons.org/licenses/by/4.0/legalcode](https://creativecommons.org/licenses/by/4.0/legalcode) |
| **CC BY-SA 4.0** | Allowed | Allowed | Allowed, **but Adapted Material must use CC BY-SA** | Yes | **Caution** (copyleft on derivative audio/mix) | [creativecommons.org/licenses/by-sa/4.0/legalcode](https://creativecommons.org/licenses/by-sa/4.0/legalcode) |
| **CC BY-NC 4.0** | Allowed (non-commercial only) | **Prohibited** | Allowed (non-commercial only) | Yes | **Unsafe / Disqualified** | [creativecommons.org/licenses/by-nc/4.0/legalcode](https://creativecommons.org/licenses/by-nc/4.0/legalcode) |
| **CC BY-ND 4.0** | Allowed (unmodified only) | Allowed (unmodified) | **Prohibited to Share Adapted Material** (Sec. 2(a)(1)(B)) | Yes | **Unsafe** (clipping/looping risks creating unshareable Adapted Material) | [creativecommons.org/licenses/by-nd/4.0/legalcode](https://creativecommons.org/licenses/by-nd/4.0/legalcode) |
| **CC Sampling+ 1.0** | Legacy Freesound only; **retired Sept 12, 2011** | Transformative sampling only; no standalone sharing | Complex; incompatible with CC suite | Yes | **Avoid** (deprecated & ambiguous for ambient beds) | [creativecommons.org](https://creativecommons.org/licenses/sampling+/1.0/) |
| **Pixabay Content License** | Allowed *only* as part of a larger creative work | Allowed | Allowed | No (appreciated) | **Conditional** (cannot expose raw standalone audio; Content ID risk) | [pixabay.com/service/license-summary/](https://pixabay.com/service/license-summary/) |
| **Mixkit Stock Music Free License** | Restricted | Commercial web/video allowed | **No remixing**; **Video games prohibited** | No | **Unsafe / Disqualified** for interactive game-like web app | [mixkit.co/license/](https://mixkit.co/license/) |
| **Mixkit Sound Effects Free License** | Allowed in an *End Product* | Allowed (incl. video games) | Allowed as part of larger End Product | No | **Conditional** (only SFX category, not Music) | [mixkit.co/license/](https://mixkit.co/license/) |

### Key Legal Nuances Verified from Primary Texts
- **CC BY-ND 4.0 (NoDerivatives):** Under Section 2(a)(4), *technical modifications* needed to exercise rights across media/formats (e.g., transcoding WAV to AAC/MP3) do not produce "Adapted Material." However, Section 2(a)(1)(B) strictly prohibits **Sharing** Adapted Material—meaning excerpting a 15-second section, fading edges, and looping it into a new seamless ambient bed risks crossing into Adapted Material that cannot be legally distributed in a web bundle.
- **Mixkit Split Terms:** Mixkit's [official license page](https://mixkit.co/license/) separates **Stock Music** (which explicitly forbids video games and remixing) from **Sound Effects** (which permits video games when incorporated into a larger End Product). Any nasheed/music track on Mixkit is therefore off-limits for an interactive web experience.
- **Provenance Warning (Archive.org & YouTube "No Copyright" channels):** Third-party uploaders on Internet Archive frequently attach `CC0` or `Public Domain Mark 1.0` metadata to commercial or unauthorized recordings (see Section 3 below). Only use CC0/CC-BY files where the uploader is verifiably the original creator/performer.

---

## 2. Mobile Browser Audio Format & Seamless Looping Analysis

### Format Compatibility (iOS Safari & Android Chrome)

| Codec & Container | Android Chrome | iOS Safari (iOS 15–18.3) | iOS Safari (iOS 18.4+) | `decodeAudioData` Support | Primary Source |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AAC-LC (`.m4a` / `.mp4`)** | Yes | Yes | Yes | Yes (hardware-accelerated) | [MDN Web audio codec guide](https://developer.mozilla.org/en-US/docs/Web/Media/Formats/Audio_codecs) |
| **MP3 (`.mp3`)** | Yes | Yes | Yes | Yes | [MDN Web audio codec guide](https://developer.mozilla.org/en-US/docs/Web/Media/Formats/Audio_codecs) |
| **Opus (`.ogg` / `.opus`)** | Yes | **No** (`.ogg` container unsupported) | Yes (added in Safari 18.4) | Only iOS 18.4+ for `.ogg` | [WebKit Features in Safari 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/) |
| **Ogg Vorbis (`.ogg`)** | Yes | **No** (`.ogg` container unsupported) | Yes (added in Safari 18.4) | Only iOS 18.4+ for `.ogg` | [Can I use: Ogg Vorbis](https://caniuse.com/ogg) |

> [!IMPORTANT]
> Because all iOS browsers (including Chrome for iOS) use Apple's WebKit engine, shipping **`.ogg` alone will fail on any user running iOS 18.3 or earlier**. If an external audio file is used, **`.m4a` (AAC-LC)** is the optimal single-file format (higher quality per bit than MP3 at 64–96 kbps, universal across iOS Safari and Android Chrome).

### Seamless Looping & Size Budget (`<= 350 KB`)
- **Why HTML5 `<audio loop>` fails for ambient hums:** Compressed formats (MP3 and AAC) insert silent encoder-delay / padding frames at the start and end of the stream. Looping via `<audio loop>` produces an audible click or micro-gap at every loop boundary.
- **Web Audio API solution:** Lazy-load the `.m4a` via `fetch()` after the user's first tap, decode into memory with `audioCtx.decodeAudioData(arrayBuffer)`, and play via `AudioBufferSourceNode` with `source.loop = true` ([MDN AudioBufferSourceNode](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode)). To eliminate residual AAC/MP3 encoder padding, either set `source.loopStart` / `source.loopEnd` inward by ~50–100 ms from the buffer edges or crossfade two overlapping buffer sources.
- **Bitrate × Duration Math (`<= 350 KB`):**
  - **64 kbps mono AAC (`.m4a`):** $64\text{ kbps} \div 8 = 8\text{ KB/s}$. A **20-second** loop = **~160 KB** (well under 350 KB; max ~43s).
  - **96 kbps stereo AAC (`.m4a`):** $96\text{ kbps} \div 8 = 12\text{ KB/s}$. A **20-second** loop = **~240 KB** (max ~28s).

---

## 3. Exact Clip Candidates & Repository Verification

Direct API and page-level verification was performed across **Freesound.org**, **Wikimedia Commons**, **Internet Archive**, and **OpenGameArt**.

### A. Verified Candidates (Usable or Evaluable)

| Candidate & Source URL | Uploader / Creator | License | Full Duration & Format | Character & Vocal-Only Fit | Clipped Size (`<= 350 KB`?) | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| [**Choir Hum Loop for Game Loot**](https://freesound.org/people/armandem/sounds/825228/) (Freesound `#825228`) | `armandem` (ArmanDoesStuff) | **CC0 1.0** | `4.85s` | Original human humming with reverb/speed processing; explicitly created as a seamless soft angelic/choir hum loop. | **~39–58 KB** (full 4.85s at 64–96 kbps AAC) | **Best CC0 Vocal Hum Candidate** (wordless, verified original creator, loops cleanly) |
| [**aaaaa-drone**](https://freesound.org/people/BruceTh3Dru1d/sounds/728096/) (Freesound `#728096`) | `BruceTh3Dru1d` | **CC0 1.0** | `181.77s` | Loopable ambient choir-like `"aaaaaah"` drone. | **~160–240 KB** (if clipped to 20s at 64–96 kbps AAC) | **Viable CC0 Backup** (needs auditioning for warmth/pitch match) |
| [**Long Resonant Mid Hum**](https://freesound.org/people/bassimat/sounds/858806/) (Freesound `#858806`) | `bassimat` | **CC0 1.0** | `2.06s` | Warm tonal mid-frequency hum (~333 Hz) generated with Relic Waves (iPad synth, not human voice). | **~17–25 KB** (full 2.06s) | **Synth Alternative** (redundant with procedural `playWarmHum`) |
| [**Darbuna Darbuna**](https://freesound.org/people/Muminoon/sounds/723798/) (Freesound `#723798`) | `Muminoon` | **CC0 1.0** | `217.34s` | Tagged `calm, islam, nasheed`. Description gives no details on instruments/lyrics or whether uploader is the original performer. | **~160–240 KB** (if clipped to 20s) | **High Provenance Risk** (must verify original authorship & absence of instruments before use) |
| [**Alhamdulilah (Vocal Only Nasheed)**](https://commons.wikimedia.org/wiki/File:Jawad_Syed_-_Alhamdulilah_(Vocal_Only_Nasheed).flac) (Wikimedia Commons) | `SyedsLife` (Jawad Syed, [YouTube source](https://www.youtube.com/watch?v=Xq0NZOssd5s)) | **CC BY 3.0** | `189.65s` (`18.6 MB` FLAC) | Verified vocal-only nasheed with clear YouTube CC-BY provenance. However, it is a **sung lyrical track** ("Alhamdulillah"), not a wordless ambient hum. | **~160–240 KB** (if clipped to a 20s wordless/vocal-pad phrase) | **Usable with Attribution** if a sung phrase is desired; less suited as a continuous hum bed |
| [**Drone (Gravity Sound)**](https://commons.wikimedia.org/wiki/File:Drone_(Gravity_Sound).wav) (Wikimedia Commons) | Gravity Sound | **CC BY 4.0** | `92.0s` (`24.3 MB` WAV) | Ambient drone pad (not vocal-only nasheed). | **~160–240 KB** (20s clip) | **Not Vocal** (included for reference) |

### B. Investigated & Rejected / Disqualified Findings
- **Freesound `jdagenet/sounds/391583/` (*Male Vocal Drone.wav*):** Frequently cited in search summaries, but direct HTTP check returned **404 Page Not Found** (removed/unavailable).
- **Wikimedia Commons [`File:21922_anton_drone-key-d.wav`](https://commons.wikimedia.org/wiki/File:21922_anton_drone-key-d.wav):** Actually a *didgeribone* (wind instrument), not vocal.
- **OpenGameArt `content/fantasy-choir-2`:** Direct check returned **404 Page Not Found**; choir packs on OGA are orchestral/fantasy choral pieces rather than wordless nasheed hums.
- **Internet Archive [`maflama-kanu-fakunu`](https://archive.org/details/maflama-kanu-fakunu) (*Nasheeds from abu yasser*):** Tagged `CC0` by an uploader, but the item description explicitly identifies the tracks as militant/extremist propaganda nasheeds (e.g., *Salil al-Sawarim* / Ajnad Media). **Strict Do-Not-Use** — demonstrates why Archive.org self-asserted `licenseurl` metadata cannot be trusted without manual provenance checks.

---

## 4. Conclusion for Vertical Slice Architecture

1. **Keep `playWarmHum` (0 KB procedural Web Audio) as the default and primary bed.** Genuine CC0 wordless vocal-only nasheed hums are virtually non-existent in open repositories, and procedural formant synthesis avoids mobile decoding quirks, encoder-padding loop seams, and provenance risk while staying at `0 KB`.
2. **If an optional organic layer is desired later:** Audition [`armandem/sounds/825228`](https://freesound.org/people/armandem/sounds/825228/) (CC0, 4.85s human choir hum loop, ~40–58 KB as `.m4a`) or record a dedicated 15-second CC0 male vocal hum in-house, encode to **64–96 kbps `.m4a` (AAC-LC)**, and lazy-load via `AudioContext.decodeAudioData()` after first tap.
