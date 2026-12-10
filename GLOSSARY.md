# Project: Caravan

A cozy, zero-guilt Ramadan social presence game where small private groups travel together and gather with their region at shared public hubs. "Project: Caravan" is the working name; the final product name is TBD.

## Places & groups

**Caravan**:
A private, invite-only group of up to 8 people (starting cap 8, usable solo from 1; visual ceiling 8–10 on 9:16 mobile) that a user belongs to one at a time, like a guild; its members see each other's activities. Each member views the **Caravan** either **On the Road** or at the **Campsite** as their own local ambience.
_Avoid_: Party, team, clan, private room

**Caravan Keeper**:
The single host of a **Caravan** (originally its creator) who can rename it, rotate its invite link, and gently remove a member.
_Avoid_: Admin, owner, moderator, guild leader

**On the Road**:
The **Caravan**'s travelling scene — side-scrolling dunes along which the **Caravan** always moves forward.
_Avoid_: Journey screen, overworld

**Campsite**:
The **Caravan**'s resting scene, where its members gather when not travelling.
_Avoid_: Camp, base, home

**Station**:
A regional public hub where users from the same macro-region gather across a five-prayer diurnal cycle, with heightened atmosphere during **Suhoor Glow** and **Iftar Glow**.
_Avoid_: Regional Caravanserai (flavour text only), lobby, server, hub world

**Courtyard**:
A capped instance of a **Station**, arranged into ephemeral **Majlis** seating clusters; when a **Courtyard** is full, incoming users are placed into another **Courtyard** of the same **Station**.
_Avoid_: Shard, room, channel

**Majlis**:
An ephemeral seating cluster inside a **Courtyard**; each player's own **Majlis** is framed closest to the foreground while micro-interactions still resonate across the whole **Courtyard**.
_Avoid_: Group, table, party, sub-room

## Atmosphere & time

**Suhoor Glow**:
The heightened pre-dawn atmosphere at a **Station** leading into and just past Fajr, marked by intensified lantern light, horizon warmth, and a soft minute-level horizon pill.
_Avoid_: Suhoor timer, fasting cutoff

**Iftar Glow**:
The heightened sunset atmosphere at a **Station** leading into and just past Maghrib, marked by golden dusk, brightening lanterns, and a soft minute-level horizon pill.
_Avoid_: Iftar countdown, Maghrib alarm

## Audio & settings

**Master Sound**:
The single on/muted switch for the whole procedural soundscape; muting it rests every ambient bed and cue while leaving the rest of the world unchanged.
_Avoid_: Volume, mute button in the top HUD

**Scene Ambience**:
The local ambient bed of the current scene — **Courtyard** fountain and evening air, **On the Road** desert wind, or **Campsite** hearth crackle — which keeps playing under **Quiet Mode** unless it is off or **Master Sound** is muted.
_Avoid_: Background music, soundtrack

**Social Resonance**:
The incoming social layer of key-locked chimes, the wordless **Warm Hum**, both, or neither; it rests under **Quiet Mode** while **Scene Ambience** continues.
_Avoid_: Notifications, sound effects

**Warm Hum**:
A wordless procedural vocal-formant nasheed swell that accompanies a live **Ameen Window**; it is never a recorded voice and never carries lyrics.
_Avoid_: Nasheed track, vocal clip, singing

## Avatar states

**Avatar State**:
A cozy in-world activity an avatar performs in the scene — never a literal real-life status indicator for the player. An avatar holds one **Avatar State** at a time and keeps its last state whether the player is online or away.
_Avoid_: Player status, online status, presence status, AFK

**Travelling**:
The default **Avatar State** — walking along **On the Road** or strolling and mingling at the **Campsite** or **Courtyard**.
_Avoid_: Idle, default, online

**Resting**:
An **Avatar State** performed in the **Howdah** (**On the Road**) or on cushions (**Campsite** / **Courtyard**); an equal activity open to anyone with no reason asked.
_Avoid_: Exempt, not fasting, benched, away

**Howdah**:
The shaded resting pavilion on the **Caravan** (or cushioned nook at the **Campsite** / **Courtyard**) where an avatar performs the **Resting** state.
_Avoid_: Exempt seat, away bench

**Reading**:
An **Avatar State** depicting the avatar reading Quran or a book by soft lantern light.
_Avoid_: Studying, tilawah mode

**Reflecting**:
An **Avatar State** depicting quiet dhikr or dua posture.
_Avoid_: Praying, meditating

**Cooking**:
An **Avatar State** depicting brewing tea or preparing Iftar/Suhoor at the **Campsite** or **Courtyard** (or tending provisions **On the Road**).
_Avoid_: Kitchen mode, crafting

**Working**:
An **Avatar State** depicting writing, studying, or crafting alongside the group.
_Avoid_: Focus mode, busy, DND

**Quiet Mode**:
An independent ambient-focus toggle (separate from **Avatar State**) that silences incoming social sounds and popups while keeping your local scene ambience alive (unless muted), shows a subtle serene visual cue to others in the room, and quietly queues received hospitality and encouragements until toggled off.
_Avoid_: Do not disturb, invisible, offline mode

## Activities & micro-interactions

**Sit Together**:
An intentional, opt-in shared activity within a **Caravan** — working on one's own thing alongside others, group discussion, or recitation — distinct from merely being present.
_Avoid_: Focus session, co-working session, pomodoro

**Pass Tea & Dates**:
A 1-tap, group-wide hospitality gesture shared with the whole **Caravan** or **Courtyard**; in a **Caravan**, it also warms the **Welcome Kettle** for members who are away.
_Avoid_: Send gift, tip, poke

**Light Lantern**:
An action at a **Station** or **Caravan** (from the dock or by tapping a lantern fixture) that opens the curated intention wheel, lights a **Dua Lantern** in the scene, and queues an **Ameen Window** in that room.
_Avoid_: Post dua, submit prayer, Share Remembrance

**Dua Lantern**:
A curated intention prompt (one of eight icon-first themes, including an unspoken quiet dua) lit to invite others to make dua together; lanterns remain anonymous across a rolling day at a **Station**'s **Courtyard** wall and lantern board, or appear beside a named **Caravan** member **On the Road** and at the **Campsite** with no counts.
_Avoid_: Prayer post, message board, wish lantern

**Ameen Window**:
A brief, softly dimming resonance window opened by **Light Lantern**, inviting present members to **Say Ameen** together with no numeric countdown or penalty for skipping.
_Avoid_: Countdown timer, reaction window, streak prompt

**Say Ameen**:
A 1-tap collective resonance gesture during an **Ameen Window** that scales shared room-wide warmth and chime without showing per-player participation; when tapped on an older **Dua Lantern**, it plays a quiet personal chime and sends a subtle re-kindling shimmer through that lantern.
_Avoid_: Like, upvote, checkmark

**Welcome Kettle**:
The re-entry hospitality moment when a returning **Caravan** member finds their kettle warmed by **Pass Tea & Dates** gestures shared while they were away, expressed through qualitative warmth tiers and a list of recent hosts on pour with no numeric counts or elapsed time.
_Avoid_: Missed gifts, inbox, catch-up reward
