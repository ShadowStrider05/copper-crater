# Copper Crater

A browser FPS by WildHavenGames Studio. Play at https://coppercrater.pages.dev

- `public/` the game (three.js, plain JavaScript modules)
- `lobby/worker.js` the public match list and player introductions (a Cloudflare Worker with one Durable Object)

Online matches are player-hosted: the host's game runs the match and players connect to the host directly.

## Sound credits

Recorded sound effects in `public/sfx/` come from free sound libraries (Pixabay / Freesound community uploads), cut into single shots, cracks, impacts and reload parts. The game layers its own modelled shock waves, distance filtering, echoes and 3D direction on top.
