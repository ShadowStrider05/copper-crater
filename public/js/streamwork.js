// A background thread for stream.js: works out heights of the campaign world (Harrow Reach) without holding up the game.
import { initWorld, worldHeight } from './reach.js';
import { landBlock } from './landcolor.js';
initWorld();
onmessage = e => {
  const m = e.data;
  if (m.k === 'tile') {
    const { i, j, TILE, TS, TN } = m, { h, c } = landBlock(i * TILE, j * TILE, TN, TS, worldHeight);
    postMessage({ id: m.id, h: h.buffer, c: c.buffer }, [h.buffer, c.buffer]);
  } else if (m.k === 'rows') {
    const { j0, j1, NX, X0, Z0, STEP } = m, h = new Float32Array((j1 - j0) * NX);
    for (let j = j0; j < j1; j++) for (let i = 0; i < NX; i++) h[i + (j - j0) * NX] = worldHeight(X0 + i * STEP, Z0 + j * STEP);
    postMessage({ id: m.id, h: h.buffer }, [h.buffer]);
  }
};
