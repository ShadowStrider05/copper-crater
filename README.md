# Copper Crater

A browser FPS by WildHavenGames Studio. Play at https://coppercrater.pages.dev

- `public/` the game (three.js, plain JavaScript modules)
- `lobby/worker.js` the public match list and player introductions (a Cloudflare Worker with one Durable Object)

Online matches are player-hosted: the host's game runs the match and players connect to the host directly.

In Frontline, attackers can always respawn at HQ or choose an active rally placed by their squad leader. One human attacker leads automatically; multiple human attackers can vote from the pause menu, and a bot only leads an all-bot attacking team.

In Frontline and Team Deathmatch, use the rear of a friendly 4x4 to change your kit for the current life and resupply. Each 4x4 starts with one of each gun and compatible accessory per gun, 2,000 rounds per non-rocket caliber, five of each RPG rocket type, and ten of each consumable. Swapped weapons and accessories go back into that vehicle's stock; ammo and consumables run down as players take them.

## Deploying the game

In the existing `coppercrater` Cloudflare Pages project's **Settings → Build**, connect `ShadowStrider05/copper-crater`, set the production branch to `main`, and enable automatic production deployments. Leave the root directory and build command blank, select **None** for the framework preset, and set the build output directory to `public`. Pages serves the game's files directly from each deployed commit; there is no separate loader to upload or update.

The Pages production and preview domains continue to use the existing Cloudflare lobby Worker. Pushing changes to the game does not redeploy the Worker.

## Sound credits

Recorded sound effects in `public/sfx/` come from free sound libraries (Pixabay / Freesound community uploads), cut into single shots, cracks, impacts and reload parts. The game layers its own modelled shock waves, distance filtering, echoes and 3D direction on top.
