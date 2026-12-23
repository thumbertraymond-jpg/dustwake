import {
  TAU,
  clamp,
  dist,
  lerp,
  mulberry32,
  pick,
  randInt,
  randRange,
} from './math';
import type { LootKind, Obstacle, SiteDef, SiteKind, SpawnDef, Vec2 } from './types';

export const WORLD_W = 3200;
export const WORLD_H = 2400;
export const PLAYER_START: Vec2 = { x: 1560, y: 1250 };
export const SPIRE_ID = 'spire';

export const ROAD_POINTS: Vec2[] = [
  { x: -90, y: 1440 },
  { x: 360, y: 1160 },
  { x: 900, y: 1180 },
  { x: 1350, y: 1120 },
  { x: 1600, y: 1040 },
  { x: 2000, y: 1300 },
  { x: 2500, y: 1380 },
  { x: 2850, y: 1550 },
  { x: 3300, y: 1400 },
];

export const SITES: SiteDef[] = [
  {
    id: 'relay',
    name: 'Relay Tower 7',
    kind: 'relay',
    x: 2760,
    y: 1460,
    radius: 126,
    key: true,
    tag: 'Signal part',
  },
  {
    id: 'clinic',
    name: 'St. Jude Clinic',
    kind: 'clinic',
    x: 2430,
    y: 620,
    radius: 120,
    key: false,
    tag: 'Medical cache',
  },
  {
    id: 'market',
    name: 'Sunken Market',
    kind: 'market',
    x: 2260,
    y: 2070,
    radius: 126,
    key: false,
    tag: 'Scavenge site',
  },
  {
    id: 'convoy',
    name: 'Convoy 13',
    kind: 'convoy',
    x: 1080,
    y: 2060,
    radius: 130,
    key: true,
    tag: 'Signal part',
  },
  {
    id: 'hollow',
    name: 'Bleached Hollow',
    kind: 'hollow',
    x: 1660,
    y: 1820,
    radius: 116,
    key: false,
    tag: 'Scavenge site',
  },
  {
    id: 'spire',
    name: 'The Spire',
    kind: 'beacon',
    x: 1600,
    y: 1060,
    radius: 122,
    key: false,
    tag: 'Extraction point',
  },
  {
    id: 'diner',
    name: 'Dustline Diner',
    kind: 'diner',
    x: 1530,
    y: 470,
    radius: 120,
    key: false,
    tag: 'Food cache',
  },
  {
    id: 'bus',
    name: 'Bus Graveyard',
    kind: 'bus',
    x: 720,
    y: 1560,
    radius: 126,
    key: false,
    tag: 'Scavenge site',
  },
  {
    id: 'well',
    name: 'The Dry Well',
    kind: 'well',
    x: 700,
    y: 545,
    radius: 114,
    key: false,
    tag: 'Water cache',
  },
  {
    id: 'cinder',
    name: 'Cinder Camp',
    kind: 'camp',
    x: 480,
    y: 1010,
    radius: 126,
    key: true,
    tag: 'Signal part',
  },
];

export const SITE_LABEL_OFFSET: Record<SiteKind, number> = {
  well: 82,
  diner: 98,
  clinic: 98,
  relay: 118,
  camp: 106,
  convoy: 104,
  bus: 96,
  hollow: 94,
  market: 100,
  beacon: 118,
};

export interface WorldData {
  w: number;
  h: number;
  sites: SiteDef[];
  obstacles: Obstacle[];
  terrain: HTMLCanvasElement;
  road: Vec2[];
}

/* ------------------------------------------------------------------ */
/*  Loot tables                                                        */
/* ------------------------------------------------------------------ */

interface LootRule {
  count: number;
  guaranteed?: LootKind[];
  weights: Partial<Record<LootKind, number>>;
}

const LOOT_RULES: Record<string, LootRule> = {
  cinder: {
    count: 4,
    guaranteed: ['part', 'ammo'],
    weights: { food: 3, water: 3, medkit: 1.2 },
  },
  well: { count: 3, weights: { water: 6, food: 2, medkit: 0.9 } },
  diner: { count: 3, weights: { food: 6, water: 3, medkit: 0.9 } },
  clinic: { count: 3, weights: { medkit: 5, water: 2.5, food: 2 } },
  bus: { count: 3, weights: { water: 4, food: 3.5, medkit: 2, ammo: 0.35 } },
  hollow: { count: 3, weights: { water: 4, food: 3.5, medkit: 2, ammo: 0.35 } },
  market: { count: 3, weights: { food: 4, water: 4, medkit: 2.4, ammo: 0.5 } },
  relay: { count: 4, guaranteed: ['part'], weights: { water: 3.5, food: 3, medkit: 2.5, ammo: 0.8 } },
  convoy: {
    count: 4,
    guaranteed: ['part', 'ammo'],
    weights: { water: 2.5, food: 2.5, medkit: 2.5, ammo: 2.5 },
  },
  spire: { count: 0, weights: {} },
};

/** Build this site's searchable loot. The player pops items from the end. */
export function generateLoot(siteId: string, rng: () => number = Math.random): LootKind[] {
  const rule = LOOT_RULES[siteId];
  if (!rule || rule.count === 0) return [];
  const items: LootKind[] = [...(rule.guaranteed ?? [])];
  const entries = Object.entries(rule.weights) as [LootKind, number][];
  let guard = 0;
  while (items.length < rule.count && guard++ < 40) {
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let roll = rng() * total;
    let chosen: LootKind = entries[0][0];
    for (const [kind, weight] of entries) {
      roll -= weight;
      if (roll <= 0) {
        chosen = kind;
        break;
      }
    }
    items.push(chosen);
  }
  // Shuffle so the signal part is not always the first or last search.
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/* ------------------------------------------------------------------ */
/*  Spawns & geometry helpers                                          */
/* ------------------------------------------------------------------ */

function guardSpawn(type: SpawnDef['type'], siteId: string, ox: number, oy: number): SpawnDef {
  const site = SITES.find((s) => s.id === siteId);
  if (!site) throw new Error(`Unknown site ${siteId}`);
  const angle = Math.atan2(oy, ox) + 0.35 * Math.sin(ox * 0.011 + oy);
  return {
    type,
    x: site.x + ox,
    y: site.y + oy,
    homeX: site.x + ox,
    homeY: site.y + oy,
    homeR: 86,
    angle,
  };
}

function roverSpawn(
  type: SpawnDef['type'],
  cx: number,
  cy: number,
  offsets: [number, number][],
  homeR: number,
  seed: number,
): SpawnDef[] {
  return offsets.map(([ox, oy], i) => ({
    type,
    x: cx + ox,
    y: cy + oy,
    homeX: cx,
    homeY: cy,
    homeR,
    angle: ((seed + i * 2.1) % TAU) - Math.PI,
  }));
}

export function getInitialSpawns(): SpawnDef[] {
  return [
    // Cinder Camp raiders
    guardSpawn('raider', 'cinder', -166, -38),
    guardSpawn('raider', 'cinder', 118, -152),
    guardSpawn('raider', 'cinder', 168, 96),
    // Convoy 13 raiders
    guardSpawn('raider', 'convoy', -172, -82),
    guardSpawn('raider', 'convoy', 154, -96),
    guardSpawn('raider', 'convoy', 42, 162),
    // Relay Tower 7 nets
    guardSpawn('net', 'relay', -166, -82),
    guardSpawn('net', 'relay', 142, -112),
    guardSpawn('net', 'relay', 158, 102),
    // Roving packs. Kept well clear of the starting camp so a new run never opens under fire.
    ...roverSpawn('raider', 1900, 2000, [[-24, 0], [30, 16]], 200, 1.4),
    ...roverSpawn('raider', 560, 1900, [[0, 0]], 220, 3.1),
    ...roverSpawn('net', 2300, 1700, [[-22, 8], [26, -10]], 230, 0.7),
    ...roverSpawn('net', 2820, 380, [[-22, 6], [24, -8]], 220, 2.3),
  ];
}

export const RESPAWN_POINTS: Vec2[] = [
  { x: 230, y: 300 },
  { x: 2950, y: 260 },
  { x: 310, y: 2180 },
  { x: 2930, y: 2200 },
  { x: 1650, y: 210 },
  { x: 2600, y: 1860 },
  { x: 230, y: 1320 },
  { x: 2980, y: 960 },
];

/** True when a circle at (x, y) is not inside terrain obstacles or key areas. */
export function isSpawnClear(x: number, y: number, clearance: number, obstacles: Obstacle[]): boolean {
  if (x < 70 || y < 70 || x > WORLD_W - 70 || y > WORLD_H - 70) return false;
  for (const s of SITES) {
    if (dist(x, y, s.x, s.y) < s.radius + clearance) return false;
  }
  for (const o of obstacles) {
    if (dist(x, y, o.x, o.y) < o.r + clearance) return false;
  }
  return true;
}

/** Ray-circle intersection distance. Direction (dx, dy) must be normalized. */
export function rayCircleDistance(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number,
): number {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  if (c < 0) return 0; // Origin is already inside the circle.
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  const t1 = -b - sq;
  if (t1 >= 0) return t1;
  const t2 = -b + sq;
  return t2 >= 0 ? t2 : Infinity;
}

/** Nearest obstacle distance along a ray, or maxDist when the ray is clear. */
export function raycastObstacles(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  obstacles: Obstacle[],
  pad = 0,
): number {
  let best = maxDist;
  for (const o of obstacles) {
    const t = rayCircleDistance(ox, oy, dx, dy, o.x, o.y, Math.max(1, o.r + pad));
    if (t < best) best = t;
  }
  return best;
}

/** Line-of-sight test. pad < 0 lets sight graze posts; pad > 0 makes cover wider. */
export function segmentBlocked(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  obstacles: Obstacle[],
  pad = 0,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 0.0001) return false;
  for (const o of obstacles) {
    const r = o.r + pad;
    if (r <= 0) continue;
    let t = ((o.x - x1) * dx + (o.y - y1) * dy) / len2;
    if (t < 0 || t > 1) continue;
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    const ddx = px - o.x;
    const ddy = py - o.y;
    if (ddx * ddx + ddy * ddy < r * r) return true;
  }
  return false;
}

/** Clip a line-of-sight ray to the nearest obstacle for a visibility polygon. */
export function raycastVision(
  ox: number,
  oy: number,
  angle: number,
  maxDist: number,
  obstacles: Obstacle[],
): Vec2 {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best = maxDist;
  for (const o of obstacles) {
    const t = rayCircleDistance(ox, oy, dx, dy, o.x, o.y, o.r * 0.96);
    if (t < best) best = t;
  }
  return { x: ox + dx * best, y: oy + dy * best };
}

export function pointOnPolyline(points: Vec2[], t: number): { x: number; y: number; tx: number; ty: number } {
  const total = points.length - 1;
  const f = clamp(t, 0, 1) * total;
  const i = Math.min(total - 1, Math.floor(f));
  const local = f - i;
  const a = points[i];
  const b = points[i + 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    x: lerp(a.x, b.x, local),
    y: lerp(a.y, b.y, local),
    tx: dx / len,
    ty: dy / len,
  };
}

/* ------------------------------------------------------------------ */
/*  Canvas helpers                                                     */
/* ------------------------------------------------------------------ */

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** amount > 0 lightens toward white, amount < 0 darkens toward black. */
function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const t = amount >= 0 ? 255 : 0;
  const k = Math.abs(amount);
  return `rgb(${Math.round(lerp(r, t, k))}, ${Math.round(lerp(g, t, k))}, ${Math.round(lerp(b, t, k))})`;
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fillRR(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
): void {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function fillCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function fillEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  fill: string,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function local(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  fn: () => void,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  fn();
  ctx.restore();
}

function blobShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot = 0,
  alpha = 0.24,
): void {
  fillEllipse(ctx, x + rx * 0.28, y + ry * 0.38, rx * 1.06, ry * 1.02, rot, `rgba(24, 13, 6, ${alpha})`);
  fillEllipse(ctx, x + rx * 0.42, y + ry * 0.56, rx * 0.82, ry * 0.78, rot, `rgba(24, 13, 6, ${alpha * 0.45})`);
}

function rectShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  alpha = 0.26,
): void {
  fillRR(ctx, x + 13, y + 17, w, h, r, `rgba(24, 13, 6, ${alpha})`);
  fillRR(ctx, x + 20, y + 26, w, h, r, `rgba(24, 13, 6, ${alpha * 0.4})`);
}

/* ------------------------------------------------------------------ */
/*  Terrain generation                                                 */
/* ------------------------------------------------------------------ */

function drawGround(ctx: CanvasRenderingContext2D, rng: () => number): void {
  const base = ctx.createLinearGradient(0, 0, WORLD_W, WORLD_H);
  base.addColorStop(0, '#cf9a60');
  base.addColorStop(0.48, '#c08850');
  base.addColorStop(1, '#a97143');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Broad dune light and shadow pools.
  ctx.save();
  for (let i = 0; i < 34; i++) {
    const x = randRange(rng, -100, WORLD_W + 100);
    const y = randRange(rng, -100, WORLD_H + 100);
    const r = randRange(rng, 240, 760);
    const light = rng() > 0.48;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, randRange(rng, 0.38, 0.7));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    if (light) {
      g.addColorStop(0, 'rgba(247, 207, 148, 0.14)');
      g.addColorStop(1, 'rgba(247, 207, 148, 0)');
    } else {
      g.addColorStop(0, 'rgba(92, 55, 29, 0.13)');
      g.addColorStop(1, 'rgba(92, 55, 29, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Wind ripples in the sand.
  for (let i = 0; i < 1050; i++) {
    const x = randRange(rng, 0, WORLD_W);
    const y = randRange(rng, 0, WORLD_H);
    const len = randRange(rng, 22, 72);
    const ang = -0.24 + randRange(rng, -0.32, 0.32);
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const bend = randRange(rng, -10, 10);
    ctx.beginPath();
    ctx.moveTo(x - dx, y - dy);
    ctx.quadraticCurveTo(x, y + bend, x + dx, y + dy);
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(255, 225, 177, 0.11)' : 'rgba(92, 57, 31, 0.1)';
    ctx.lineWidth = randRange(rng, 1, 2.6);
    ctx.stroke();
  }

  // Salt-cracked earth pans.
  for (let p = 0; p < 10; p++) {
    const cx = randRange(rng, 180, WORLD_W - 100);
    const cy = randRange(rng, 160, WORLD_H - 100);
    const r = randRange(rng, 70, 160);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(randRange(rng, 0, TAU));
    ctx.scale(1, randRange(rng, 0.5, 0.85));
    ctx.beginPath();
    const sides = 9;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * TAU;
      const rad = r * randRange(rng, 0.72, 1.05);
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(238, 207, 160, 0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(80, 48, 26, 0.2)';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let k = 0; k < 13; k++) {
      let px = randRange(rng, -r * 0.7, r * 0.7);
      let py = randRange(rng, -r * 0.6, r * 0.6);
      ctx.beginPath();
      ctx.moveTo(px, py);
      const steps = randInt(rng, 2, 4);
      for (let s = 0; s < steps; s++) {
        px += randRange(rng, -28, 28);
        py += randRange(rng, 14, 34);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(72, 43, 23, 0.22)';
      ctx.lineWidth = randRange(rng, 1, 2.2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Pebbles and grit.
  for (let i = 0; i < 760; i++) {
    const x = randRange(rng, 0, WORLD_W);
    const y = randRange(rng, 0, WORLD_H);
    const r = randRange(rng, 0.8, 2.6);
    ctx.fillStyle = rng() > 0.5 ? 'rgba(72, 45, 26, 0.2)' : 'rgba(255, 228, 184, 0.2)';
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.4, r, randRange(rng, 0, TAU), 0, TAU);
    ctx.fill();
  }
}

function tracePolyline(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const xc = (pts[i].x + pts[i + 1].x) / 2;
    const yc = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

function drawRoad(ctx: CanvasRenderingContext2D, rng: () => number): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  tracePolyline(ctx, ROAD_POINTS);
  ctx.strokeStyle = 'rgba(78, 52, 31, 0.22)';
  ctx.lineWidth = 118;
  ctx.stroke();

  tracePolyline(ctx, ROAD_POINTS);
  ctx.strokeStyle = '#7d6448';
  ctx.lineWidth = 92;
  ctx.stroke();

  tracePolyline(ctx, ROAD_POINTS);
  ctx.strokeStyle = '#51443b';
  ctx.lineWidth = 74;
  ctx.stroke();

  tracePolyline(ctx, ROAD_POINTS);
  ctx.strokeStyle = '#473b34';
  ctx.lineWidth = 64;
  ctx.stroke();

  // Patchy asphalt wear.
  for (let i = 0; i < 140; i++) {
    const t = rng();
    const p = pointOnPolyline(ROAD_POINTS, t);
    const off = randRange(rng, -27, 27);
    const x = p.x - p.ty * off;
    const y = p.y + p.tx * off;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(p.ty, p.tx));
    ctx.fillStyle = rng() > 0.45 ? 'rgba(106, 93, 82, 0.2)' : 'rgba(40, 31, 26, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 0, randRange(rng, 8, 36), randRange(rng, 3, 12), 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Cracks.
  for (let i = 0; i < 150; i++) {
    const p = pointOnPolyline(ROAD_POINTS, rng());
    let x = p.x + p.tx * randRange(rng, -18, 18) - p.ty * randRange(rng, -30, 30);
    let y = p.y + p.ty * randRange(rng, -18, 18) + p.tx * randRange(rng, -30, 30);
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = randInt(rng, 2, 5);
    for (let s = 0; s < steps; s++) {
      x += p.tx * randRange(rng, -24, 24) - p.ty * randRange(rng, -16, 16);
      y += p.ty * randRange(rng, -24, 24) + p.tx * randRange(rng, -16, 16);
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(20, 15, 12, 0.4)';
    ctx.lineWidth = randRange(rng, 0.8, 2);
    ctx.stroke();
  }

  // Faded centre line, broken by years of sand.
  ctx.setLineDash([28, 34]);
  tracePolyline(ctx, ROAD_POINTS);
  ctx.strokeStyle = 'rgba(226, 192, 128, 0.34)';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.setLineDash([]);

  // Sand drifting over the road edges.
  for (let i = 0; i < 80; i++) {
    const p = pointOnPolyline(ROAD_POINTS, rng());
    const side = rng() > 0.5 ? 1 : -1;
    const off = side * randRange(rng, 24, 50);
    const x = p.x - p.ty * off;
    const y = p.y + p.tx * off;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(p.ty, p.tx));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, randRange(rng, 34, 72));
    g.addColorStop(0, 'rgba(202, 152, 96, 0.5)');
    g.addColorStop(1, 'rgba(202, 152, 96, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, randRange(rng, 34, 72), randRange(rng, 12, 24), 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

function drawCactus(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rng: () => number): void {
  blobShadow(ctx, x, y, 13 * s, 10 * s, 0, 0.22);
  const green = '#657048';
  const dark = '#4a5537';
  const light = '#84905d';
  // Top-down saguaro: a core and two or three raised arms.
  const arms = 2 + (rng() > 0.5 ? 1 : 0);
  for (let i = 0; i < arms; i++) {
    const a = randRange(rng, 0, TAU);
    const len = randRange(rng, 11, 17) * s;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 7.5 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * len * 0.6, y + Math.sin(a) * len * 0.6, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
    fillCircle(ctx, x + Math.cos(a) * len, y + Math.sin(a) * len, 4.2 * s, green);
  }
  fillCircle(ctx, x, y, 8.5 * s, green);
  fillCircle(ctx, x - 2 * s, y - 2.4 * s, 5.4 * s, light);
  fillCircle(ctx, x + 1 * s, y + 1 * s, 3.2 * s, dark);
}

function drawShrub(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rng: () => number): void {
  ctx.save();
  ctx.translate(x, y);
  fillEllipse(ctx, 4 * s, 5 * s, 13 * s, 6 * s, 0, 'rgba(24, 13, 6, 0.15)');
  const count = randInt(rng, 7, 12);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + randRange(rng, -0.3, 0.3);
    const len = randRange(rng, 8, 19) * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(Math.cos(a + 0.3) * len * 0.6, Math.sin(a + 0.3) * len * 0.6, Math.cos(a) * len, Math.sin(a) * len);
    ctx.strokeStyle = rng() > 0.35 ? '#8b7b52' : '#6d6844';
    ctx.lineWidth = randRange(rng, 1.1, 2.3);
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawGrassTuft(ctx: CanvasRenderingContext2D, x: number, y: number, rng: () => number): void {
  ctx.save();
  ctx.translate(x, y);
  for (let i = 0; i < 5; i++) {
    const a = randRange(rng, -2.8, -0.3);
    const len = randRange(rng, 6, 15);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(176, 150, 92, 0.7)' : 'rgba(130, 116, 73, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawBones(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, s: number): void {
  local(ctx, x, y, rot, () => {
    fillEllipse(ctx, 3 * s, 3 * s, 20 * s, 9 * s, 0, 'rgba(24, 13, 6, 0.14)');
    ctx.strokeStyle = 'rgba(232, 216, 186, 0.78)';
    ctx.lineWidth = 2.2 * s;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(-10 * s + i * 6 * s, 0, 9 * s, -1.25, 1.15);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-16 * s, 0);
    ctx.lineTo(14 * s, 2 * s);
    ctx.stroke();
    fillEllipse(ctx, 20 * s, 3 * s, 8 * s, 5 * s, 0.2, 'rgba(232, 216, 186, 0.82)');
    fillCircle(ctx, 22 * s, 2 * s, 1.4 * s, 'rgba(45, 30, 20, 0.8)');
  });
}

function drawDeadTree(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number): void {
  const rng = mulberry32(seed);
  blobShadow(ctx, x, y, 31, 22, 0.3, 0.2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const base = '#7e674d';
  const pale = '#a89070';
  const drawBranch = (a: number, len: number, width: number, depth: number): void => {
    let px = x;
    let py = y;
    const segs = 3;
    let ang = a;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let i = 0; i < segs; i++) {
      ang += randRange(rng, -0.35, 0.35);
      px += Math.cos(ang) * (len / segs);
      py += Math.sin(ang) * (len / segs);
      ctx.lineTo(px, py);
    }
    ctx.strokeStyle = base;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.strokeStyle = pale;
    ctx.lineWidth = Math.max(1, width * 0.32);
    ctx.stroke();
    if (depth > 0) {
      const forks = depth === 2 ? 2 : randInt(rng, 1, 2);
      for (let f = 0; f < forks; f++) {
        drawBranch(ang + randRange(rng, 0.45, 0.95) * (f === 0 ? 1 : -1), len * randRange(rng, 0.48, 0.68), width * 0.58, depth - 1);
      }
    }
  };
  const arms = randInt(rng, 4, 6);
  for (let i = 0; i < arms; i++) {
    drawBranch((i / arms) * TAU + randRange(rng, -0.3, 0.3), randRange(rng, 32, 48), 6.5, 2);
  }
  fillCircle(ctx, x, y, 11, '#604c39');
  fillCircle(ctx, x - 2, y - 2, 6.2, '#8d7458');
}

function drawStall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  stripe: string,
  rng: () => number,
): void {
  local(ctx, x, y, angle, () => {
    rectShadow(ctx, -43, -29, 86, 58, 5, 0.22);
    // Frame posts
    fillCircle(ctx, -40, -28, 3.6, '#3e2e22');
    fillCircle(ctx, 40, -28, 3.6, '#3e2e22');
    fillCircle(ctx, -40, 28, 3.6, '#3e2e22');
    fillCircle(ctx, 40, 28, 3.6, '#3e2e22');
    // Table
    fillRR(ctx, -39, -16, 78, 38, 3, '#5a4533');
    fillRR(ctx, -36, -15, 72, 33, 2, '#8d6f4f');
    // Tattered awning over the back half.
    const stripes = 7;
    for (let i = 0; i < stripes; i++) {
      const sx = -43 + (i * 86) / stripes;
      ctx.fillStyle = i % 2 === 0 ? stripe : '#d9c8a8';
      ctx.beginPath();
      ctx.moveTo(sx, -27);
      ctx.lineTo(sx + 86 / stripes, -27);
      ctx.lineTo(sx + 86 / stripes + 5, 2);
      ctx.lineTo(sx + 5 + randRange(rng, -4, 4), 2 + randRange(rng, -5, 4));
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = '#3c2a1b';
    ctx.fillRect(-43, -3, 86, 5);
    ctx.globalAlpha = 1;
    // Wares: tins, jars, cloth.
    for (let i = 0; i < 5; i++) {
      const px = -28 + i * 13 + randRange(rng, -3, 3);
      const py = 13 + randRange(rng, -4, 4);
      if (i % 3 === 0) {
        fillCircle(ctx, px, py, 4.8, '#8f6f44');
        fillCircle(ctx, px - 1.2, py - 1.2, 2.6, '#c19c63');
      } else if (i % 3 === 1) {
        fillRR(ctx, px - 4, py - 5, 8, 10, 2, '#6f7a70');
        fillRR(ctx, px - 4, py - 1, 8, 2, 0, '#d9c8a8');
      } else {
        fillEllipse(ctx, px, py, 6, 3.4, 0.4, '#8d4d38');
      }
    }
  });
}

function drawCrate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, d: number, angle: number, tone = '#8e6a46'): void {
  local(ctx, x, y, angle, () => {
    rectShadow(ctx, -w / 2, -d / 2, w, d, 3, 0.26);
    const g = ctx.createLinearGradient(0, -d / 2, 0, d / 2);
    g.addColorStop(0, shade(tone, 0.16));
    g.addColorStop(1, shade(tone, -0.2));
    fillRR(ctx, -w / 2, -d / 2, w, d, 3, g as unknown as string);
    ctx.strokeStyle = 'rgba(38, 25, 15, 0.6)';
    ctx.lineWidth = 2;
    rr(ctx, -w / 2, -d / 2, w, d, 3);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(45, 29, 16, 0.55)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 3, -d / 2 + 3);
    ctx.lineTo(w / 2 - 3, d / 2 - 3);
    ctx.moveTo(w / 2 - 3, -d / 2 + 3);
    ctx.lineTo(-w / 2 + 3, d / 2 - 3);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 224, 170, 0.22)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-w / 2 + 4.5, -d / 2 + 4.5, w - 9, d - 9);
    // Faded stencil.
    ctx.fillStyle = 'rgba(40, 26, 16, 0.42)';
    ctx.font = '700 10px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MRE', 0, 0.5);
  });
}

function drawBarrel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, tone = '#7b4a35'): void {
  blobShadow(ctx, x, y, r, r, 0, 0.25);
  fillCircle(ctx, x, y, r, shade(tone, -0.22));
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
  g.addColorStop(0, shade(tone, 0.24));
  g.addColorStop(1, shade(tone, -0.28));
  fillCircle(ctx, x, y, r * 0.92, g as unknown as string);
  ctx.strokeStyle = 'rgba(30, 19, 12, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.68, 0, TAU);
  ctx.stroke();
  fillCircle(ctx, x + r * 0.28, y - r * 0.22, r * 0.16, 'rgba(25, 18, 13, 0.7)');
}

function drawTent(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  w: number,
  d: number,
  color: string,
  accent: string,
): void {
  local(ctx, x, y, angle, () => {
    rectShadow(ctx, -w / 2, -d / 2, w, d, d * 0.32, 0.27);
    // Guy ropes
    ctx.strokeStyle = 'rgba(63, 45, 28, 0.55)';
    ctx.lineWidth = 1.6;
    const ropes: [number, number, number, number][] = [
      [-w / 2, -d / 2, -w / 2 - 14, -d / 2 - 10],
      [w / 2, -d / 2, w / 2 + 14, -d / 2 - 10],
      [-w / 2, d / 2, -w / 2 - 14, d / 2 + 10],
      [w / 2, d / 2, w / 2 + 14, d / 2 + 10],
    ];
    for (const [x1, y1, x2, y2] of ropes) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    const g = ctx.createLinearGradient(0, -d / 2, 0, d / 2);
    g.addColorStop(0, shade(color, 0.16));
    g.addColorStop(0.55, color);
    g.addColorStop(1, shade(color, -0.26));
    rr(ctx, -w / 2, -d / 2, w, d, d * 0.32);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(37, 25, 16, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // Ridge seam.
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 9, 0);
    ctx.lineTo(w / 2 - 9, 0);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Patches.
    fillRR(ctx, -w * 0.22, d * 0.12, w * 0.2, d * 0.2, 2, 'rgba(46, 31, 20, 0.28)');
    fillRR(ctx, w * 0.08, -d * 0.36, w * 0.15, d * 0.16, 2, accent);
    // Door flap at the +x end.
    ctx.beginPath();
    ctx.moveTo(w / 2 - 2, -d * 0.25);
    ctx.lineTo(w / 2 - w * 0.22, 0);
    ctx.lineTo(w / 2 - 2, d * 0.25);
    ctx.closePath();
    ctx.fillStyle = 'rgba(20, 14, 10, 0.62)';
    ctx.fill();
  });
}

function drawWheels(ctx: CanvasRenderingContext2D, length: number, width: number): void {
  ctx.fillStyle = '#211915';
  for (const sx of [-0.29, 0.29]) {
    for (const sy of [-1, 1]) {
      fillRR(
        ctx,
        sx * length - length * 0.085,
        sy * (width / 2 + 1) - 4.5,
        length * 0.17,
        9,
        3.5,
        '#211915',
      );
    }
  }
  ctx.fillStyle = 'rgba(20, 15, 12, 0.08)';
}

function rustPatches(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  length: number,
  width: number,
  count = 9,
): void {
  for (let i = 0; i < count; i++) {
    const px = randRange(rng, -length * 0.46, length * 0.46);
    const py = randRange(rng, -width * 0.42, width * 0.42);
    ctx.fillStyle = rng() > 0.4 ? 'rgba(112, 55, 28, 0.42)' : 'rgba(56, 36, 22, 0.35)';
    ctx.beginPath();
    ctx.ellipse(px, py, randRange(rng, 2, 8), randRange(rng, 1.5, 4.5), randRange(rng, 0, TAU), 0, TAU);
    ctx.fill();
  }
}

function drawSimpleVehicle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  kind: 'sedan' | 'pickup',
  color: string,
  rng: () => number,
  scale = 1,
): void {
  local(ctx, x, y, angle, () => {
    const length = (kind === 'pickup' ? 96 : 92) * scale;
    const width = (kind === 'pickup' ? 42 : 40) * scale;
    fillRR(ctx, -length / 2 + 12, -width / 2 + 16, length, width, 10, 'rgba(24, 13, 6, 0.24)');
    fillRR(ctx, -length / 2 + 22, -width / 2 + 26, length, width, 10, 'rgba(24, 13, 6, 0.13)');
    drawWheels(ctx, length, width);
    const g = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
    g.addColorStop(0, shade(color, 0.2));
    g.addColorStop(0.5, color);
    g.addColorStop(1, shade(color, -0.3));
    rr(ctx, -length / 2, -width / 2, length, width, width * 0.28);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(27, 18, 12, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    if (kind === 'pickup') {
      // Open bed with ribs.
      fillRR(ctx, -length * 0.42, -width * 0.34, length * 0.34, width * 0.68, 4, shade(color, -0.28));
      ctx.strokeStyle = 'rgba(20, 14, 10, 0.35)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-length * 0.38 + i * length * 0.08, -width * 0.3);
        ctx.lineTo(-length * 0.38 + i * length * 0.08, width * 0.3);
        ctx.stroke();
      }
      // Cabin.
      fillRR(ctx, -length * 0.02, -width * 0.37, length * 0.32, width * 0.74, 7, shade(color, -0.4));
      fillRR(ctx, length * 0.1, -width * 0.28, length * 0.15, width * 0.56, 4, '#24343a');
      fillRR(ctx, length * 0.255, -width * 0.29, length * 0.1, width * 0.58, 5, '#26373d');
      // Roof rack.
      ctx.strokeStyle = 'rgba(31, 22, 15, 0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-length * 0.0, -width * 0.25, length * 0.08, width * 0.5);
    } else {
      // Roof, windscreens.
      fillRR(ctx, -length * 0.22, -width * 0.36, length * 0.48, width * 0.72, 9, shade(color, -0.3));
      ctx.fillStyle = '#233239';
      ctx.beginPath();
      ctx.moveTo(length * 0.26, -width * 0.36);
      ctx.lineTo(length * 0.37, -width * 0.28);
      ctx.lineTo(length * 0.37, width * 0.28);
      ctx.lineTo(length * 0.26, width * 0.36);
      ctx.closePath();
      ctx.fill();
      fillRR(ctx, -length * 0.34, -width * 0.27, length * 0.1, width * 0.54, 5, '#1d2b31');
      ctx.fillStyle = 'rgba(142, 191, 194, 0.28)';
      ctx.beginPath();
      ctx.moveTo(length * 0.29, -width * 0.31);
      ctx.lineTo(length * 0.35, -width * 0.25);
      ctx.lineTo(length * 0.3, -width * 0.1);
      ctx.closePath();
      ctx.fill();
    }

    // Broken glass glints and dents.
    ctx.strokeStyle = 'rgba(214, 198, 170, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-length * 0.28, width * 0.2);
    ctx.lineTo(-length * 0.12, width * 0.1);
    ctx.stroke();
    rustPatches(ctx, rng, length, width, 10);
    ctx.fillStyle = 'rgba(30, 22, 16, 0.4)';
    ctx.beginPath();
    ctx.ellipse(-length * 0.36, -width * 0.3, 5, 3, 0.4, 0, TAU);
    ctx.fill();
  });
}

function drawMilitaryTruck(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  local(ctx, x, y, angle, () => {
    const length = 136;
    const width = 52;
    fillRR(ctx, -length / 2 + 14, -width / 2 + 18, length, width, 9, 'rgba(24, 13, 6, 0.26)');
    fillRR(ctx, -length / 2 + 25, -width / 2 + 29, length, width, 9, 'rgba(24, 13, 6, 0.14)');
    drawWheels(ctx, length, width);
    const olive = '#606347';
    const g = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
    g.addColorStop(0, shade(olive, 0.2));
    g.addColorStop(0.5, olive);
    g.addColorStop(1, shade(olive, -0.3));
    rr(ctx, -length / 2, -width / 2, length, width, 8);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(25, 22, 15, 0.7)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Canvas cargo cover over the rear two-thirds.
    const cg = ctx.createLinearGradient(0, -width * 0.4, 0, width * 0.4);
    cg.addColorStop(0, '#8e8765');
    cg.addColorStop(0.5, '#787353');
    cg.addColorStop(1, '#5b573e');
    fillRR(ctx, -length * 0.44, -width * 0.38, length * 0.58, width * 0.76, 5, cg as unknown as string);
    ctx.strokeStyle = 'rgba(34, 30, 20, 0.45)';
    ctx.lineWidth = 1.6;
    for (let i = 1; i < 6; i++) {
      const px = -length * 0.44 + (i * length * 0.58) / 6;
      ctx.beginPath();
      ctx.moveTo(px, -width * 0.36);
      ctx.lineTo(px, width * 0.36);
      ctx.stroke();
    }
    // Cab.
    fillRR(ctx, length * 0.16, -width * 0.38, length * 0.25, width * 0.76, 7, '#56583e');
    fillRR(ctx, length * 0.28, -width * 0.29, length * 0.1, width * 0.58, 4, '#233238');
    ctx.fillStyle = 'rgba(164, 198, 198, 0.25)';
    ctx.fillRect(length * 0.3, -width * 0.24, 5, width * 0.2);
    // White identification stripe and star.
    ctx.fillStyle = 'rgba(226, 212, 177, 0.5)';
    ctx.fillRect(-length * 0.08, -width * 0.4, 5, width * 0.8);
    ctx.save();
    ctx.translate(length * 0.03, 0);
    ctx.fillStyle = 'rgba(226, 212, 177, 0.62)';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 8 : 3.5;
      const a = (i / 10) * TAU - Math.PI / 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // Spare wheel.
    fillCircle(ctx, -length * 0.05, -width * 0.34, 7, 'rgba(25, 20, 16, 0.8)');
    fillCircle(ctx, -length * 0.05, -width * 0.34, 3.2, '#4a4338');
    rustPatches(ctx, mulberry32(971), length, width, 12);
  });
}

function drawBus(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  local(ctx, x, y, angle, () => {
    const length = 158;
    const width = 48;
    fillRR(ctx, -length / 2 + 14, -width / 2 + 18, length, width, 9, 'rgba(24, 13, 6, 0.25)');
    fillRR(ctx, -length / 2 + 25, -width / 2 + 30, length, width, 9, 'rgba(24, 13, 6, 0.13)');
    drawWheels(ctx, length, width);
    const body = '#80593b';
    const g = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
    g.addColorStop(0, shade(body, 0.22));
    g.addColorStop(0.5, body);
    g.addColorStop(1, shade(body, -0.3));
    rr(ctx, -length / 2, -width / 2, length, width, 8);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(29, 19, 12, 0.7)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Faded teal stripe along the roof.
    ctx.fillStyle = 'rgba(66, 128, 124, 0.42)';
    ctx.fillRect(-length * 0.47, -width * 0.08, length * 0.94, width * 0.16);
    ctx.fillStyle = 'rgba(224, 203, 168, 0.36)';
    ctx.fillRect(-length * 0.47, -width * 0.14, length * 0.94, 2.5);

    // Roof hatches and vents.
    for (const px of [-length * 0.3, -length * 0.02, length * 0.27]) {
      fillRR(ctx, px - 13, -width * 0.24, 26, width * 0.48, 3, 'rgba(52, 39, 28, 0.55)');
      ctx.strokeStyle = 'rgba(29, 19, 12, 0.5)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px - 10, -width * 0.2, 20, width * 0.4);
    }
    // Broken side windows seen from above as dark cuts into the body.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const px = -length * 0.36 + i * length * 0.14;
        if (rngBus(i + (side > 0 ? 7 : 0))) {
          fillRR(ctx, px, side * (width / 2 - 7) - 2.5, length * 0.095, 5, 1.5, 'rgba(15, 22, 25, 0.9)');
        }
      }
    }
    // Door gap.
    ctx.fillStyle = 'rgba(16, 12, 9, 0.75)';
    ctx.fillRect(length * 0.38, width * 0.22, 9, width * 0.3);
    // Sand drift swallowing the rear.
    ctx.save();
    const sg = ctx.createRadialGradient(length * 0.42, 0, 2, length * 0.42, 0, 42);
    sg.addColorStop(0, 'rgba(201, 152, 97, 0.96)');
    sg.addColorStop(0.6, 'rgba(195, 145, 91, 0.8)');
    sg.addColorStop(1, 'rgba(195, 145, 91, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(length * 0.42, 2, 37, 30, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    rustPatches(ctx, mulberry32(55), length, width, 18);
  });
}

function rngBus(i: number): boolean {
  return i % 2 === 0 || i === 3;
}

function drawAmbulance(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  local(ctx, x, y, angle, () => {
    const length = 114;
    const width = 48;
    fillRR(ctx, -length / 2 + 14, -width / 2 + 17, length, width, 8, 'rgba(24, 13, 6, 0.25)');
    fillRR(ctx, -length / 2 + 25, -width / 2 + 28, length, width, 8, 'rgba(24, 13, 6, 0.13)');
    drawWheels(ctx, length, width);
    const body = '#d7ccb2';
    const g = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
    g.addColorStop(0, shade(body, 0.16));
    g.addColorStop(0.5, body);
    g.addColorStop(1, shade(body, -0.22));
    rr(ctx, -length / 2, -width / 2, length, width, 9);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(47, 38, 28, 0.62)';
    ctx.lineWidth = 2.3;
    ctx.stroke();
    // Teal stripe.
    ctx.fillStyle = 'rgba(67, 142, 138, 0.8)';
    ctx.fillRect(-length * 0.45, -width * 0.1, length * 0.9, width * 0.17);
    // Cab windscreen.
    fillRR(ctx, length * 0.26, -width * 0.36, length * 0.11, width * 0.72, 5, '#20323a');
    ctx.fillStyle = 'rgba(180, 214, 215, 0.28)';
    ctx.fillRect(length * 0.29, -width * 0.28, 4, width * 0.25);
    // Red cross on the box roof.
    const cx = -length * 0.15;
    ctx.fillStyle = '#b64030';
    ctx.fillRect(cx - 4.5, -14, 9, 28);
    ctx.fillRect(cx - 14, -4.5, 28, 9);
    // Roof vents.
    fillRR(ctx, -length * 0.38, -10, 16, 20, 3, 'rgba(80, 68, 52, 0.35)');
    // Rust around wheel arches.
    rustPatches(ctx, mulberry32(441), length, width, 12);
  });
}

function drawDinerTrailer(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  local(ctx, x, y, angle, () => {
    const length = 134;
    const width = 54;
    fillRR(ctx, -length / 2 + 14, -width / 2 + 19, length, width, 9, 'rgba(24, 13, 6, 0.26)');
    fillRR(ctx, -length / 2 + 25, -width / 2 + 30, length, width, 9, 'rgba(24, 13, 6, 0.14)');
    drawWheels(ctx, length, width);
    const body = '#b8a178';
    const g = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
    g.addColorStop(0, shade(body, 0.2));
    g.addColorStop(0.5, body);
    g.addColorStop(1, shade(body, -0.28));
    rr(ctx, -length / 2, -width / 2, length, width, 10);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(44, 32, 21, 0.65)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Faded teal band.
    ctx.fillStyle = 'rgba(73, 139, 137, 0.74)';
    ctx.fillRect(-length * 0.45, width * 0.18, length * 0.9, width * 0.16);
    ctx.fillStyle = 'rgba(165, 57, 41, 0.7)';
    ctx.fillRect(-length * 0.45, width * 0.37, length * 0.9, 3.2);
    // Roof lettering.
    ctx.save();
    ctx.font = '800 28px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(52, 39, 27, 0.7)';
    ctx.fillText('DUSTLINE', 0, -8);
    ctx.font = '700 9px "JetBrains Mono Variable", monospace';
    ctx.fillStyle = 'rgba(52, 39, 27, 0.5)';
    ctx.fillText('E A T  ·  R E S T  ·  R E P E A T', 0, 7);
    ctx.restore();
    // Roof vents and broken serving hatch.
    fillRR(ctx, -length * 0.37, -width * 0.3, 19, 22, 3, 'rgba(73, 62, 48, 0.5)');
    fillRR(ctx, length * 0.26, -width * 0.3, 17, 22, 3, 'rgba(73, 62, 48, 0.5)');
    fillRR(ctx, -length * 0.05, -width * 0.33, 32, 14, 3, 'rgba(30, 25, 21, 0.65)');
    rustPatches(ctx, mulberry32(324), length, width, 16);
  });
}

/* ------------------------------------------------------------------ */
/*  Sites                                                              */
/* ------------------------------------------------------------------ */

function siteGround(
  ctx: CanvasRenderingContext2D,
  site: SiteDef,
  color = 'rgba(72, 46, 25, 0.36)',
  radius = 108,
): void {
  ctx.save();
  ctx.translate(site.x, site.y);
  const g = ctx.createRadialGradient(0, 0, 20, 0, 0, radius + 34);
  g.addColorStop(0, color);
  g.addColorStop(0.72, color.replace(/[\d.]+\)$/, '0.14)'));
  g.addColorStop(1, 'rgba(72, 46, 25, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 34, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function buildCamp(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(38, 28, 21, 0.5)', 122);
  // Charred ring around the fire.
  const fireG = ctx.createRadialGradient(x, y + 10, 0, x, y + 10, 78);
  fireG.addColorStop(0, 'rgba(215, 112, 43, 0.22)');
  fireG.addColorStop(0.5, 'rgba(30, 22, 17, 0.32)');
  fireG.addColorStop(1, 'rgba(30, 22, 17, 0)');
  ctx.fillStyle = fireG;
  ctx.beginPath();
  ctx.ellipse(x, y + 10, 82, 70, 0, 0, TAU);
  ctx.fill();

  drawTent(ctx, x - 62, y - 42, -0.28, 82, 58, '#7d4a33', '#a26243');
  obstacles.push({ x: x - 62, y: y - 42, r: 34, kind: 'site' });
  drawTent(ctx, x + 56, y + 46, 0.38, 72, 54, '#8b6140', '#b07d52');
  obstacles.push({ x: x + 56, y: y + 46, r: 31, kind: 'site' });

  // Fire pit.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    fillCircle(ctx, x + Math.cos(a) * 20, y + 10 + Math.sin(a) * 16, 4.2, i % 2 ? '#6d5a4a' : '#55463a');
    fillCircle(ctx, x + Math.cos(a) * 20 - 1, y + 10 + Math.sin(a) * 16 - 1.3, 1.7, 'rgba(255, 210, 150, 0.25)');
  }
  fillEllipse(ctx, x, y + 10, 15, 12, 0, '#211710');
  ctx.strokeStyle = '#3e2b1f';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 10, y + 5);
  ctx.lineTo(x + 9, y + 15);
  ctx.moveTo(x + 9, y + 5);
  ctx.lineTo(x - 8, y + 16);
  ctx.stroke();
  const ember = ctx.createRadialGradient(x, y + 10, 0, x, y + 10, 18);
  ember.addColorStop(0, 'rgba(255, 138, 55, 0.7)');
  ember.addColorStop(1, 'rgba(255, 110, 35, 0)');
  ctx.fillStyle = ember;
  ctx.beginPath();
  ctx.ellipse(x, y + 10, 18, 14, 0, 0, TAU);
  ctx.fill();

  // Crates.
  drawCrate(ctx, x + 46, y - 58, 30, 26, 0.18, '#8a653f');
  drawCrate(ctx, x + 72, y - 48, 22, 20, -0.25, '#7c5b39');
  obstacles.push({ x: x + 54, y: y - 55, r: 24, kind: 'site' });

  // Sharpened barricade logs.
  const spikes = (sx: number, sy: number, ang: number, count: number): void => {
    local(ctx, sx, sy, ang, () => {
      for (let i = 0; i < count; i++) {
        const py = (i - (count - 1) / 2) * 9;
        ctx.strokeStyle = 'rgba(30, 20, 13, 0.3)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(3, py + 5);
        ctx.lineTo(35, py - 1);
        ctx.stroke();
        ctx.strokeStyle = '#6f5338';
        ctx.lineWidth = 4.4;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(34, py);
        ctx.stroke();
        ctx.fillStyle = '#a7875c';
        ctx.beginPath();
        ctx.moveTo(34, py - 3);
        ctx.lineTo(42, py);
        ctx.lineTo(34, py + 3);
        ctx.closePath();
        ctx.fill();
      }
    });
  };
  spikes(x + 12, y - 14, -0.3, 5);
  spikes(x - 86, y + 52, 0.55, 4);

  // Red rag markers on poles.
  fillCircle(ctx, x + 96, y - 10, 4, '#3f2d20');
  ctx.strokeStyle = '#5d4430';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + 96, y - 10);
  ctx.lineTo(x + 96, y - 44);
  ctx.stroke();
  ctx.fillStyle = '#a34131';
  ctx.beginPath();
  ctx.moveTo(x + 96, y - 43);
  ctx.lineTo(x + 118, y - 36);
  ctx.lineTo(x + 96, y - 28);
  ctx.closePath();
  ctx.fill();
  siteGround(ctx, site, 'rgba(44, 31, 22, 0.2)', 138);
}

function buildWell(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(77, 52, 30, 0.34)', 100);
  // Dry cracked mud around the well.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.2;
    const r1 = 46 + (i % 3) * 11;
    ctx.strokeStyle = 'rgba(70, 46, 27, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, r1, a, a + 0.32);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a + 0.32) * r1, y + Math.sin(a + 0.32) * r1);
    ctx.lineTo(x + Math.cos(a + 0.5) * (r1 + 12), y + Math.sin(a + 0.5) * (r1 + 12));
    ctx.stroke();
  }
  // Stone ring.
  blobShadow(ctx, x, y, 36, 33, 0, 0.32);
  fillCircle(ctx, x + 11, y + 17, 31, 'rgba(24, 13, 6, 0.25)');
  fillCircle(ctx, x, y, 32, '#6f5c4c');
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const px = x + Math.cos(a) * 27;
    const py = y + Math.sin(a) * 27;
    fillCircle(ctx, px, py, 8.2, i % 2 ? '#94806c' : '#806c5a');
    fillCircle(ctx, px - 2, py - 2.2, 4, 'rgba(255, 228, 184, 0.2)');
  }
  const hole = ctx.createRadialGradient(x, y, 2, x, y, 23);
  hole.addColorStop(0, '#18110d');
  hole.addColorStop(0.72, '#261a13');
  hole.addColorStop(1, 'rgba(35, 24, 16, 0.2)');
  fillCircle(ctx, x, y, 21, '#1c1410');
  fillCircle(ctx, x, y, 20, hole as unknown as string);
  // Wooden crossbar and bucket.
  fillRR(ctx, x - 38, y - 7, 76, 10, 4, '#5c402b');
  fillRR(ctx, x - 38, y - 7, 76, 3.5, 2, 'rgba(205, 160, 102, 0.35)');
  fillCircle(ctx, x - 38, y - 2, 7, '#483222');
  fillCircle(ctx, x + 38, y - 2, 7, '#483222');
  fillCircle(ctx, x - 39.5, y - 3.5, 3.3, '#7a583b');
  fillCircle(ctx, x + 36.5, y - 3.5, 3.3, '#7a583b');
  ctx.strokeStyle = 'rgba(196, 170, 120, 0.8)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x + 12, y - 1);
  ctx.lineTo(x + 14, y + 22);
  ctx.stroke();
  fillRR(ctx, x + 7, y + 19, 15, 13, 3, '#7a5b3c');
  fillRR(ctx, x + 9, y + 21, 11, 4, 1.5, '#2a1c14');
  fillCircle(ctx, x + 14.5, y + 25, 4, '#1b1310');
  obstacles.push({ x, y, r: 31, kind: 'site' });

  // Handcart and cans.
  local(ctx, x + 52, y + 34, 0.42, () => {
    fillRR(ctx, -21, -12, 46, 28, 5, 'rgba(24, 13, 6, 0.22)');
    fillRR(ctx, -24, -14, 44, 26, 4, '#6e5238');
    fillRR(ctx, -21, -11, 38, 20, 3, '#8a6a48');
    fillCircle(ctx, -18, 15, 8, '#2b211a');
    fillCircle(ctx, -18, 15, 3.2, '#7c6248');
    fillCircle(ctx, 13, 15, 8, '#2b211a');
    fillCircle(ctx, 13, 15, 3.2, '#7c6248');
    ctx.strokeStyle = '#5b402b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(37, 2);
    ctx.stroke();
  });
  obstacles.push({ x: x + 52, y: y + 34, r: 23, kind: 'site' });
  for (let i = 0; i < 3; i++) {
    const px = x - 46 - i * 3;
    const py = y + 40 + i * 11;
    fillRR(ctx, px - 8, py - 11, 16, 21, 4, i === 1 ? '#58716b' : '#766450');
    fillRR(ctx, px - 8, py - 2, 16, 4, 1, 'rgba(226, 198, 147, 0.4)');
    fillCircle(ctx, px, py - 11, 3.2, '#3f342a');
  }
  obstacles.push({ x: x - 49, y: y + 51, r: 12, kind: 'site' });
}

function buildDiner(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(76, 53, 32, 0.32)', 128);
  // Oil stains and parking tracks.
  for (let i = 0; i < 6; i++) {
    fillEllipse(ctx, x - 56 + i * 24, y + 48, 15 + (i % 2) * 8, 7, 0.2, 'rgba(35, 24, 16, 0.16)');
  }
  drawDinerTrailer(ctx, x - 8, y - 8, -0.1);
  obstacles.push({ x: x - 43, y: y - 4, r: 27, kind: 'site' });
  obstacles.push({ x: x + 27, y: y - 12, r: 27, kind: 'site' });

  // Torn awning over an outdoor counter.
  local(ctx, x - 6, y + 48, -0.04, () => {
    fillRR(ctx, -48, -8, 98, 36, 4, 'rgba(24, 13, 6, 0.22)');
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(159, 64, 46, 0.9)' : 'rgba(214, 196, 162, 0.9)';
      ctx.beginPath();
      const sx = -52 + i * 13;
      ctx.moveTo(sx, -10);
      ctx.lineTo(sx + 13, -10);
      ctx.lineTo(sx + 16, 20 + ((i * 7) % 9));
      ctx.lineTo(sx + 2, 15 + ((i * 5) % 7));
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(38, 26, 17, 0.4)';
    ctx.fillRect(-52, -10, 104, 5);
    fillCircle(ctx, -50, 22, 3.6, '#3b2b20');
    fillCircle(ctx, 50, 22, 3.6, '#3b2b20');
    ctx.strokeStyle = '#5d4531';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-46, 27);
    ctx.lineTo(46, 27);
    ctx.stroke();
    ctx.strokeStyle = '#8b6b4c';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-46, 25.5);
    ctx.lineTo(46, 25.5);
    ctx.stroke();
  });

  // Tables.
  for (const [tx, ty, broken] of [
    [x - 62, y + 56, false],
    [x + 44, y + 64, true],
  ] as [number, number, boolean][]) {
    blobShadow(ctx, tx, ty, 14, 11, 0, 0.24);
    fillCircle(ctx, tx, ty, 12, broken ? '#6d5a49' : '#9b8163');
    fillCircle(ctx, tx, ty, 8, '#b39a79');
    if (broken) {
      fillCircle(ctx, tx + 3, ty - 2, 5, 'rgba(39, 27, 18, 0.65)');
    } else {
      fillCircle(ctx, tx - 3, ty + 2, 2.2, '#4b3a2b');
      fillRR(ctx, tx + 2, ty - 4, 4, 6, 1, 'rgba(75, 130, 129, 0.8)');
    }
  }
  obstacles.push({ x: x + 44, y: y + 64, r: 12, kind: 'site' });

  // Supply crates by the trailer hitch.
  drawCrate(ctx, x + 62, y + 18, 27, 24, 0.22, '#8b6a45');
  obstacles.push({ x: x + 62, y: y + 18, r: 18, kind: 'site' });
  // A tipped sign post.
  local(ctx, x - 84, y - 26, -0.35, () => {
    ctx.strokeStyle = 'rgba(24, 13, 6, 0.18)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(3, 4);
    ctx.lineTo(39, 20);
    ctx.stroke();
    fillCircle(ctx, 0, 0, 5, '#4a3627');
    fillRR(ctx, 2, -8, 42, 20, 3, '#8b3f30');
    ctx.save();
    ctx.rotate(0.45);
    ctx.font = '800 13px "Barlow Condensed", sans-serif';
    ctx.fillStyle = 'rgba(236, 216, 178, 0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OPEN', 24, 2);
    ctx.restore();
  });
}

function buildClinic(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(78, 68, 51, 0.32)', 124);
  // Old helipad marking.
  ctx.save();
  ctx.translate(x - 18, y + 4);
  ctx.strokeStyle = 'rgba(224, 210, 178, 0.16)';
  ctx.lineWidth = 5;
  ctx.setLineDash([16, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, 94, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  drawAmbulance(ctx, x - 18, y + 5, 0.15);
  const cosA = Math.cos(0.15);
  const sinA = Math.sin(0.15);
  for (const lx of [-27, 27]) {
    obstacles.push({
      x: x - 18 + lx * cosA,
      y: y + 5 + lx * sinA,
      r: 26,
      kind: 'site',
    });
  }

  drawTent(ctx, x + 52, y + 52, 0.18, 64, 52, '#d0c4a8', '#4c8f8a');
  // Red cross on the tent roof.
  local(ctx, x + 52, y + 52, 0.18, () => {
    ctx.fillStyle = '#b33d2e';
    ctx.fillRect(-3.3, -11, 6.6, 22);
    ctx.fillRect(-11, -3.3, 22, 6.6);
  });
  obstacles.push({ x: x + 52, y: y + 52, r: 29, kind: 'site' });

  drawCrate(ctx, x + 56, y - 40, 28, 24, -0.15, '#74807a');
  drawCrate(ctx, x + 76, y - 26, 20, 18, 0.2, '#8d7b62');
  fillCircle(ctx, x + 70, y - 20, 3, 'rgba(179, 61, 46, 0.9)');
  obstacles.push({ x: x + 63, y: y - 36, r: 23, kind: 'site' });

  // IV stand and a toppled drip bag.
  const px = x - 74;
  const py = y - 38;
  ctx.strokeStyle = '#9da4a1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(px, py + 18);
  ctx.lineTo(px, py - 14);
  ctx.moveTo(px - 7, py - 10);
  ctx.lineTo(px + 7, py - 10);
  ctx.stroke();
  fillCircle(ctx, px - 8, py + 18, 3, '#6a6e6b');
  fillCircle(ctx, px + 8, py + 18, 3, '#6a6e6b');
  fillRR(ctx, px + 4, py - 9, 8, 13, 3, 'rgba(128, 194, 191, 0.78)');
  fillCircle(ctx, px, py + 18, 3.4, '#6a6e6b');
  fillCircle(ctx, px + 12, py + 20, 15, 'rgba(94, 30, 22, 0.13)');
}

function buildRelay(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(70, 60, 47, 0.34)', 130);
  // Concrete pad.
  local(ctx, x, y, 0.2, () => {
    fillRR(ctx, -43, -43, 86, 86, 7, '#786b5c');
    fillRR(ctx, -39, -39, 78, 78, 5, '#8e8170');
    ctx.strokeStyle = 'rgba(45, 36, 28, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-39, 11);
    ctx.lineTo(39, 16);
    ctx.moveTo(17, -39);
    ctx.lineTo(13, 39);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232, 188, 102, 0.28)';
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(-34, -34, 68, 68);
    ctx.setLineDash([]);
  });

  // Long lattice shadow reaching down and right.
  ctx.save();
  ctx.strokeStyle = 'rgba(24, 14, 7, 0.2)';
  ctx.lineWidth = 4.5;
  const sx = x + 70;
  const sy = y + 82;
  ctx.beginPath();
  ctx.moveTo(x - 25, y - 25);
  ctx.lineTo(sx - 25, sy - 25);
  ctx.lineTo(sx + 25, sy - 25);
  ctx.lineTo(sx + 25, sy + 25);
  ctx.lineTo(sx - 25, sy + 25);
  ctx.lineTo(sx - 25, sy - 25);
  ctx.moveTo(sx - 25, sy - 25);
  ctx.lineTo(sx + 25, sy + 25);
  ctx.moveTo(sx + 25, sy - 25);
  ctx.lineTo(sx - 25, sy + 25);
  ctx.stroke();
  fillRR(ctx, sx - 42, sy - 26, 84, 58, 5, 'rgba(24, 14, 7, 0.12)');
  ctx.restore();

  // Tower footprint.
  local(ctx, x, y, 0.2, () => {
    fillRR(ctx, -25, -25, 50, 50, 4, 'rgba(38, 30, 24, 0.25)');
    ctx.strokeStyle = '#4e4942';
    ctx.lineWidth = 4;
    ctx.strokeRect(-21, -21, 42, 42);
    ctx.strokeStyle = '#8a8378';
    ctx.lineWidth = 2;
    ctx.strokeRect(-21, -21, 42, 42);
    ctx.strokeStyle = 'rgba(74, 68, 61, 0.9)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-21, -21);
    ctx.lineTo(21, 21);
    ctx.moveTo(21, -21);
    ctx.lineTo(-21, 21);
    ctx.moveTo(0, -21);
    ctx.lineTo(0, 21);
    ctx.moveTo(-21, 0);
    ctx.lineTo(21, 0);
    ctx.stroke();
    for (const [cx, cy] of [
      [-22, -22],
      [22, -22],
      [22, 22],
      [-22, 22],
      [0, 0],
    ] as [number, number][]) {
      fillCircle(ctx, cx + 2, cy + 2, 5.6, 'rgba(20, 14, 10, 0.3)');
      fillCircle(ctx, cx, cy, 5.2, '#857f76');
      fillCircle(ctx, cx - 1.4, cy - 1.4, 2.4, '#c4bcae');
    }
    // Signal dish.
    fillCircle(ctx, 8, -7, 11, '#b3aa9a');
    fillCircle(ctx, 8, -7, 7.5, '#7a7265');
    ctx.strokeStyle = '#ddd3bc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, -7);
    ctx.lineTo(17, -15);
    ctx.stroke();
    fillCircle(ctx, 17, -15, 2.2, '#e1d7c0');
    // Red beacon.
    ctx.fillStyle = 'rgba(255, 92, 58, 0.9)';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 92, 58, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, TAU);
    ctx.stroke();
    // Half-faded stencil.
    ctx.save();
    ctx.rotate(-0.2);
    ctx.font = '800 13px "Barlow Condensed", sans-serif';
    ctx.fillStyle = 'rgba(236, 208, 158, 0.7)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RELAY 7', 0, 35);
    ctx.restore();
  });
  obstacles.push({ x, y, r: 34, kind: 'site' });

  // Equipment shed.
  local(ctx, x + 70, y + 46, 0.08, () => {
    rectShadow(ctx, -23, -17, 46, 34, 3, 0.25);
    fillRR(ctx, -23, -17, 46, 34, 3, '#5a544d');
    fillRR(ctx, -20, -14, 40, 28, 2, '#71695f');
    ctx.strokeStyle = 'rgba(210, 190, 150, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-20, 4);
    ctx.lineTo(20, 4);
    ctx.stroke();
    fillCircle(ctx, -15, -9, 3, '#382d24');
    rustPatches(ctx, mulberry32(507), 40, 28, 6);
  });
  obstacles.push({ x: x + 70, y: y + 46, r: 25, kind: 'site' });

  // Cable spool and drums.
  for (const [dx, dy, tone] of [
    [-64, 40, '#7e4a34'],
    [-50, 64, '#5e6660'],
  ] as [number, number, string][]) {
    drawBarrel(ctx, x + dx, y + dy, 13, tone);
  }
  obstacles.push({ x: x - 58, y: y + 52, r: 19, kind: 'site' });
  local(ctx, x - 88, y - 18, 0.2, () => {
    blobShadow(ctx, 0, 0, 18, 16, 0, 0.22);
    fillCircle(ctx, 0, 0, 16, '#5a4633');
    fillCircle(ctx, 0, 0, 11, '#3d2f23');
    fillCircle(ctx, 0, 0, 5, '#7c6146');
  });
}

function buildConvoy(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(63, 49, 33, 0.38)', 134);
  // Tire ruts.
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = 'rgba(65, 46, 29, 0.18)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x - 112 + i * 70, y + 90);
    ctx.quadraticCurveTo(x - 60 + i * 60, y + 64, x - 20 + i * 48, y + 82);
    ctx.stroke();
  }
  drawMilitaryTruck(ctx, x - 12, y - 4, 0.15);
  obstacles.push({ x: x - 46, y: y - 2, r: 27, kind: 'site' });
  obstacles.push({ x: x + 20, y: y + 2, r: 27, kind: 'site' });

  // Crate stack.
  drawCrate(ctx, x + 56, y + 54, 34, 28, 0.14, '#7d7048');
  drawCrate(ctx, x + 84, y + 42, 26, 22, -0.2, '#6f704d');
  drawCrate(ctx, x + 62, y + 82, 28, 24, 0.3, '#8c744b');
  obstacles.push({ x: x + 66, y: y + 60, r: 31, kind: 'site' });

  // Fuel drums.
  drawBarrel(ctx, x + 64, y - 46, 15, '#6f6d4d');
  drawBarrel(ctx, x + 90, y - 34, 14, '#8a4e35');
  drawBarrel(ctx, x + 38, y - 58, 13, '#5f6b62');
  obstacles.push({ x: x + 66, y: y - 44, r: 27, kind: 'site' });

  // Sandbag emplacement.
  local(ctx, x - 70, y + 64, -0.35, () => {
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 4 - row; i++) {
        const px = -28 + row * 9 + i * 19;
        const py = 13 - row * 14;
        fillEllipse(ctx, px + 3, py + 4, 14, 7.5, 0, 'rgba(24, 13, 6, 0.2)');
        fillEllipse(ctx, px, py, 13, 7, 0, '#9c8863');
        fillEllipse(ctx, px - 1.5, py - 1.5, 9, 4.4, 0, '#b09a73');
      }
    }
  });
  obstacles.push({ x: x - 70, y: y + 64, r: 21, kind: 'site' });

  // Toppled sign.
  local(ctx, x - 52, y - 72, -0.2, () => {
    ctx.strokeStyle = '#6c5940';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(0, -20);
    ctx.stroke();
    fillRR(ctx, -20, -36, 40, 20, 2, '#6c6a4d');
    ctx.font = '800 12px "Barlow Condensed", sans-serif';
    ctx.fillStyle = 'rgba(233, 218, 184, 0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CONVOY 13', 0, -26);
  });
}

function buildBus(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(69, 48, 30, 0.34)', 132);
  // Skid trails.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = 'rgba(58, 39, 24, 0.16)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x - 104, y + 24 + i * 10);
    ctx.quadraticCurveTo(x - 70, y + 14 + i * 8, x - 42, y + 30 + i * 6);
    ctx.stroke();
  }
  const angle = -0.2;
  drawBus(ctx, x, y, angle);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  for (const lx of [-43, 0, 43]) {
    obstacles.push({ x: x + lx * cosA, y: y + lx * sinA, r: 24, kind: 'site' });
  }
  // Suitcases spilling out of the rear.
  local(ctx, x + 68, y + 46, 0.25, () => {
    fillRR(ctx, 3, 5, 34, 24, 4, 'rgba(24, 13, 6, 0.22)');
    fillRR(ctx, 0, 0, 34, 24, 4, '#72533a');
    fillRR(ctx, 0, 0, 34, 5, 2, '#8e6a49');
    ctx.strokeStyle = '#443020';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(17, 0, 8, Math.PI, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(230, 204, 160, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, 8);
    ctx.lineTo(26, 8);
    ctx.stroke();
  });
  obstacles.push({ x: x + 68, y: y + 46, r: 21, kind: 'site' });
}

function buildHollow(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(83, 61, 38, 0.3)', 120);
  // Pale salt ring and cracked ground.
  ctx.strokeStyle = 'rgba(237, 214, 176, 0.24)';
  ctx.lineWidth = 3;
  ctx.setLineDash([22, 16]);
  ctx.beginPath();
  ctx.arc(x, y, 86, 0.4, 4.7);
  ctx.stroke();
  ctx.setLineDash([]);

  drawDeadTree(ctx, x - 52, y - 26, 9102);
  obstacles.push({ x: x - 52, y: y - 26, r: 15, kind: 'site' });
  drawDeadTree(ctx, x + 44, y + 32, 5521);
  obstacles.push({ x: x + 44, y: y + 32, r: 17, kind: 'site' });

  // Broken stone wall, two segments.
  local(ctx, x - 16, y - 68, 0.14, () => {
    rectShadow(ctx, -42, -11, 84, 22, 3, 0.24);
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 5 - row; i++) {
        const bx = -40 + i * 17 + (row ? 7 : 0);
        fillRR(ctx, bx, -10 + row * 10, 15, 9, 2, (i + row) % 2 ? '#8f7e6c' : '#7a695a');
      }
    }
    fillRR(ctx, 14, -12, 20, 12, 2, 'rgba(126, 109, 92, 0)');
    ctx.fillStyle = '#9b8a77';
    ctx.beginPath();
    ctx.moveTo(20, -11);
    ctx.lineTo(37, -8);
    ctx.lineTo(31, -2);
    ctx.lineTo(22, -2);
    ctx.closePath();
    ctx.fill();
  });
  obstacles.push({ x: x - 16, y: y - 68, r: 23, kind: 'site' });

  local(ctx, x + 64, y - 22, 1.05, () => {
    rectShadow(ctx, -28, -9, 56, 18, 3, 0.22);
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 3 - row; i++) {
        fillRR(ctx, -25 + i * 16 + (row ? 5 : 0), -8 + row * 8, 14, 8, 2, (i + row) % 2 ? '#887765' : '#726255');
      }
    }
  });
  obstacles.push({ x: x + 64, y: y - 22, r: 21, kind: 'site' });

  drawBones(ctx, x - 12, y + 28, 0.35, 1.15);
  drawBones(ctx, x - 56, y + 54, -0.5, 0.72);
  // Empty rib cage.
  ctx.strokeStyle = 'rgba(226, 208, 174, 0.72)';
  ctx.lineWidth = 2.2;
  let lastX = x + 12;
  let lastY = y + 62;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(lastX, lastY, 16 - i * 1.8, -1.25, 1.1);
    ctx.stroke();
    lastX += 16;
    lastY -= 2;
  }
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 56);
  ctx.lineTo(x + 72, y + 48);
  ctx.stroke();
  drawShrub(ctx, x - 84, y + 18, 1.2, mulberry32(616));
  drawShrub(ctx, x + 20, y - 26, 0.9, mulberry32(617));
}

function buildMarket(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  siteGround(ctx, site, 'rgba(62, 46, 32, 0.36)', 130);
  // Faded tiled forecourt.
  local(ctx, x, y, -0.08, () => {
    ctx.strokeStyle = 'rgba(228, 204, 164, 0.14)';
    ctx.lineWidth = 2;
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 26, -80);
      ctx.lineTo(i * 26, 80);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-82, i * 25);
      ctx.lineTo(82, i * 25);
      ctx.stroke();
    }
  });
  drawStall(ctx, x - 58, y - 44, -0.2, '#974235', mulberry32(101));
  obstacles.push({ x: x - 58, y: y - 44, r: 27, kind: 'site' });
  drawStall(ctx, x + 48, y - 48, 0.12, '#3f7b77', mulberry32(102));
  obstacles.push({ x: x + 48, y: y - 48, r: 27, kind: 'site' });
  drawStall(ctx, x - 6, y + 56, 0.03, '#b08137', mulberry32(103));
  obstacles.push({ x: x - 6, y: y + 56, r: 27, kind: 'site' });

  drawCrate(ctx, x + 64, y + 44, 30, 26, 0.25, '#876541');
  drawCrate(ctx, x + 84, y + 66, 22, 20, -0.1, '#785a3c');
  obstacles.push({ x: x + 68, y: y + 48, r: 25, kind: 'site' });

  // Dry fountain / cistern at the centre.
  blobShadow(ctx, x - 2, y - 4, 21, 19, 0, 0.25);
  fillCircle(ctx, x - 2, y - 4, 20, '#766b5c');
  fillCircle(ctx, x - 2, y - 4, 15, '#5c5144');
  fillCircle(ctx, x - 2, y - 4, 11, '#2e2922');
  fillCircle(ctx, x - 5, y - 7, 4, 'rgba(225, 202, 160, 0.16)');

  // Banner pole.
  const bx = x - 96;
  const by = y + 14;
  ctx.strokeStyle = '#57402d';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx, by - 52);
  ctx.stroke();
  ctx.fillStyle = 'rgba(161, 65, 48, 0.88)';
  ctx.beginPath();
  ctx.moveTo(bx, by - 50);
  ctx.lineTo(bx + 28, by - 43);
  ctx.lineTo(bx + 24, by - 31);
  ctx.lineTo(bx, by - 35);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(46, 31, 20, 0.45)';
  ctx.beginPath();
  ctx.arc(bx + 14, by - 41, 5, 0, TAU);
  ctx.fill();
  fillCircle(ctx, bx, by, 5, '#3f2e20');
}

function buildSpire(ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]): void {
  const { x, y } = site;
  // Octagonal concrete pad.
  local(ctx, x, y, 0, () => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      pts.push([Math.cos(a) * 84, Math.sin(a) * 84]);
    }
    fillEllipse(ctx, 10, 15, 92, 86, 0, 'rgba(24, 13, 6, 0.24)');
    ctx.beginPath();
    pts.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = '#7d705f';
    ctx.fill();
    ctx.strokeStyle = 'rgba(42, 32, 24, 0.6)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const inner = pts.map(([px, py]) => [px * 0.9, py * 0.9]);
    ctx.beginPath();
    inner.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = '#8f8270';
    ctx.fill();
    // Faded hazard border.
    ctx.save();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(223, 176, 74, 0.5)' : 'rgba(45, 36, 28, 0.45)';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 66, Math.sin(a) * 66);
      ctx.lineTo(Math.cos(a + 0.22) * 66, Math.sin(a + 0.22) * 66);
      ctx.lineTo(Math.cos(a + 0.25) * 75, Math.sin(a + 0.25) * 75);
      ctx.lineTo(Math.cos(a + 0.03) * 75, Math.sin(a + 0.03) * 75);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Landing rings.
    ctx.strokeStyle = 'rgba(225, 210, 180, 0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 57, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(40, 31, 24, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-70, 22);
    ctx.lineTo(-20, 32);
    ctx.lineTo(8, 58);
    ctx.moveTo(42, -62);
    ctx.lineTo(30, -28);
    ctx.stroke();
    // Big stencil H.
    ctx.save();
    ctx.rotate(0.1);
    ctx.font = '800 42px "Barlow Condensed", sans-serif';
    ctx.fillStyle = 'rgba(238, 224, 194, 0.28)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', 0, 2);
    ctx.restore();
  });

  // Long mast shadow.
  ctx.save();
  ctx.strokeStyle = 'rgba(22, 13, 7, 0.22)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 66, y + 98);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + 14, y + 20);
  ctx.lineTo(x + 94, y + 76);
  ctx.moveTo(x + 40, y + 58);
  ctx.lineTo(x + 104, y + 92);
  ctx.stroke();
  ctx.restore();

  // Mast base.
  local(ctx, x, y, 0.12, () => {
    fillCircle(ctx, 2, 3, 31, 'rgba(24, 13, 6, 0.35)');
    fillCircle(ctx, 0, 0, 30, '#5a5046');
    fillCircle(ctx, 0, 0, 24, '#877c6c');
    for (const [lx, ly] of [
      [-16, -16],
      [16, -16],
      [16, 16],
      [-16, 16],
    ] as [number, number][]) {
      fillCircle(ctx, lx, ly, 5, '#3b332b');
      fillCircle(ctx, lx - 1.2, ly - 1.2, 2.3, '#b2a692');
    }
    ctx.strokeStyle = '#4d453c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-16, -16);
    ctx.lineTo(16, 16);
    ctx.moveTo(16, -16);
    ctx.lineTo(-16, 16);
    ctx.stroke();
    fillCircle(ctx, 0, 0, 9, '#3b3630');
    fillCircle(ctx, 0, 0, 5.2, '#c6b8a0');
    fillCircle(ctx, -1.2, -1.2, 3, '#f0dfbd');
    // Dish.
    fillCircle(ctx, 18, -9, 10, '#b9ae9c');
    fillCircle(ctx, 18, -9, 7, '#7f7566');
    ctx.strokeStyle = '#e2d5bd';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(18, -9);
    ctx.lineTo(27, -17);
    ctx.stroke();
    fillCircle(ctx, 27, -17, 2, '#e3d5ba');
  });
  obstacles.push({ x, y, r: 31, kind: 'site' });

  // Radio console.
  local(ctx, x + 56, y + 48, 0.08, () => {
    rectShadow(ctx, -22, -16, 44, 32, 4, 0.26);
    fillRR(ctx, -22, -16, 44, 32, 4, '#5c554b');
    fillRR(ctx, -19, -13, 38, 26, 3, '#776e60');
    fillRR(ctx, -13, -9, 16, 10, 2, '#2c3a37');
    fillRR(ctx, 7, -9, 9, 9, 2, '#b08a42');
    ctx.fillStyle = '#4b4035';
    ctx.fillRect(-13, 4, 28, 3);
    ctx.fillStyle = 'rgba(109, 201, 186, 0.86)';
    ctx.beginPath();
    ctx.arc(-11, 10, 2.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(230, 163, 70, 0.8)';
    ctx.beginPath();
    ctx.arc(-4, 10, 2.2, 0, TAU);
    ctx.fill();
  });
  obstacles.push({ x: x + 57, y: y + 49, r: 23, kind: 'site' });

  // Empty flare drums and a fuel can.
  drawBarrel(ctx, x - 54, y + 46, 13, '#7b6c4c');
  drawBarrel(ctx, x - 76, y + 38, 11, '#934f37');
  obstacles.push({ x: x - 61, y: y + 44, r: 19, kind: 'site' });
  // Spare cable reel.
  local(ctx, x - 54, y - 46, 0.3, () => {
    blobShadow(ctx, 0, 0, 17, 15, 0, 0.2);
    fillCircle(ctx, 0, 0, 15, '#5a4533');
    fillCircle(ctx, 0, 0, 10, '#342920');
    fillCircle(ctx, 0, 0, 4.6, '#8a6d4f');
  });
  obstacles.push({ x: x - 54, y: y - 46, r: 15, kind: 'site' });
}

const SITE_BUILDERS: Record<
  SiteKind,
  (ctx: CanvasRenderingContext2D, site: SiteDef, obstacles: Obstacle[]) => void
> = {
  camp: buildCamp,
  well: buildWell,
  diner: buildDiner,
  clinic: buildClinic,
  relay: buildRelay,
  convoy: buildConvoy,
  bus: buildBus,
  hollow: buildHollow,
  market: buildMarket,
  beacon: buildSpire,
};

/* ------------------------------------------------------------------ */
/*  World assembly                                                     */
/* ------------------------------------------------------------------ */

export function buildWorld(): WorldData {
  const obstacles: Obstacle[] = [];
  const terrain = document.createElement('canvas');
  terrain.width = WORLD_W;
  terrain.height = WORLD_H;
  const ctx = terrain.getContext('2d');
  if (!ctx) throw new Error('Could not create terrain canvas');

  const rng = mulberry32(0xd057a4e);
  drawGround(ctx, rng);
  drawRoad(ctx, rng);

  // Sites are drawn in a stable order. Visuals and colliders come from the same builder.
  for (const site of SITES) {
    SITE_BUILDERS[site.kind](ctx, site, obstacles);
  }

  // Loose desert decoration (no collision).
  for (let i = 0; i < 24; i++) {
    let placed = false;
    for (let tries = 0; tries < 40 && !placed; tries++) {
      const x = randRange(rng, 60, WORLD_W - 60);
      const y = randRange(rng, 60, WORLD_H - 60);
      if (SITES.some((s) => dist(x, y, s.x, s.y) < s.radius + 12)) continue;
      if (obstacles.some((o) => dist(x, y, o.x, o.y) < o.r + 18)) continue;
      drawCactus(ctx, x, y, randRange(rng, 0.75, 1.15), rng);
      placed = true;
    }
  }
  for (let i = 0; i < 95; i++) {
    const x = randRange(rng, 40, WORLD_W - 40);
    const y = randRange(rng, 40, WORLD_H - 40);
    if (SITES.some((s) => dist(x, y, s.x, s.y) < 58)) continue;
    drawShrub(ctx, x, y, randRange(rng, 0.7, 1.35), rng);
  }
  for (let i = 0; i < 420; i++) {
    const x = randRange(rng, 20, WORLD_W - 20);
    const y = randRange(rng, 20, WORLD_H - 20);
    if (SITES.some((s) => dist(x, y, s.x, s.y) < 40)) continue;
    drawGrassTuft(ctx, x, y, rng);
  }
  for (const [bx, by, br, bs] of [
    [930, 760, 0.5, 1],
    [2340, 1520, -0.8, 1.1],
    [2620, 1040, 1.3, 0.9],
    [430, 1310, 2.2, 0.85],
    [1850, 2140, -0.2, 1],
    [2980, 2000, 0.9, 0.9],
    [1300, 1480, -1.2, 0.75],
    [2080, 690, 2.6, 0.85],
  ] as [number, number, number, number][]) {
    drawBones(ctx, bx, by, br, bs);
  }

  // Roadside wrecks: good cover and landmarks.
  const wrecks: {
    x: number;
    y: number;
    angle: number;
    kind: 'sedan' | 'pickup';
    color: string;
    seed: number;
  }[] = [
    { x: 1160, y: 840, angle: 0.6, kind: 'sedan', color: '#8a5a3e', seed: 11 },
    { x: 1950, y: 1110, angle: -0.5, kind: 'pickup', color: '#67756d', seed: 12 },
    { x: 2140, y: 1530, angle: 0.25, kind: 'sedan', color: '#9b7445', seed: 13 },
    { x: 3010, y: 1120, angle: -0.7, kind: 'pickup', color: '#76604b', seed: 14 },
    { x: 350, y: 1690, angle: 0.5, kind: 'sedan', color: '#7a4d34', seed: 15 },
    { x: 1430, y: 2130, angle: -0.2, kind: 'pickup', color: '#6e6553', seed: 16 },
    { x: 2500, y: 1740, angle: 0.4, kind: 'sedan', color: '#8a6f51', seed: 17 },
  ];
  for (const w of wrecks) {
    drawSimpleVehicle(ctx, w.x, w.y, w.angle, w.kind, w.color, mulberry32(w.seed), 1);
    const cosA = Math.cos(w.angle);
    const sinA = Math.sin(w.angle);
    for (const off of [-24, 24]) {
      obstacles.push({ x: w.x + off * cosA, y: w.y + off * sinA, r: 24, kind: 'wreck' });
    }
  }

  // Rock formations: scattered cover that blocks movement and sight.
  const rocks: (Vec2 & { r: number; seed: number })[] = [];
  let rockTries = 0;
  while (rocks.length < 30 && rockTries++ < 900) {
    const big = rocks.length < 7;
    const r = big ? randRange(rng, 58, 78) : randRange(rng, 22, 52);
    const x = randRange(rng, 100, WORLD_W - 100);
    const y = randRange(rng, 100, WORLD_H - 100);
    if (dist(x, y, PLAYER_START.x, PLAYER_START.y) < 170 + r) continue;
    if (SITES.some((s) => dist(x, y, s.x, s.y) < s.radius + 86 + r)) continue;
    const road = nearestRoadPoint(x, y);
    if (road.d < 62 + r) continue;
    if (wrecks.some((w) => dist(x, y, w.x, w.y) < 86 + r)) continue;
    if (rocks.some((o) => dist(x, y, o.x, o.y) < o.r + r + 44)) continue; // keep clusters readable
    rocks.push({ x, y, r, seed: rockTries * 131 + 7 });
  }
  rocks.sort((a, b) => a.y - b.y);
  for (const rock of rocks) {
    drawRock(ctx, rock.x, rock.y, rock.r, mulberry32(rock.seed));
    obstacles.push({ x: rock.x, y: rock.y, r: rock.r * 0.86, kind: 'rock' });
  }

  // Final grain pass for cohesion.
  for (let i = 0; i < 14000; i++) {
    const x = randRange(rng, 0, WORLD_W);
    const y = randRange(rng, 0, WORLD_H);
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255, 226, 180, 0.055)' : 'rgba(43, 25, 12, 0.055)';
    ctx.fillRect(x, y, randRange(rng, 1, 3), randRange(rng, 1, 3));
  }

  // Darkened world rim.
  const rim = 130;
  const top = ctx.createLinearGradient(0, 0, 0, rim);
  top.addColorStop(0, 'rgba(38, 22, 11, 0.5)');
  top.addColorStop(1, 'rgba(38, 22, 11, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, WORLD_W, rim);
  const bottom = ctx.createLinearGradient(0, WORLD_H, 0, WORLD_H - rim);
  bottom.addColorStop(0, 'rgba(38, 22, 11, 0.5)');
  bottom.addColorStop(1, 'rgba(38, 22, 11, 0)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, WORLD_H - rim, WORLD_W, rim);
  const left = ctx.createLinearGradient(0, 0, rim, 0);
  left.addColorStop(0, 'rgba(38, 22, 11, 0.5)');
  left.addColorStop(1, 'rgba(38, 22, 11, 0)');
  ctx.fillStyle = left;
  ctx.fillRect(0, 0, rim, WORLD_H);
  const right = ctx.createLinearGradient(WORLD_W, 0, WORLD_W - rim, 0);
  right.addColorStop(0, 'rgba(38, 22, 11, 0.5)');
  right.addColorStop(1, 'rgba(38, 22, 11, 0)');
  ctx.fillStyle = right;
  ctx.fillRect(WORLD_W - rim, 0, rim, WORLD_H);

  return {
    w: WORLD_W,
    h: WORLD_H,
    sites: SITES,
    obstacles,
    terrain,
    road: ROAD_POINTS,
  };
}

function nearestRoadPoint(x: number, y: number): { d: number } {
  let best = Infinity;
  for (let i = 0; i < ROAD_POINTS.length - 1; i++) {
    const a = ROAD_POINTS[i];
    const b = ROAD_POINTS[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / len2, 0, 1);
    best = Math.min(best, dist(x, y, a.x + dx * t, a.y + dy * t));
  }
  return { d: best };
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rng: () => number): void {
  const n = 9 + Math.floor(rng() * 4);
  const pts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + randRange(rng, -0.16, 0.16);
    const rad = r * randRange(rng, 0.82, 1.06);
    pts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
  }
  const trace = (ox: number, oy: number): void => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(x + ox + p.x, y + oy + p.y);
      else ctx.lineTo(x + ox + p.x, y + oy + p.y);
    });
    ctx.closePath();
  };
  // Long shadow.
  trace(r * 0.42 + 8, r * 0.55 + 10);
  ctx.fillStyle = 'rgba(24, 13, 6, 0.24)';
  ctx.fill();
  trace(r * 0.6 + 14, r * 0.78 + 15);
  ctx.fillStyle = 'rgba(24, 13, 6, 0.1)';
  ctx.fill();

  trace(0, 0);
  const g = ctx.createLinearGradient(x - r, y - r, x + r * 0.7, y + r * 0.8);
  const warm = rng() > 0.5;
  g.addColorStop(0, warm ? '#ab9278' : '#a29384');
  g.addColorStop(0.45, warm ? '#87705b' : '#7d7368');
  g.addColorStop(1, warm ? '#58463a' : '#514a43');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(38, 25, 16, 0.58)';
  ctx.lineWidth = Math.min(3, Math.max(1.6, r * 0.045));
  ctx.stroke();

  // Sunlit top-left facets.
  ctx.save();
  trace(0, 0);
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 226, 183, 0.15)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.3, y - r * 0.34, r * 0.55, r * 0.34, -0.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 30, 20, 0.28)';
  ctx.lineWidth = Math.max(1.2, r * 0.035);
  for (let i = 0; i < 3; i++) {
    const sx = x + randRange(rng, -r * 0.45, r * 0.4);
    const sy = y + randRange(rng, -r * 0.4, r * 0.4);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + randRange(rng, -r * 0.35, r * 0.35), sy + randRange(rng, 4, r * 0.4));
    ctx.lineTo(sx + randRange(rng, -r * 0.25, r * 0.25), sy + randRange(rng, r * 0.28, r * 0.55));
    ctx.stroke();
  }
  ctx.restore();
}
