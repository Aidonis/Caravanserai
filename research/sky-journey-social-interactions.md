# Research: Anonymous Cozy Social Interactions in *Sky: Children of the Light* & *Journey*

> **Ticket**: Wayfinder #12  
> **Research Question**: What wordless, zero-guilt, anonymous social interaction patterns do *Sky: Children of the Light* and *Journey* (thatgamecompany) use to let strangers connect warmly and beneficially without usernames, free-form chat, or active moderation — and which lightweight patterns could enrich our **Station** **Courtyard** (including **Dua Lanterns**, **Pass Tea & Dates**, and **Say Ameen**) within our 2.5D silhouette vertical slice?

---

## Executive Summary

Across *Journey* (2012) and *Sky: Children of the Light* (2019–present), thatgamecompany (TGC) proved that warmth between strangers does not require usernames, voice/text chat, or social graphs. Instead, TGC achieves prosocial connection through four structural design principles:

1. **Subtract griefing vectors before adding prosocial tools** — removing player-to-player collision, stats, leaderboards, and default text chat eliminates both active trolling and passive social comparison (*Jenova Chen, GDC 2013*).
2. **Make co-presence mutually warm without transactional bookkeeping** — standing near a stranger in *Journey* recharges both scarves automatically; sitting by a campfire in *Sky* passively warms the group. Neither requires a ledger or a "thank you" obligation.
3. **Constrain expression to musically harmonious, non-verbal signals** — *Journey*'s single-button chirp and *Sky*'s key-locked instruments guarantee that whenever strangers chime in together, the room sounds more beautiful rather than dissonant.
4. **Gate free-form text strictly behind consent (or omit it entirely)** — TGC's own Help Center documents show that the moment *Sky* introduced public free-text surfaces (Message Boats, Message Candles, public Benches), it had to build millisecond word filters, contextual AI classifiers, and a manual Player Protection moderation team.

For Project: Caravan's **Station** **Courtyard** vertical slice (up to 30 nameless 2.5D silhouettes in `6 × 5` open-front hexagonal **Majlis** clusters over a single ephemeral WebSocket), **the highest-leverage wins are audio-visual resonance, key-locked harmonic chimes, Fresnel rim-light warmth blooms, and zero-text (or strictly curated-template) Dua Lanterns** — while explicitly avoiding *Sky*'s currency economies, friend trees, free-text boats, AFK timers, and *Journey*'s post-session player ID reveals.

---

## 1. *Journey* (2012): Scarcity, Resonance, and Zero-Friction Companionship

*Journey*'s multiplayer design was born from Creative Director Jenova Chen's observation that traditional MMOs like *World of Warcraft* left him feeling lonelier surrounded by thousands of players because power dynamics, metrics, and chat bred competition and indifference (*Jenova Chen, Game Developer / Gamasutra interview; GDC 2013*).

### 1.1 Single-Button Musical Chirp / Call
* **Mechanic**: Players have only one communicative verb: a single-button musical chirp. Tapping produces a short, soft note; holding the button charges a longer, louder ring that travels farther and recharges nearby companions' scarves (*Jenova Chen, GDC 2013; Austin Wintory & Steve Johnson, Game Developer audio design coverage*).
* **Harmonic Pitch Matching**: Composer Austin Wintory and sound designer Steve Johnson engineered the chirp system so every vocalization automatically locks to the musical key and chord progression of the current zone's adaptive score. When two strangers chirp back and forth, they dynamically harmonize rather than clashing (*Game Developer*).
* **Visual Ripple & Procedural Glyph**: Each chirp emits an expanding light ripple and flashes a unique, procedurally generated geometric symbol (glyph) assigned to that traveler for the session — giving visual identity to a voice without using a username or language (*Journey* design postmortems).

### 1.2 Proximity Scarf & Light Recharge
* **Mechanic**: Standing close to another traveler automatically recharges both players' flight energy (scarves), and chirping near a companion boosts their charge further.
* **Design Rationale**: After removing physical collision, TGC needed a reason for strangers to gravitate toward each other without forcing cooperation. Chen described proximity charging as *"like getting free money from each other's pockets"* (*Jenova Chen, GDC 2013*): presence itself is mutually beneficial, with zero transactional UI, no resource loss to the giver, and no debt placed on the receiver.

### 1.3 Nameless Robed Silhouettes
* **Mechanic**: Every player wears the same minimalist robed silhouette, stripped of usernames, profile badges, skill ratings, or avatars that signal gender, age, or status (*Jenova Chen, GDC 2013; GamesIndustry.biz*).
* **Design Rationale**: Removing outward identifiers strips away ego and preconceptions. Because players cannot judge a companion's status or background, curiosity and empathy replace social anxiety and comparison.

### 1.4 Zero-Collision, Zero-Griefing Architecture
* **Mechanic**: Players pass cleanly through one another with zero physical collision.
* **Design Rationale**: Early *Journey* prototypes included player-to-player collision so travelers could boost each other up ledges or shelter from wind. In playtests, however, anonymous players immediately began shoving each other off cliffs and mocking falling teammates (*Jenova Chen, GDC 2013*). Removing collision eliminated the negative feedback loop entirely — proving that **goodwill must be enforced structurally by the possibility space, not policed socially**.

### 1.5 Optional Companionship & Zero-Guilt Parting
* **Mechanic**: Matchmaking is seamless and invisible — no lobbies, ready checks, or party invites. A companion can drift out of sight or leave at any moment with zero gameplay penalty, quest failure, or notification nag (*Game Developer; GDC 2013*).
* **Group Size Insight**: Early prototypes tested 3–4 players together, but TGC found that groups of 3+ fractured into cliques ("us vs. them") that left individuals behind, leading them to cap active pairing at 2 (*Jenova Chen, Gamasutra / Game Developer*). *(For Project: Caravan, this reinforces why the **Station** **Courtyard** should keep gestures Courtyard-wide and **Majlis** clusters open-front and non-exclusive, rather than forming mini-cliques.)*

### 1.6 Post-Credits "Companions Met Along the Way"
* **Mechanic**: Only after the entire ~2-hour playthrough finishes and the credits roll does *Journey* reveal a list of up to 8 PSN IDs paired with the chest glyphs of travelers encountered (*Journey* post-credits screen; TGC interviews).
* **Why It Worked There — and Why Not Here**: In a one-time, narrative-arc console game, delaying identity until the very end preserved pure anonymity during play while offering a poignant curtain call. In a **recurring daily Ramadan hub** like a **Station** **Courtyard**, revealing handles or player IDs at session exit would break anonymity on repeat visits, create pressure to "add" or reciprocate with strangers, and reintroduce identity-tracking anxiety. **Verdict: Do not adapt.**

---

## 2. *Sky: Children of the Light* (2019–Present): Scaling Altruism to Social Hubs

In *Sky*, thatgamecompany expanded *Journey*'s ethos into a persistent social hub. As Feel Engineer John Hughes explained in his GDC Summer 2020 talk *"Designing Social Play for Sky: Children of the Light"*, TGC defined social play as **"any activity performed near other players, which encourages simulating the thoughts and feelings of others."**

### 2.1 Unlit Grey Silhouettes ("Grey Kids") vs. Lighting Candles
* **Mechanic**: Strangers appear by default as muted, featureless grey silhouettes. Only when two players mutually extend their candles and touch flames do their true colors and cosmetics appear (*John Hughes, GDC Summer 2020; TGC Help Center*).
* **Design Rationale**: Anonymity is the default shield against snap cosmetic judgment. Mutual candle-lighting acts as a micro-ritual of consent.
* **Project: Caravan Takeaway**: Because our **Station** **Courtyard** renders all 30 participants as stylized 2.5D silhouettes with Fresnel rim lighting, we already get *Sky*'s zero-judgment egalitarian baseline permanently — without needing a candle-reveal ceremony or cosmetic hierarchy.

### 2.2 Short Call & Deep Call (Honk) — Plus the Anti-Spam Lesson
* **Mechanic**: Tapping the avatar emits a quick sonic chirp; holding charges a **Deep Call** — a booming shockwave of light that highlights nearby players, recharges light, and lifts swarms of Light Creatures/butterflies (*TGC Help Center; Sky core mechanics*).
* **Critical Anti-Spam Caution**: In *Sky*'s shared spaces and especially during large **Festival Tech** gatherings (which scale beyond the 8-player server cap to hundreds/thousands of glowing cone-and-sphere silhouettes), unrestricted Deep Calls create "honking waves" — loud, chaotic audio spam and bright visual flashes that trigger community etiquette friction (*thatskygame.com Festival Tech coverage; Sky community etiquette*).
* **Project: Caravan Takeaway**: Audio-visual ripples on **Say Ameen** and **Pass Tea & Dates** must be **soft, rate-limited, and server-coalesced** (e.g., harmonizing simultaneous pulses into a single gentle chord swell rather than stacking 20 overlapping chimes), and fully muted when **Quiet Mode** is active.

### 2.3 Wordless Emotes & Expressions
* **Mechanic**: Collected expressions (bowing, waving, clapping, sitting, cheering) serve as *Sky*'s universal vocabulary across languages (*John Hughes, GDC Summer 2020*).
* **Design Rationale**: Wordless posture and gesture communicate gratitude, greeting, and presence without translation or moderation overhead. In *Sky*'s **Festival Tech**, distant crowd silhouettes express reactions via minimal floating visual cues without chat.
* **Project: Caravan Takeaway**: Our six **Avatar States** (`Travelling`, `Resting`, `Reading`, `Reflecting`, `Cooking`, `Working`) already function as continuous, low-noise body language. Adding lightweight micro-posture reactions (e.g., a brief raised-palms/head-bow shimmer on **Say Ameen** or a warm lantern-tilt on **Pass Tea & Dates**) keeps expression unmistakable without adding an emote picker menu.

### 2.4 Benches, Tea Tables, and "Boredom" / Pacing Spaces
* **Mechanic**: Benches, campfires, and tea tables are placed intentionally across realms as resting nodes.
* **Design Rationale**: In *"Designing Social Play for Sky"* (GDC Summer 2020), John Hughes highlighted a crucial discovery: **goal-oriented play is the enemy of social play**. When players rush toward an objective, they ignore everyone around them. TGC deliberately designed spaces that invite **boredom and slowing down** — benches and fires where players simply pause and coexist.
* **Project: Caravan Takeaway**: This directly validates our **Station** **Courtyard**'s `6 × 5` **Majlis** cushion clusters and zero-objective twilight ambience during **Suhoor Glow** and **Iftar Glow**. Slowing down *is* the feature.

### 2.5 Social Light Campfires & Tables (Cozy Hideout, Belonging Table)
* **Mechanic**: Designated **Social Light** areas (such as the Cozy Hideout campfire in Daylight Prairie, Forest Brook campfire, and Belonging Ancestor's Table) passively emit floating orbs of light/wax while players sit together (*Sky* official features).
* **What to Keep vs. What to Reject**:
  * *Keep*: The feeling that simply sitting together around shared warmth generates ambient glow (visual lantern warmth / subtle rising embers in a populated **Majlis**).
  * *Reject*: *Sky* attaches **daily wax caps** (e.g., ~250 light per campfire) and a **10–15 minute AFK inactivity timer** that stops rewarding idle players. Those grind mechanics turn cozy co-presence into optimization ("AFK farming") and punish quiet rest — violating our zero-guilt, no-AFK-shaming ethos.

### 2.6 Instruments & Dynamic Key-Locked Harmony
* **Mechanic**: *Sky*'s instruments automatically shift their musical scale to match the active background score's key (one of 12 major scales). Multiple strangers pulling out different instruments in the same area automatically play in harmony (*TGC Help Center; Vincent Diamante's adaptive score design*).
* **Project: Caravan Takeaway**: This is a **gold-standard audio pattern** for our **Station** **Courtyard**. If every **Say Ameen** tap and **Pass Tea & Dates** pulse triggers a soft, pluck/chime note drawn from a single harmonic scale (e.g., a serene pentatonic or Hijaz/Nahawand-inspired twilight chord bed synced to the **Station**'s diurnal ambience), 30 strangers tapping at random will spontaneously compose a calm, resonant chorus.

### 2.7 Message Candles, Paper Boats, Shared Spaces & Shared Memories — The Moderation Warning
* **Mechanic**: *Sky* lets players leave public notes on Message Shrines, floating Paper Boats, and Shared Spaces/Memories that strangers can read and "like."
* **Primary-Source Moderation Reality**: According to thatgamecompany's official **Help Center** (*"Chat and Message Filters" / "Player Protection"* on `thatgamecompany.helpshift.com`), public player-authored text in Message Boats, Message Candles, Shared Spaces, and public Benches requires **strict, multi-layered active moderation**:
  1. **Millisecond instant word filters** blocking profanity, hate speech, sexual/violent topics, spam, links, and PII.
  2. **Contextual AI moderation models** trained continuously on human moderation data to catch policy-breaking nuance in seconds.
  3. **In-game reporting & manual Player Protection team investigations**, resulting in warnings, temporary mutes, or permanent account bans.
* **Project: Caravan Takeaway**: This is the single most important architectural lesson for **Dua Lanterns** (Ticket #11). **Any free-form user-typed text in a public Station Courtyard immediately forfeits zero-moderation.** To keep **Dua Lanterns** 100% moderation-free, they must use **curated preset dua/remembrance intentions** (or purely symbolic/light-only lanterns with optional curated short phrases) — never open text fields. Furthermore, *Sky*'s "like" counters on Paper Boats introduce popularity metrics, which we must omit.

### 2.8 Friendship Tree Gating & "Do Not Disturb" Spell
* **Friendship Tree**: *Sky* gates progressive intimacy (hand-holding → high-five → hug → text chat) behind spending earned Candles and Hearts (*John Hughes, GDC Summer 2020; TGC Help Center*). This creates a "cost of intentionality" that filters out drive-by trolls in an open-world MMO. For Project: Caravan, we **skip friend trees in the Station** because intimate conversation already has a dedicated, invite-only home (the **Caravan**), while the **Station** **Courtyard** stays frictionless, currency-free, and anonymous.
* **Do Not Disturb Spell**: Added in *Sky* update 0.21.0 (`thatgamecompany.helpshift.com`), this consumable spell lets players signal they want to play solo without friends warping in unannounced. Our **Quiet Mode** improves on *Sky*'s version by making it a **free, permanent, zero-friction toggle** (not a consumable spell) that shows a serene visual cue on the silhouette while gently buffering incoming hospitality rather than erecting a harsh barrier.

---

## 3. Classification & Mapping to Project: Caravan's Vertical Slice

All recommendations below are evaluated against our vertical slice constraints: **vertical mobile browser**, **2.5D Three.js `OrthographicCamera` silhouettes + Fresnel rim lighting**, **discrete `6 × 5` open-front hexagonal Majlis slots**, **ephemeral `CourtyardDO` WebSocket**, **4-action thumb-zone dock** (**State**, **Pass Tea & Dates**, **Light Lantern**, **Say Ameen**), and **zero moderation / zero guilt**.

### Decision Matrix

| Pattern (Source Game) | Classification | Why / Fit with Vertical Slice |
| :--- | :--- | :--- |
| **Key-locked harmonic chime on gestures** (*Journey* chirp + *Sky* instruments) | **Adopt** | Zero extra UI; Web Audio API pentatonic/modal notes ensure collective **Say Ameen** and **Pass Tea & Dates** always sound serene and musical. |
| **Expanding light ripple + silhouette Fresnel rim bloom** (*Journey* chirp + scarf recharge) | **Adopt** | Native to our single-pass WebGL2 Fresnel rim shader; communicates warmth across the `6 × 5` **Courtyard** with zero text or popups. |
| **Nameless silhouettes + zero collision + zero-guilt drop-in/out** (*Journey* + *Sky* grey kids) | **Adopt** | Already foundational to our 2.5D discrete-slot `CourtyardDO`; reinforces zero status anxiety and zero griefing. |
| **Passive co-presence warmth glow in Majlis** (*Sky* Social Light campfires, minus wax/AFK timers) | **Adopt** | Gently warms the ambient lantern/rim glow of a **Majlis** as more silhouettes sit there — pure atmosphere, zero currency or idle penalties. |
| **Micro-posture reaction shimmer on 1-tap actions** (*Sky* wordless emotes / Festival Tech) | **Adopt** | Brief, subtle silhouette animation (e.g., gentle bow/sway or rising ember mote) on **Say Ameen** / **Pass Tea & Dates**; no emote menu clutter. |
| **Dua Lanterns (curated presets / symbolic light only)** (*Sky* Paper Boats / Message Candles, adapted) | **Adapt carefully** | **Must not allow free-form text** (avoids TGC's AI + human moderation stack) and **must not show like counts**; use curated dua intentions + ephemeral fade. |
| **Coalesced / rate-limited audio-visual pulses** (*Sky* Deep Call / Festival Tech honk lesson) | **Adapt carefully** | Prevent 30-player spam/cacophony by rate-limiting per client and coalescing simultaneous WS pulses into a single swelling chord + glow wave. |
| **Serene Quiet Mode silhouette cue** (*Sky* Do Not Disturb spell, adapted) | **Adapt carefully** | Free toggle (not a spell); softens the silhouette's rim into a calm moonlit/veiled halo, mutes chimes/ripples, and softly queues hospitality cues. |
| **Free-form text benches / Message Boats** (*Sky*) | **Defer / Avoid** | Requires automated filters, contextual AI, reporting UI, and human moderation — violates zero-moderation constraint. |
| **Candle / Heart currencies & Friendship Trees** (*Sky*) | **Defer / Avoid** | Introduces grind, transactional gifting, and progression hierarchies; private social depth belongs in **Caravan**, not **Station**. |
| **Daily caps, wax farming, & AFK timers** (*Sky* Social Light) | **Defer / Avoid** | Directly contradicts zero-guilt ethos and **Avatar State** permanence (`Resting` must never be penalized). |
| **Free-roaming hand-holding & physical navigation** (*Sky* / *Journey*) | **Defer / Avoid** | Incompatible with discrete `6 × 5` **Majlis** slots and no-physics 2.5D vertical slice. |
| **Post-session "Companions Met Along the Way" IDs** (*Journey*) | **Defer / Avoid** | Breaks anonymity across recurring Ramadan sessions and creates unwanted reciprocity/friend-request pressure. |

---

## 4. Concrete Design Mapping for Station Courtyard Features

### 4.1 **Dua Lanterns** & **Light Lantern** *(Directly Informing Ticket #11)*
*Sky*'s Paper Boats and Message Shrines prove that leaving a glowing token of intention in a shared twilight space is deeply moving — *and* that allowing open text instantly mandates an industrial moderation pipeline (`thatgamecompany.helpshift.com`).
* **Zero-Moderation Architecture**: When a player taps **Light Lantern**, offer either:
  1. **Zero-friction 1-tap symbolic lantern** (immediate warm glow on the **Courtyard** lantern wall, no words required — "a silent dua known to God"), **or**
  2. **Curated intention presets** (e.g., 6–8 timeless, universally resonant short intentions such as *"Ease & patience"*, *"Gratitude"*, *"Healing for a loved one"*, *"Guidance & peace"*, *"Blessings for our families"* — selectable via a quick pill row or random gentle default).
  * *Why*: 100% immune to spam, PII, profanity, or sectarian debate; zero filters, zero report buttons, zero moderation team needed.
* **Ephemeral Lifespan & Single Active Window**: Lighting a lantern places a softly glowing **Dua Lantern** on the **Courtyard** wall and opens the **Courtyard**'s single ephemeral **Ameen Window** (with a gentle visual dimming arc, never a numeric countdown). Older lanterns drift upward or dim naturally over the **Suhoor Glow** / **Iftar Glow** cycle so the wall feels alive and uncrowded, with **no "like" counts and no author attribution**.

### 4.2 **Say Ameen** & **Ameen Window**
Borrowing *Journey*'s harmonic chirp and *Sky*'s key-locked instruments:
* **Collective Harmonic Swell**: When the **Ameen Window** is open, each **Say Ameen** tap broadcasts an ephemeral fire-and-forget pulse over `CourtyardDO`. On each client, incoming pulses trigger a soft, key-locked note (stepping gently through a consonant chord voicing rather than repeating the exact same pitch) and emit a warm golden ripple from the tapping silhouette's **Majlis** slot toward the active **Dua Lantern**.
* **Room-Wide Warmth Scaling (No Per-Player Counts)**: As more strangers tap **Say Ameen**, the **Dua Lantern**'s bloom and the **Courtyard**'s Fresnel rim-light warmth intensify smoothly across all silhouettes — mirroring *Journey*'s mutual scarf-charging feel. Never display `"14 people said Ameen"` or show who did/didn't tap; skipping carries zero guilt.
* **Anti-Spam Coalescing**: Cap client taps to once per **Ameen Window** (or apply a calm cooldown) and coalesce bursts arriving within ~120ms into a single lush chord arpeggio so 30 simultaneous players sound like a warm choir, never *Sky*'s chaotic Festival Tech honking.

### 4.3 **Pass Tea & Dates**
Borrowing *Journey*'s *"free money from each other's pockets"* mutual warmth and *Sky*'s hospitality tea tables:
* **1-Tap Courtyard Hospitality Ripple**: Tapping **Pass Tea & Dates** sends a fire-and-forget hospitality wave radiating outward from the player's foreground **Majlis** across the **Courtyard**.
* **Visual & Audio Feedback**: Silhouettes touched by the wave briefly catch a warm amber Fresnel rim shimmer and a tiny rising steam/ember mote, paired with a gentle ceramic-cup/kettle chime locked to the ambient key.
* **Zero Debt**: No "Player X sent you tea — tap to thank!" toast. Receiving tea simply warms your silhouette's ambience; returning hospitality is always voluntary.

### 4.4 **Quiet Mode**
Borrowing the intent of *Sky*'s Do Not Disturb spell while removing its consumable friction and social harshness:
* **Serene Visual Cue**: Toggling **Quiet Mode** (synced ephemerally via `CourtyardDO`) shifts the player's silhouette rim light to a soft, still moonlit/indigo halo — signaling peaceful solitude to others in the **Courtyard** without displaying an unfriendly "DND / Busy" badge.
* **Sensory Sanctuary**: Locally silences all incoming **Say Ameen** / **Pass Tea & Dates** chimes and visual popups, while quietly buffering a soft ambient warmth note (e.g., *"The courtyard shared tea and ameen while you rested"*) only when the player chooses to toggle **Quiet Mode** off.

---

## 5. Primary Sources Cited

1. **Jenova Chen** (thatgamecompany), *"Designing Journey"*, **GDC 2013** (GDC Vault / Game Developers Conference) — removal of player-to-player collision after playtest griefing, proximity scarf charging as mutual warmth, single-button chirp, and nameless robed silhouettes.
2. **Jenova Chen** (thatgamecompany), Interviews & *Journey* Design Postmortems on **Game Developer** (formerly *Gamasutra*) and **GamesIndustry.biz** — loneliness in traditional MMOs, stripping usernames/chat/leaderboards, scarcity of communication, and why 3–4 player prototypes formed cliques while 2-player pairing fostered empathy.
3. **Austin Wintory & Steve Johnson**, *Journey* Audio Design coverage on **Game Developer** — single-button chirp hold-duration modulation and dynamic pitch/harmony locking to the adaptive orchestral score.
4. **John Hughes** (Feel Engineer, thatgamecompany), *"Designing Social Play for Sky: Children of the Light"*, **GDC Summer 2020** (GDC Vault & official GDC YouTube channel) — definition of social play, why goal-oriented play undermines empathy, designing pacing/"boredom" spaces (benches), candles as intentionality currency, Friendship Tree progressive intimacy, and "removing the designer."
5. **thatgamecompany Help Center** (`thatgamecompany.helpshift.com`) — official support documentation on *Sky: Children of the Light* Chat & Message Filters (stricter public filtering on Message Boats, Message Candles, Shared Spaces, and Benches; millisecond word filters, contextual AI moderation, and manual Player Protection team investigations), Friendship Trees, Instruments, and the **Do Not Disturb** spell (update 0.21.0).
6. **thatgamecompany Official Blog & AWS Architecture Case Studies** (`thatskygame.com`, `aws.amazon.com`) — **Festival Tech** crowd instancing (silhouette rendering for distant players, floating visual emotes, and crowd honking behavior during large events) and seasonal/social gathering features.
