// @anchor(arch) #20 ab716e0f-1cdd-433a-82c0-010548d7fab2 | Utility math helpers | Pure clamp/lerp/map/dist/random helpers shared across modules.
// ============================================================
// UTILITY FUNCTIONS
// ============================================================

function randSign() {
  return Math.random() < 0.5 ? -1 : 1;
}

function randBetween(min, max) {
  return min + Math.random() * (max - min);
}

function randIntBetween(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function randPick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randChance(p) {
  return Math.random() < p;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function invLerp(a, b, v) {
  return (v - a) / (b - a);
}

function map(v, inMin, inMax, outMin, outMax) {
  return outMin + (outMax - outMin) * ((v - inMin) / (inMax - inMin));
}

function dist(x1, y1, x2, y2) {
  let dx = x2 - x1;
  let dy = y2 - y1;
  return Math.sqrt(dx * dx + dy * dy);
}

function distSq(x1, y1, x2, y2) {
  let dx = x2 - x1;
  let dy = y2 - y1;
  return dx * dx + dy * dy;
}

function angleBetween(x1, y1, x2, y2) {
  return Math.atan2(y2 - y1, x2 - x1);
}

function degToRad(d) {
  return (d * Math.PI) / 180;
}

function radToDeg(r) {
  return (r * 180) / Math.PI;
}

function rgba(r, g, b, a) {
  return "rgba(" + r + "," + g + "," + b + "," + a + ")";
}
