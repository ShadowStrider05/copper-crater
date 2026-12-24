# Copper Crater

A browser FPS by WildHavenGames Studio. Play at https://coppercrater.pages.dev

- `public/` the game (three.js, plain JavaScript modules)
- `lobby/worker.js` the public match list and player introductions (a Cloudflare Worker with one Durable Object)

Online matches are player-hosted: the host's game runs the match and players connect to the host directly.

In Frontline, attackers can always respawn at HQ or choose an active rally placed by their squad leader. One human attacker leads automatically; multiple human attackers can vote from the pause menu, and a bot only leads an all-bot attacking team.

In Frontline and Team Deathmatch, use the rear of a friendly 4x4 to change your kit for the current life and resupply. Each 4x4 starts with one of each gun and compatible accessory per gun, 2,000 rounds per non-rocket caliber, five of each RPG rocket type, and ten of each consumable. Swapped weapons and accessories go back into that vehicle's stock; ammo and consumables run down as players take them.

Each side also has three ammo trucks (6x6s with an armoured cab, a roof gun on the hatch and a bed full of ammunition). Each carries two of every gun and accessory, 20 of each RPG rocket, 3,000 rounds of each common calibre (600 of .50 and .338, 60 of 40 mm) and 20 of each consumable. Stand beside its load bed or behind it and it tops you up, a magazine per weapon and a grenade each second; at the tailgate the loadout screen opens as at a 4x4. The load in the bed visibly shrinks as it empties, and it fills back up while the truck is parked at its HQ; in Operations that refill is paid from the side's budget (600 for a full load of rounds and gear, 40 a gun). The trucks are full of explosives: one that is destroyed goes up in a blast that grows with its load (up to about 24 m), then keeps cooking off. Bots short of rounds walk over to a parked friendly truck. It drives like a heavy truck (about 88 km/h on roads, 60 across country) with the same keys and inside view as the 4x4; a destroyed truck is replaced at HQ after 90 seconds (outside Operations).

## Calder Basin (20 x 20 km, Operations only)

The biggest map: a 20 km square valley with the city of Calder in the middle, about 3 km across on both banks of the river. Frontline and Team Deathmatch can't be started on it (the menu and the lobby only offer Operations there).

- **The city** (`public/js/basin.js`): a street grid of avenues and streets with raised pavements, crossings, street lamps and trees along the avenues, parked cars, 13 bridges, quay walls and a promenade along the river, a central square with a monument, parks, car parks, churches with climbable towers, a rail yard with warehouses, and detached houses at the edge of town. About 4,700 buildings of 1 to 8 storeys; about a third have every floor, a stair to each floor and to the roof, doors and real window openings, the rest are closed with painted windows.
- **Drawing** (`public/js/citydraw.js`): city buildings are drawn in 160 m cells, every wall, floor and stair close up and a single block with painted windows (lined up with the real ones) further out. Countryside roads are drawn as ribbons on the ground.
- **Trees and bushes** (`public/js/realveg.js`, models in `public/js/vegreal.js`): the realistic oak, Scots pine, leafy bush and juniper, with every leaf within about 40 m, a lighter model to about 170 m and painted cards out to the fog.
- **No grass on pavement:** streets, pavements, squares, yards, building floors and runways are marked in a 1 m pavement map (`PAVE` in `terrain.js`); grass, trees, bushes and rocks don't grow there.
- The land is sampled every 10 m (5 m on the other maps), 24 villages, farms, woods, Sorrel Lake, highlands to the north, and an airstrip for each side.
- Town buildings are made of collision boxes like every other building; `basin.js` exports `BUILDINGS` (one record each, with its boxes), `BLD` (begin/end hooks for a building-damage system) and `citydraw.js` exports `rebuildBuilding(rec)` to redraw one.

Buildings break, on every map and in every mode. Houses, warehouses, garden and compound walls, sandbag nests, fences, hay and parked cars are made of pieces about a metre across (floors and ceilings in 2 m tiles). Explosions knock out the pieces near them: an RPG or Carl Gustaf punches a hole a metre or two across through a house wall, an artillery shell a bigger one, and a full ammo truck going up or a demolition charge can bring a whole house down. Bombs (GBU-12, GBU-38, Mk-82, cluster bomblets) reach more than twice as far with two and a half times the force: one flattens the house it lands beside and wrecks the next ones, and brings down part of a city block. Missiles and aircraft rockets (AGM-65, Hydra, APKWS, AIM-9/120, SAMs) hit about twice as hard and reach about twice as far as before. .50 cal and .338 rounds chip at walls and go through wood. A hand grenade splinters wooden fences and planks and wrecks hay, but only scuffs plaster, brick and steel. Anything that no longer rests on something leading down to the ground falls (a long lintel over a new hole, a ceiling whose walls are gone, a piece hanging on by one side), and once more than about half of a storey's walls are gone, that storey and everything above it come down at once and crush anyone underneath. Broken and fallen pieces pile up as rubble in sloped heaps you can climb over and crouch behind. Holes are real openings for walking, shooting and the AI's routes; everything is put back at the start of the next match. The host can switch it off for a match: Buildings on the menu (next to Map) and in the match lobby, "Break under fire" or "Can't be damaged"; everyone in the match follows the host's choice.

How it works (`public/js/structs.js`, drawn by `public/js/destruct.js`): a map registers a building by wrapping the boxes that make it in `bldBegin({ kind, fl, floors, hide })` ... `bldEnd()` (`layout.js` does this in `house()`, `warehouse()`, `wall()`, `nest()`, `fence()`, `hayRow()` and `car()`). Nothing about a building changes until a blast is close enough to hurt it; then its boxes are cut into pieces and it is drawn on its own (`hide(true)` lets a map that draws its own buildings stop drawing that one). Online, only the host decides: each blast or heavy hit that touches a building is one small event (`bd`), applied in the same order on every computer, and a player joining late gets the list of events so far with the welcome.

## Deploying the game

In the existing `coppercrater` Cloudflare Pages project's **Settings → Build**, connect `ShadowStrider05/copper-crater`, set the production branch to `main`, and enable automatic production deployments. Leave the root directory and build command blank, select **None** for the framework preset, and set the build output directory to `public`. Pages serves the game's files directly from each deployed commit; there is no separate loader to upload or update.

The Pages production and preview domains continue to use the existing Cloudflare lobby Worker. Pushing changes to the game does not redeploy the Worker.

### New versions reach players by themselves

Every deploy that should reach open games changes the build number in two places, to the same new number: `window.CC_BUILD` in `public/index.html` and `b` in `public/version.json` (a larger number is a newer build).

A running game looks at `version.json` every minute (`public/js/update.js`). When the number is newer, it quietly downloads the new page, every code module, the sounds and the pictures in the background, then switches to the new build at the next natural break with nothing to click: about 10 seconds into the scoreboard after a match, in the host's lobby, or on the menu once nobody has touched anything for 15 seconds (at once if the tab is in the background). It never switches in the middle of a match. Recorded sounds that changed swap in straight away, from the next time each one plays; looping sounds whose loop points live in `audio.js` (`LOOPS`) and everything built by code (models, maps, rules) wait for the switch.

Everyone in an online match runs the same build. When the host switches, joiners switch with it and find the host again afterwards. A joiner on an older build is updated and sent back to the same match; one on a newer build waits until the host's game switches, which happens at once if the host is in the lobby and when the match ends otherwise.

## Sound credits

Recorded sound effects in `public/sfx/` come from free sound libraries (Pixabay / Freesound community uploads), cut into single shots, cracks, impacts and reload parts. The game layers its own modelled shock waves, distance filtering, echoes and 3D direction on top.

A-10C sounds (cut into seamless loops and burst endings as `public/sfx/a10_*.mp3`):

- GAU-8 cannon (`a10_gun`, `a10_gun_end`): "A-10 Warthog Cannon", edit by SoundEffectsFactory of a recording by nicStage (Freesound, live fire at Hardwood Range, Volk Field ANG base, 2011), licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Credited on the loading screen.
- TF34 engines (`a10_engine`): "A-10 Thunderbolt maximum RPM" by soundfxstudio (Freesound sound 456267).
- Strafing run heard from outside (`a10_strafe`, `a10_strafe_end`): "A-10 Warthog Strafe", supplied by the studio; source not recorded.

MV-22B Osprey sounds are made in the game itself (no recording): two three-bladed rotors slapping at 397 rpm in helicopter mode and 333 rpm in aeroplane mode, the T406 turbines' whine, the gearbox and the rumble, all from Web Audio oscillators and noise in `audio.js` (`ospreyVoice`). No free-to-use Osprey recording with a licence that allows use in a game could be found.
