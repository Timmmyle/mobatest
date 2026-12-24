# Environment art brief (for the image tool)

Everything on the map that is not a hero: ground, water, rocks, trees, bushes, minions, monsters, boss, herald, towers, nexus.
It must look like it was drawn by the same hand as the heroes. Look at `art/gorrum/preview.png`, `art/aldric/preview.png` and `art/morghul/preview_skeleton.png` first.

Work group by group, in the order below. Finish and check one group before starting the next. Do not change any hero folder.

## Rules for everything

**Style**
- 16-bit pixel art, 1 pixel = 1 pixel, hard edges, no anti-aliasing, no blur, no gradients, no semi-transparent pixels, no glow.
- The game shows heroes and environment at the same scale. A normal hero is 34 pixels tall. Never draw small and scale up, never draw big and scale down.
- Camera: top-down 3/4 like Stardew Valley. Tall things show their front and a little of their top. Not isometric.
- Light from the top left. Flat shading in 3 tones, 4 at most.
- Creatures, trees, rocks and buildings: dark 1-pixel outline `#1F1A17`, as on the heroes. Bushes and small plants: no outline.
- Ground and water tiles: NO outline, low contrast, few details. The heroes must stand out from the ground, so the ground is always calmer and duller than they are.
- Nothing may look ruled with a ruler or stamped: no straight long edges, no regular saw teeth, no repeated zigzag. Draw in clusters of 3 to 12 pixels, not in single scattered dots.
- Do not paint a shadow on the ground under creatures, trees or buildings. The game adds it.
- No text, no letters, no health bars.

**Team colours**
- Blue team: `#1E3A8A` `#3B82F6` `#93C5FD`. Red team: `#7F1D1D` `#EF4444` `#FCA5A5`.
- They appear ONLY on the files that end in `_blue` or `_red`. Draw the `_blue` file first, then make the `_red` file by replacing exactly these three colours, pixel for pixel. Nothing else may differ.
- The blue monster is cyan and the red monster is orange, so nobody mistakes them for a team.

**Shared palette** (use only these colours, plus the team colours and the extra colours named for a file)
- Outline and darks: `#1F1A17` `#2E2823`
- Stone, warm, taken from Gorrum: `#4A413A` `#635850` `#7C6F64` `#92857A` `#A89A8C` `#C2B6A8`
- Path: `#8A744F` `#A18A60` `#B59E72` `#C9B48A`
- Wood: `#3A2A1C` `#5E4129` `#86603B` `#B08858`
- Grass and leaves: `#24381F` `#35532B` `#426631` `#4F7A3A` `#66913F` `#7FA650` `#A8C86A` (warm olive greens, from Gorrum's moss)
- Water, slightly green and dull: `#2C5068` `#3A657E` `#4A7B92` `#7FAABA` `#D3E4E2`
- Bone, cloth, metal, gold: `#EDE7CF` `#C4BC9C` `#8C8468` `#B4C0CC` `#6F7C8A` `#A86F12` `#E0A526` `#FFDF7A`

**Files**: PNG, transparent background unless the text says "opaque". Saved in `art/env/<group>/`.

> **Decision, 24 December 2026: walls, towers and nexus are BLOCKY** (square boxes with a flat top and a straight front, some broken, cracked or with fallen corners). Trees have one full crown of leaf tufts on a trunk with roots, bushes are three layers of the same leaf tufts, grass is flat with square patches, all in the same hand, drawn by `node art/tools/draw-blocks.mjs`. The descriptions of grass and `bush_floor` (group 1), rocks (group 2), trees and bushes (group 3) and buildings (group 6) below are out of date: do not redraw those files. The first pictures are kept in `art/env/round_version/`. `boulder_*`, `face_left/right` and `top_corner_*` are no longer used.

---

## Group 1 - `ground` (flat tiles, 32x32)

"Seamless" means: placed next to itself or next to any other variant of the same name, on all four sides, no line is visible. No big single detail that would repeat like wallpaper.

| File | Opaque | Content |
|---|---|---|
| `grass_1` ... `grass_4` | yes | Seamless jungle grass, drawn like a painted meadow. Base `#426631`, with soft irregular patches of `#4F7A3A` and `#35532B` made of small blade clusters. The base covers only 60 to 75 percent of the tile. `_1` and `_2` calm, `_3` more blades, `_4` a few tiny leaves. No scattered single dots. |
| `path_1` ... `path_4` | yes | Seamless lane floor: trodden earth with rounded, irregular flat stones of different sizes half sunk into it, NOT brick rows. Base `#A18A60`, stones `#B59E72`, earth in the joints `#8A744F`. `_3` a cracked stone, `_4` a little moss. |
| `base_1`, `base_2` | yes | Seamless floor of the team base: large neat square slabs in stone grey, calmer and cleaner than the path. |
| `water_1` ... `water_3` | yes | Seamless river water, base `#3A657E`, long soft wave clusters of `#4A7B92` running from top left to bottom right, very few light glints. |
| `bush_floor` | yes | Seamless dark ground under the hiding bushes: `#24381F` and `#35532B`. |

Edge overlays: transparent, drawn on top of a tile whose neighbour is grass. The grass hangs over the edge with irregular blades and tongues, 5 to 8 pixels deep.

| File | Content |
|---|---|
| `path_edge_n`, `_s`, `_w`, `_e` | Grass creeping over the path from that side only. Both ends of the strip must continue on the next tile. |
| `path_corner_nw`, `_ne`, `_sw`, `_se` | Small grass tuft in that corner only (about 8x8 pixels). |
| `path_diag_nw`, `_ne`, `_sw`, `_se` | IMPORTANT: the middle lane and the river run diagonally over the map. Grass fills the triangle of that corner, cut along the diagonal of the tile, with the same uneven blades on the cut. Placed on a staircase of tiles, the cuts join into one smooth diagonal edge. |
| `water_edge_n`, `_s`, `_w`, `_e` | River bank from that side: an uneven strip of earth 3 to 6 pixels wide, some pebbles and grass blades hanging over it, then a broken, wavy foam line `#7FAABA` with gaps. No zigzag, no closed white line. |
| `water_corner_nw`, `_ne`, `_sw`, `_se` | The same bank in that corner only (about 8x8 pixels). |
| `water_diag_nw`, `_ne`, `_sw`, `_se` | The same bank cut along the diagonal of the tile, like `path_diag`. Grass fills the corner triangle, then earth, then foam. |

Also: `fountain_blue`, `fountain_red` (192x192, transparent outside the circle): a flat round healing plate on the base floor, seen from above. Stone ring, inner ring in the team colours, a simple star in the middle. Completely flat, the heroes walk on it.

## Group 2 - `rocks` (walls that block the way)

A wall tile is 32x32 on the ground and one tile high: the player sees its top (32x32) and, below it, its front (32x32). Walls are natural grey cliffs with moss, the same stone as Gorrum, not bricks. They must look like Gorrum's body lying on the ground: big rounded blocks, each with a light top-left side, a middle tone and a dark bottom-right side. Never one flat slab.

| File | Size | Opaque | Content |
|---|---|---|---|
| `top_1` ... `top_3` | 32x32 | yes | Seamless top of the cliff: several large flat boulders fitted together, each shaded in 3 tones, dark gaps between them, moss `#4F7A3A` `#7FA650` in some gaps. Base `#7C6F64`, at most half of the tile. |
| `face_1` ... `face_3` | 32x32 | yes | Front of the cliff, seamless to the left and right: 3 to 5 big rounded boulders stacked on each other, different sizes, lit top-left, dark at the foot, some moss hanging from the top. Base `#635850`, darker than the top. No zigzag cracks. |
| `face_left`, `face_right` | 32x32 | no | Front of the cliff at its left and right end: rounded, uneven outline. |
| `edge_n`, `edge_w`, `edge_e`, `edge_s` | 32x32 | no | Overlay for the top: only a 3 to 4 pixel uneven stone rim on that side. `n` and `w` light, `e` and `s` dark. Continues on the next tile. |
| `top_corner_nw`, `_ne`, `_sw`, `_se` | 32x32 | no | A complete top tile whose outer corner is rounded off (about 12 pixels), outside transparent. |

Free-standing rocks in the jungle are one complete picture each, not built from tiles. Irregular groups of 3 to 6 large boulders with moss, uneven outline, filling the ground area. Bottom of the canvas = front edge on the ground.

| File | Canvas | Ground area |
|---|---|---|
| `boulder_2x2` | 64x96 | 2 tiles wide, 2 deep |
| `boulder_2x3` | 64x128 | 2 wide, 3 deep |
| `boulder_3x2` | 96x96 | 3 wide, 2 deep |

## Group 3 - `plants` and small things

Bottom centre of the canvas = the point where it stands on the ground. Every picture is centred left to right and touches the bottom row.

| File | Canvas | Content |
|---|---|---|
| `tree_1`, `tree_2` | 64x88 | Large leafy trees. Crown of 5 to 8 separate leaf clumps with an uneven, leafy outline, light top-left, dark below. The crown hides most of the trunk: only 12 to 16 pixels of trunk are visible, with roots spreading at the foot. Two different shapes. They stand on top of the cliffs. |
| `tree_pine` | 48x88 | Dark conifer: 4 to 5 drooping, uneven branch layers, short trunk with roots. No plain triangles. |
| `tree_dead` | 56x72 | Bare twisted tree, for the area around the boss. |
| `bush_1` ... `bush_3` | 48x44 | Tall wild grass and leaves that a hero hides in. A loose clump, wider in the middle, with long blades of different length leaning left and right, bright tips `#A8C86A`, dark foot. NO outline and no straight line at the left, right and bottom side: placed every 32 pixels, the clumps overlap by 16 pixels and must read as one hedge without seams. |
| `tuft_1`, `tuft_2` | 12x10 | Small grass tufts. |
| `flower_white`, `flower_yellow` | 10x10 | Small flowers. |
| `mushroom` | 12x12 | Two small brown mushrooms. |
| `stone_1`, `stone_2` | 16x12 | Small loose stones. |
| `log` | 36x18 | Fallen mossy trunk. |
| `reed` | 16x28 | River reeds. |
| `lily` | 14x8 | Lily pad, flat on the water. |
| `crystal_shard` | 16x20 | Small violet rift crystal, for the area around the boss. Extra colours `#36204F` `#7D4FA8` `#B48AE0`. |

## Group 4 - `minions`

Two views of each: `_front` looks to the bottom right, `_back` looks to the top right. Left views are mirrored by the game. One complete picture per view, body and weapon together, feet at y=44, centred at x=24 on a 48x48 canvas. Standing in a ready pose, legs slightly apart. The game moves the picture itself.

They are small soldiers, about 24 pixels tall, clearly smaller and simpler than a hero: big helmet, short body, no face details except the eyes. Seen from far away, the team colour is the first thing the player notices: about a third of the picture.

| File | Content |
|---|---|
| `melee_front_blue`, `melee_back_blue`, `melee_front_red`, `melee_back_red` | Foot soldier: iron pot helmet with a plume in team colour, tunic in team colour, short sword, small round wooden shield with a team colour centre. |
| `ranged_front_blue`, `ranged_back_blue`, `ranged_front_red`, `ranged_back_red` | Apprentice mage: pointed hood and robe in team colour, short wooden staff with a light crystal. A slimmer shape than the foot soldier. |
| `bolt_blue`, `bolt_red` | 14x8: small magic bolt flying to the RIGHT, tail on the left. |

## Group 5 - `monsters` and the herald

Same two views as the minions: `_front` (bottom right) and `_back` (top right), one complete picture each. Feet touch the "feet" line, the body is centred at half the canvas width. No team colours except for the herald.

### How to draw a creature (the first version failed on this)

The first version was built from an ellipse for the body, rectangles for the legs and one straight diagonal line as shading. That looks stupid. For every creature:
- **No primitives.** Do not use ellipse, circle or rectangle functions for body parts, and do not fill a whole body with one diagonal light/dark cut. Write each body part as its own hand-made outline (a polygon with many uneven points, or rows of pixels).
- **Legs have joints.** Thigh, knee, shin, foot: wide at the top, narrow at the joint, wider again at the foot, with toes, claws or an uneven rock edge. The legs bend and are not all the same: the near legs are bigger, lower and lighter, the far legs smaller, higher and darker. A leg that is a straight column is an error.
- **Pose.** Weight forward, shoulders higher than the hips, head pushed forward or raised. It is ready to attack, never standing like a table.
- **Face.** The head has a brow, a snout or jaw and deep-set eyes under the brow. In `_front` the face is the clearest part of the picture. In `_back` no face is visible.
- **Shading follows the form.** Every part (head, chest, shoulder, thigh, each rock) has its own light top-left side and dark bottom-right side, as each rock of Gorrum's arm does. Parts in front are separated from those behind by a dark line or shadow.
- **Silhouette test.** Fill the picture with black. It must still be clear what creature it is, where its head is and where it looks. If not, redraw it.
- `_back` is a new drawing seen from behind, not the front picture with another head.

### The creatures

| File (`_front`, `_back`) | Canvas | Feet y | Size of the drawing |
|---|---|---|---|
| `stonebeast_big` | 64x64 | 60 | about 44 wide, 42 tall |
| `stonebeast_small` | 48x48 | 44 | about 26 wide, 26 tall |
| `lava_demon` | 80x80 | 74 | about 58 wide, 60 tall |
| `crystal_golem` | 80x80 | 74 | about 58 wide, 64 tall |
| `rift_dragon` | 176x152 | 144 | about 150 wide, 130 tall |
| `herald_..._blue`, `herald_..._red` | 80x72 | 66 | about 66 wide, 56 tall |

**`stonebeast_big`, `stonebeast_small`** - "Bầy Thú Đá", a camp of one big and two small. They are wild little cousins of Gorrum: stone golems on TWO legs, built from separate rocks like him (look at `art/gorrum/`), but overgrown by the jungle.
- Thick moss covers more than half of the body: a heavy moss cap over the head and shoulders like a fur cape, its lower edge hanging down in uneven tongues over the chest and arms. Use `#35532B` `#4F7A3A` `#7FA650` `#A8C86A` in clusters. Bare stone shows only on the face, the fists, the belly and the feet.
- Big: hunched and wide, no neck, long arms of 3 rocks each with heavy fists nearly touching the ground, short bent legs of two rocks, a small fern and two mushrooms growing on one shoulder. Eyes `#FFDF7A` deep in the shadow under the moss.
- Small: a cub of the same kind, about half the height. Big head, short arms, stubby feet, a moss cap like a wild mop of hair with one sprout on top. Cheeky, not cute.
- They must not be mistaken for the hero Gorrum: much greener, more hunched and smaller than he is.

**`lava_demon`** - "Quỷ Nham Thạch". The idea is right, improve it. A demon of broken black basalt plates over glowing lava.
- Hunched forward, huge shoulders, thin waist, one fist raised and one low. The arms have an upper arm, elbow, forearm and a big clawed fist. The legs are bent, with knees and broad cracked feet.
- Two thick curved horns with bright tips, a heavy brow, narrow burning eyes, an open jaw with lava inside.
- Lava cracks run BETWEEN the plates over chest, arms and legs, hottest in the middle of the chest (`#FFD35A` inside, `#FF9A2E`, `#D9541A` at the rim). Small flames on the shoulders and back. About one fifth of the picture glows. `_back`: a glowing crack along the spine.
- Extra colours `#2A1512` `#7A2A12` `#D9541A` `#FF9A2E` `#FFD35A`.

**`crystal_golem`** - "Linh Thạch Lam". Start again from nothing: the first one is a pile of crystals, not a creature. It is a floating guardian of ice-blue crystal and stone.
- It has a clear figure: a head, wide shoulders, a chest, two arms, and a body that ends in a point instead of legs, the lowest tip 4 pixels above the feet line.
- Head: a narrow angular mask of dark stone with two bright slanted eyes, and a crown of 5 crystal spikes of different length behind it.
- Shoulders: a large cluster of 3 to 4 sharp crystals on each side, pointing up and outward, not symmetrical.
- Chest: plates of Gorrum's grey stone broken open, a bright faceted crystal heart inside.
- Arms: large floating forearms of crystal, separated from the shoulders by a small gap, with hands of three long pointed fingers. One hand is raised as if casting a spell, one is low.
- Lower body: long crystals getting narrower downward like a torn robe, plus 3 or 4 loose splinters floating around it.
- Every crystal is a long six-sided shard with a light, a middle and a dark facet and one bright edge. They lean in different directions. No row of equal cones.
- Extra colours `#0F3B46` `#17758A` `#22B8CF` `#8DEBF5` `#E6FDFF`.

**`rift_dragon`** - "Ma Long Vết Nứt", the boss, the most impressive picture of the game. Majestic and threatening, like the dragon on the cover of a fantasy game, not a pig with wings.
- Pose: chest raised, long S-shaped neck, the head high above the shoulders looking down at the player. Front legs planted wide with bent elbows and big claws, strong hind legs with folded thighs. The long tail sweeps around one side to the front and ends in a crystal blade.
- Wings half open and raised behind the body, wider than the body: a visible arm, 4 long finger bones with a claw at the wrist, dark skin between them with a ragged, torn lower edge.
- Head: a long wedge-shaped snout, open jaw with teeth, two big horns swept back plus smaller spikes along the jaw, a strong brow, eyes burning in `#F0ABFC`.
- Body: lighter belly plates across the throat and chest, rows of scale clusters on neck and thighs, violet crystals growing along the whole spine from neck to tail, tall at the shoulders and smaller towards the tail. One jagged glowing rift across the chest.
- `_back`: seen from behind, wings spread wide, crystals along the spine in the middle, the neck turned so that the horns and the back of the head are visible.
- Extra colours `#170C24` `#2E1A47` `#4F2F78` `#7D4FA8` `#B48AE0` `#F0ABFC`.

**`herald_front_blue`, `herald_back_blue`, `herald_front_red`, `herald_back_red`** - "Sứ giả Vết Nứt". Start again: the first one looks like a small pig. It is a young rift dragon without wings, a living battering ram that breaks towers.
- Pose: charging. Low, long and muscular like a rhinoceros and a lizard in one. Shoulders much higher than the hips, head lowered, one front leg stretched forward, the hind legs pushing off, the tail straight out behind.
- Head: a thick bone plate on the forehead like a ram, one massive horn curving forward from the nose, two short ones behind it, a strong jaw, glowing eyes. Clearly the same family as the boss.
- Violet scales with a lighter belly, a row of crystals from the neck to the tail.
- Team colour: a broad armoured collar and a cloth over the back with a gold border and a torn, waving lower edge. The cloth follows the curve of the back. It is no flat rectangle. Team colour covers about a quarter of the picture.
- Extra colours as for the boss.

## Group 6 - `buildings`

Front view only. The game does not mirror or turn them. Bottom centre of the canvas = the middle of the front edge on the ground.

| File | Canvas | Content |
|---|---|---|
| `tower_blue`, `tower_red` | 56x104 | Defence tower: round tower of warm grey stone, wider foot (about 40 wide), slim shaft (about 28 wide), a crown of battlements, and on top a large pointed crystal in team colours in a gold holder. One long team banner on the front. About 96 tall. |
| `tower_ruin` | 56x40 | The destroyed tower: broken stump and rubble, a dull grey crystal splinter. No team colour. |
| `nexus_blue`, `nexus_red` | 128x168 | The main building of a team, the target of the game: a wide round stone temple with steps in front (foot about 104 wide), four short pillars with gold tops, and between them a huge floating crystal in team colours. Two team banners. About 156 tall. |
| `nexus_ruin` | 128x72 | The destroyed nexus: broken pillars, rubble, dull grey crystal pieces. No team colour. |
| `tower_bolt_blue`, `tower_bolt_red` | 24x14 | Heavy magic bolt of the tower, flying to the RIGHT, tail on the left. |

---

## Check before you say a group is finished

Write a small script that checks, do not judge by eye only:
1. Every file of the group exists, with exactly this name and canvas size.
2. In every ground, rock top and rock face tile, no single colour covers more than 75 percent of the pixels (`base_` and `bush_floor`: 85 percent).
3. Every pixel is fully opaque or fully transparent, and only allowed colours are used.
4. Files marked opaque have no transparent pixel.
5. `_blue` and `_red` have the same shape and differ only in the three team colours.
6. Creatures stand on their feet line and are centred, plants and buildings touch the bottom row.
7. Seamless tiles: draw a random 8x8 field of all variants of one name and look at it. No visible grid.

**Previews** (scaled 4x, nearest neighbour), in `art/env/<group>/`:
- `preview.png` for every group: all its pictures side by side, with `art/aldric` assembled next to them for size.

**Last step**, `art/env/preview_map.png`: one scene of 24x16 tiles, scaled 2x, built only from the finished files: a path with grass on both sides, a river crossing it, cliffs with trees on top, a hedge of bushes, one tower of each team, a wave of minions, all monsters, Gorrum and Aldric. The river and one path run DIAGONALLY, one tile per step, as in the real map. Everything must look like one game, and the heroes and minions must be the first things the eye sees. Correct the files if they do not.
