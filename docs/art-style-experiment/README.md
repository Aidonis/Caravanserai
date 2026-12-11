# Paper-cutout travelers

The 2D art-direction experiment for the Caravan: Paper Mario style flat cutouts
instead of the faceted 3D silhouettes. Travelers are now sliced from a single
drawn sheet rather than modelled.

## See it

```bash
npm run dev
```

Then open `/?bots=0&art=sprites`, tap **Caravan**, then **1-Tap Demo Caravan**.
Drop `art=sprites` for the faceted mesh look, so both are always comparable.
`document.body.dataset.avatarArt` reports which sheet is live.

## The pipeline

`assets/art/traveler-chibi-sheet.jpg` is one character in eight drawn poses:
four walk frames on the top row, four seated poses on the bottom.

```bash
node scripts/slice-chibi-sheet.mjs
```

That script floods the white paper away from the sheet border, so the ink outline
seals each figure and cream cloth survives the fill. It then finds every
silhouette by connected component (so a pose that drifts off the quarter grid is
never clipped), trims to the outline, and repacks the poses into two atlases at a
shared scale with a shared sandal baseline:

- `public/sprites/traveler-walk.png` — four stride frames
- `public/sprites/traveler-sit.png` — four seated poses
- `docs/art-style-experiment/sliced-atlases.png` — the review contact sheet

Re-run it whenever the source sheet changes.

## How it renders

`src/client/scene/avatar-sprite.ts` is a drop-in for `createAvatarMesh`: same
group origin (the sandals), same `userData` hooks, so placement, lanes, labels
and hit targets are untouched. A traveler is one `PlaneGeometry` with an
unlit `MeshBasicMaterial`; frames step by moving the plane's UV window across the
atlas, and each avatar shares the atlas texture. Seated travelers hold one pose.

`?art=sprites` reaches the scene as `artMode: "sprite"` through
`createCaravanRoadScene`, which also disables the additive companion aura and
stands the sheets 10% smaller so eight travelers still read apart.

## Findings

- Paper cutouts sit naturally in this world: the renderer is orthographic and the
  background is already flat painted plates, so nothing about the camera fights
  the flatness.
- `paper-caravan-sprites-crop.png` vs `paper-caravan-mesh-crop.png` is the
  side-by-side: the cutouts read at a glance where the faceted meshes read as
  dark shapes.
- Only one drawn character exists, so all travelers share a face and palette.
  Differentiating the roster needs either more drawn sheets or a recolour pass.
- Eight wide cutouts crowd the procession columns more than the narrow cones did.
  This is a layout question, not an art one.
- The campfire's additive glow (`campsite-scene.ts:199`) washes out any cutout
  standing in front of it; a paper figure needs the fire glow drawn behind the
  avatars rather than over them.