# Hero art brief (for the image tool)

Work on the heroes the user names, one after the other: finish and check all files of one before starting the next. Use `art/gorrum/` as the reference for style, camera and file layout.

## Rules for every hero

**Style**
- 16-bit pixel art, 1 pixel = 1 pixel, hard edges, no anti-aliasing, no blur, no gradients, no semi-transparent pixels.
- Camera: top-down 3/4 like Stardew Valley, the top of the head slightly visible. Not isometric.
- Dark 1-pixel outline, flat shading in 3 tones, light from the top left on every part.
- Use only the palette of the hero (listed below). No bright blue `#3B82F6` or bright red `#EF4444`: those are the team colours.
- Readable at a small size: big head, clear silhouette, few details.

**Size (normal hero, smaller than Gorrum)**
- Assembled figure about 34 pixels tall, about 24 wide without the weapon.
- Head about 14 wide x 13 tall. Torso about 14 wide x 14 tall. Arm about 5 wide x 12 tall. Leg with boot about 6 wide x 9 tall.

**Files**: PNG, transparent background, saved in `art/<hero id>/`

| File | Canvas | Content |
|---|---|---|
| `head_front`, `head_back`, `head_side`, `head_front_diag`, `head_back_diag` | 64x64 | Head with hair, hat or hood. No face in the back views. |
| `body_front`, `body_back`, `body_side`, `body_front_diag`, `body_back_diag` | 64x64 | Torso only: no head, arms, legs or weapon. Complete behind the head, no hole. |
| `arm` | cropped | One arm hanging straight down, shoulder at the top, closed hand at the bottom. |
| `foot` | cropped | One short leg with its boot, toes to the right. |
| `weapon` | 64x64 | Weapon alone, pointing RIGHT, the grip (where the hand holds it) exactly at x=32, y=32. |
| extra files | cropped | Listed per hero. Projectiles point RIGHT. |

- `side` looks to the right. `front_diag` is turned to the bottom right, `back_diag` to the top right. Left views are mirrored by the game, do not draw them.
- Head and body files: each part at its real position, so stacking `head_X` over `body_X` rebuilds that view. The soles touch y=60, the figure is centred at x=32.
- The torso overlaps the top 2 pixels of the legs, so no gap shows.

**Also save**
- `joints.json`: for each of the 5 views, the position on the 64x64 canvas of both shoulders (top centre of the arm image) and both soles (bottom centre of the foot image), left on screen first:
  `{ "front": { "shoulders": [[24,40],[40,40]], "soles": [[28,60],[36,60]] }, "back": {}, "side": {}, "front_diag": {}, "back_diag": {} }` (fill in every view)
- `preview.png`: the 5 views assembled side by side with the weapon in the right hand, scaled 8x.

**Order of work**
1. Draw the front view and save `preview_front.png` (scaled 8x). Stop for the user's approval, unless the user asked for several heroes in one go: then check it yourself against the brief and continue.
2. Then export all files. Check that every file exists, has the right canvas size and only uses the palette colours.

---

## aldric - Aldric, holy knight (fighter, world of Light)
Brave, upright, honest young knight. Sturdy build, slightly wider shoulders than the others.
- Head: short sandy-brown hair, open face, determined look, thin gold circlet. No closed helmet.
- Body: ivory-white plate armour with gold trim, a gold sun emblem on the chest, brown belt. Large round shoulder plates. Back view: short ivory cape with a gold border, painted on the torso.
- Arm: white armoured sleeve, gold cuff, brown glove. Leg: white greave, brown boot.
- `weapon`: broad straight longsword, pale steel, gold crossguard, about 24 pixels long.
- Extra: `shield` (about 13x15): small ivory shield with a gold sun, front view.
- Palette: `#1F1A17` `#5B3A22` `#8C5A32` `#C89B5E` `#F0C9A0` `#8A8577` `#C9C3B0` `#F7F2E3` `#A86F12` `#E0A526` `#FFDF7A` `#6F7C8A` `#B4C0CC` `#E8EEF3`

## kage - Kage, shadow ninja (assassin, Eastern world)
Silent, quick, dangerous. The slimmest silhouette of all, slightly crouched, knees bent.
- Head: dark hood and face mask, only a strip of skin with two narrow jade-green eyes, thin metal forehead plate.
- Body: tight near-black purple outfit, crossed straps on the chest, jade-green sash at the waist. Long jade scarf around the neck; in the back views its two tails hang down the back.
- Arm: wrapped forearm, fingerless glove. Leg: wrapped shin, split-toe shoe.
- `weapon`: short straight ninja blade, dark handle, about 16 pixels long, held in one hand.
- Extra: `dart` (13x13): four-point steel shuriken with a purple centre.
- Palette: `#120C1C` `#2E1F47` `#473066` `#6A4C93` `#0E5A4C` `#16A085` `#5FD9BC` `#E3B892` `#B98560` `#4B5563` `#9CA3AF` `#E5E7EB`

## pyra - Pyra, fire mage (mage, world of Light)
Confident, hot-tempered young woman from the light academy. She must look clearly different from Aldric: orange and dark red, not gold and white.
- Head: big flame-shaped hair, orange with yellow tips, swept upwards, amber eyes, small confident smile.
- Body: dark maroon academy robe with orange trim, wide collar, gold clasp shaped like a flame. The robe flares at the bottom and ends above the ankles, so the feet stay visible.
- Arm: wide robe sleeve with an orange edge, bare hand. Leg: dark stocking, brown pointed shoe.
- `weapon`: dark wooden staff about 28 pixels long, a glowing orange crystal in a gold claw at the right end, grip in the middle.
- Palette: `#24100E` `#4A1518` `#7A2320` `#A8371F` `#E8641B` `#FF9A2E` `#FFD35A` `#FFF3B8` `#F2C29B` `#C98A63` `#4B2E1E` `#7B4F2E` `#D9A21B`

## elara - Elara, elf archer (marksman, Wild world)
Calm, light-footed forest hunter. Slim, straight posture.
- Head: long pale-blonde hair in a braid, long pointed ears clearly sticking out on both sides, thin leaf headband, green eyes. In the back views the braid hangs down.
- Body: leaf-green tunic with a brown leather chest guard and belt, short leaf-shaped cape. Back views: brown quiver with 3 white-feathered arrows across the back.
- Arm: bare upper arm, brown leather bracer. Leg: brown trousers, soft high boot.
- `weapon`: elegant curved wooden bow, about 26 pixels tall, held upright: string on the left, curve towards the right, grip at x=32, y=32. No arrow on it.
- Extra: `arrow` (about 18x5): wooden arrow, steel tip on the right, white feathers.
- Palette: `#1A1F14` `#24502B` `#3B7D3F` `#74B04F` `#B9DB7C` `#4A2F1D` `#7A5230` `#AD7F4C` `#F3CFA8` `#CF9A70` `#B8923E` `#E9CF7A` `#FFF4C4` `#D5DBE0`

## thietnguu - Thiết Ngưu, iron monk (tank, Eastern world)
Huge, calm, immovable warrior monk ("Iron Bull"). The widest hero after Gorrum, but clearly human.
- Size: larger than the normal hero: about 38 tall, about 32 wide. Head about 14 wide x 13 tall, torso about 22 wide x 17 tall, arm about 7 wide x 14 tall, leg about 8 wide x 9 tall.
- Head: shaved head with six small dots on the forehead, thick black eyebrows, short black beard, stern look. Back views: bare skull and thick neck.
- Body: saffron-orange monk robe hanging over one shoulder, the other half of the chest bare and muscular, wide dark red sash, necklace of big wooden prayer beads. Back views: the robe crosses the back diagonally, the beads show around the neck.
- Arm: bare muscular arm, bronze bracer, big closed fist. Leg: loose brown trousers, white shin wraps, black cloth shoe.
- No `weapon` file: he fights with his fists.
- Palette: `#24130C` `#5A2A12` `#A8480F` `#D9701A` `#F5A03A` `#FFD08A` `#7A1F1F` `#A83A2E` `#8E5A3A` `#C98A5E` `#EDB98A` `#7A5520` `#C2923A` `#E8DCC0`

## ragna - Ragna, tribal hunter (fighter, Wild world)
Fierce, athletic woman of a hunting tribe. She must look clearly different from Elara: brown, bone and red, almost no green, no pointed ears.
- Head: wild dark-red hair tied high in a short ponytail, leather headband with two feathers (white, dark red) on one side, two stripes of white war paint on the cheeks, fierce smile.
- Body: brown leather and fur top, thick pale fur collar on the shoulders, belt with a bone buckle, short fur skirt split in the middle, small green cloth hanging from the belt. Back views: the fur collar is bigger, the ponytail hangs over it.
- Arm: tanned bare arm, leather wraps on the forearm, closed hand. Leg: fur boot tied with straps.
- `weapon`: hunting spear about 40 pixels long, wooden shaft, broad steel tip on the right, a small dark red cloth tied under the tip, grip in the middle.
- Extra: `javelin` (about 26x7): shorter throwing version of the same spear, tip on the right.
- Palette: `#1E140F` `#4A2C1C` `#7A4B2C` `#A9744A` `#E0A878` `#B97A50` `#5C1A1A` `#943024` `#C9563A` `#B8A98C` `#E9DFC8` `#3F6B3A` `#7F8B94` `#D3DBE0`

## vesk - Vesk, abyss wraith (assassin, Abyss world)
A silent ghost with claws, hunched forward. He must look clearly different from Kage: no sword, no scarf, no human face, torn cloak.
- Head: large pointed hood, pitch black inside, only two narrow glowing magenta eyes. The tip of the hood bends backwards. Back views: closed hood only.
- Body: long ragged dark-violet cloak with torn points at the bottom, small bone clasp at the neck, faint violet light at the edges. It ends above the feet, so the feet stay visible.
- Arm: thin dark arm in torn cloth, ending in a hand with three long pale claws pointing down (arm with claws about 6 wide x 16 tall). The claws belong to the `arm` file.
- Leg: thin dark leg wrapped in rags, pointed foot.
- No `weapon` file: the claws are his weapon.
- Palette: `#0D0814` `#1E1230` `#36204F` `#553377` `#7D4FA8` `#B48AE0` `#E05CE0` `#FFB3FF` `#4A4458` `#A89FB8` `#ECE6F5`

## nguyetco - Nguyệt Cơ, ice mage (mage, Eastern world)
Cold, graceful moon lady. She must look clearly different from Pyra: calm vertical shapes, pale colours, long straight dark hair.
- Head: long straight blue-black hair with a top bun, silver crescent-moon hairpin, pale skin, thin pale-cyan eyes, small red mark between the eyebrows. Back views: the hair falls straight down to the middle of the back.
- Body: white and pale-rose eastern long dress (hanfu) with crossed collar, wide rose sash with a small ice crystal, pale-cyan snow pattern along the lower edge. It flares a little and ends above the feet.
- Arm: very wide white sleeve, getting wider towards the hand, rose edge, small pale hand. Leg: white stocking, small rose slipper.
- `weapon`: thin silver staff about 30 pixels long, a large crescent moon at the right end holding a pale-cyan ice crystal, grip in the middle.
- Extra: `ice_shard` (about 17x7): sharp ice crystal, tip on the right.
- Palette: `#1A1B2E` `#2B2F4F` `#48507A` `#F7DCD0` `#D9A79B` `#C9808A` `#E8A9A0` `#FAD9D3` `#D5DCEB` `#FFFFFF` `#7FB8CC` `#B5E8F2` `#8B93A6` `#B03048`

## rex - Rex, mercenary gunner (marksman, Machine world)
Tough, cocky soldier for hire from a machine city. Stocky build with a heavy gun.
- Head: dark army cap with a short brim, round cyan goggles over the eyes, square jaw with stubble, crooked grin. Back views: cap, goggle strap, short brown hair.
- Body: dark grey-blue combat vest over an olive shirt, steel plate on the chest, belt of brass bullets worn diagonally from the shoulder to the hip, pouches at the waist. Back views: small square backpack with a cyan light.
- Arm: rolled-up olive sleeve, bare forearm, black fingerless glove. Leg: dark cargo trousers, heavy steel-toed boot.
- `weapon`: heavy short machine gun about 26 pixels long, muzzle on the right, drum magazine below, small cyan light on the side, rear grip at x=32, y=32 (most of the gun is to the right of the grip).
- Extra: `bullet` (about 9x3): glowing brass tracer, tip on the right. `grenade` (about 9x11): olive hand grenade with a steel pin.
- Palette: `#12161C` `#262E38` `#434F5E` `#6E7C8C` `#A9B6C2` `#3C4526` `#66733C` `#8F9E58` `#E2B08A` `#B37F5C` `#5A3B28` `#8A6420` `#E0B040` `#1593A8` `#5CE6F2`

## atlas7 - Atlas-7, guardian robot (tank, Machine world)
Huge, friendly, unstoppable protector machine. As wide as Thiết Ngưu but all metal, boxy shapes, clearly not human.
- Size: larger than the normal hero: about 38 tall, about 32 wide. Head about 14 wide x 11 tall, torso about 22 wide x 18 tall, arm about 8 wide x 15 tall, leg about 8 wide x 9 tall.
- Head: low rounded steel helmet without a neck, one wide glowing cyan visor strip instead of a face, short antenna on one side. Back views: plain helmet with two small vents, no visor.
- Body: broad blue-grey armour plates, round glowing cyan core in the middle of the chest, two yellow-black warning stripes at the waist, big square shoulder blocks. Back views: power pack with two exhaust pipes and a small cyan light.
- Arm: thick mechanical arm, dark elbow joint, heavy square steel fist. Leg: short piston leg with a wide flat metal foot.
- No `weapon` file: he fights with his fists.
- Extra: `hook` (about 17x13): three-finger steel claw, open towards the right, short dark socket on the left where the chain starts (do not draw the chain).
- Palette: `#10151C` `#232D38` `#3D4B5A` `#5F7183` `#8C9FB0` `#BECBD6` `#EAF1F5` `#0F6E7C` `#22B8CC` `#9CF3FA` `#7A5A10` `#E3B52C`

## kharzul - Kharzul, demon blade (fighter, Abyss world)
A furious demon swordsman who grows stronger as he bleeds. He must look clearly different from Aldric (dark, horned, ragged, no shield) and from Vesk (broad body, visible face, no cloak).
- Head: dark red demon face, two big curved black horns sweeping up and back, burning yellow eyes, bared fangs, short wild black hair. Horns may add 5 pixels to the height. Back views: horns and hair only.
- Body: bare muscular dark red chest with two glowing orange cracks, one spiked black iron shoulder plate (on the figure's right shoulder), broad black belt with a bone skull, torn black waist cloth. Back views: glowing crack along the spine, the same shoulder plate mirrored to the correct side.
- Arm: muscular dark red arm, black iron bracer, clawed closed hand. Leg: black torn trousers, iron boot.
- `weapon`: heavy jagged greatsword about 32 pixels long and 6 wide, black steel with a glowing orange-red edge, bone crossguard. The grip is near the left end: about 25 pixels of the sword are to the right of x=32.
- Palette: `#140A0C` `#2B1216` `#4F161C` `#7D2026` `#A83434` `#D05A48` `#26262E` `#454552` `#73737F` `#E8571C` `#FFA136` `#FFE27A` `#CFC2A4` `#F0E8D2`

## ion - Ion, assassin android (assassin, Machine world)
Slim, fast, emotionless android. He must look clearly different from Kage (white and teal, smooth plates, no cloth) and from Atlas-7 (thin, human proportions).
- Head: smooth white helmet with a pointed back, black glass face plate with two short glowing teal eye lines, no mouth, no hair. Back views: white shell with one teal line down the middle.
- Body: slim white armour plates over a black flexible suit, small teal triangle light on the chest, thin teal lines at the ribs. Back views: two small fins between the shoulder blades and a teal line along the spine.
- Arm: slim black arm with a white forearm plate, black hand. Leg: black leg, white shin plate, pointed foot.
- `weapon`: laser sword about 22 pixels long: short dark grip, straight glowing teal blade with a white core, one-pixel hard edge, no blurred glow.
- Extra: `trap` (about 17x11): flat round steel trap lying on the ground seen in 3/4 view, four short prongs, teal light in the centre.
- Palette: `#0E1216` `#1E262D` `#36424C` `#5D6B77` `#93A2AD` `#C8D3DA` `#F6FAFB` `#0B5F5C` `#14A89E` `#4FE8D8` `#D2FFF8`

## morghul - Mor'Ghul, necromancer (mage, Abyss world)
Old, bony, sinister master of the dead. He must look clearly different from Vesk (visible skull mask, green light, bones) and from the other two mages.
- Head: pale skull mask with two sickly green glowing eyes, under a dark green-black hood with a crown of three short bone spikes. Back views: closed hood with the three spikes.
- Body: long narrow black-green robe, collar of small rib bones, belt with a hanging green soul lantern, ragged lower edge ending above the feet. Back views: a spine of small bones down the back.
- Arm: wide dark torn sleeve, thin bony pale hand. Leg: dark rags, thin pointed shoe.
- `weapon`: crooked dark wooden staff about 32 pixels long, a small horned skull at the right end with green fire in its eyes, grip in the middle.
- Extra: `skeleton` (64x64 canvas, soles on y=60, centred at x=32): one complete small skeleton warrior about 26 tall, looking to the bottom right, rusty short sword, green eyes. `soul` (about 13x9): small green ghost flame flying to the right, tail on the left.
- Palette: `#0B100D` `#18231C` `#2A3B2E` `#435A44` `#6B8263` `#3A2A1C` `#614730` `#8C8468` `#C4BC9C` `#EDE7CF` `#2F8A2B` `#6FDB3C` `#D4FF9A`

## lumen - Lumen, holy gunner (marksman, world of Light)
Calm, kind sharpshooter of the church of light. She must look clearly different from Aldric (light long coat, no plate armour), Elara (no ears, no green) and Rex (slim, elegant, long rifle).
- Head: short silver-white bob hair, a thin gold halo ring floating 2 pixels above the head (part of the head files), calm golden eyes, light skin. Back views: hair and halo.
- Body: long white coat with gold edges and a high collar, sky-pale lining, gold cross-shaped star on the chest, thin brown belt. The coat ends above the feet and is open at the front. Back views: two small stylised gold wings embroidered on the coat, a slit in the middle.
- Arm: white sleeve with a gold cuff, white glove. Leg: pale grey trousers, white boot with a gold toe.
- `weapon`: long elegant rifle about 34 pixels long, ivory-white body, gold barrel with a small star-shaped muzzle on the right, pale-yellow light crystal in the middle. Rear grip at x=32, y=32, about 26 pixels of the gun are to the right of the grip, short stock to the left.
- Extra: `light_bolt` (about 15x5): pointed bolt of golden light, tip on the right, hard edges.
- Palette: `#2A2320` `#6B4A30` `#A87F5A` `#F2CDAA` `#D3A17E` `#8E8F9C` `#BFC3CF` `#E4E8EF` `#FFFFFF` `#9A6B12` `#D9A21F` `#FFD95C` `#FFF4B8` `#CFE6F2`
