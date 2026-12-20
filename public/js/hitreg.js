// Things bullets, rockets and blasts can hit besides the world and soldiers (vehicles). vehicles.js fills these in.
export const VEH = {
  ray: null,   // (ax, ay, az, bx, by, bz) => { t, x, y, z, nx, ny, nz, v } | null   (t is 0..1 along the segment)
  blast: null, // (x, y, z, radius, damage, owner, kind, direct) => void
  hit: null,   // (v, damage, owner, x, y, z) => void   bullet strikes
};
