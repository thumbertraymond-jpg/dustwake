import type { EnemyKind, EnemyState, LootKind, SiteDef } from './types';

export interface PlayerState {
  x: number;
  y: number;
  r: number;
  angle: number;
  health: number;
  hunger: number;
  water: number;
  ammo: number;
  items: { water: number; food: number; medkit: number };
  parts: number;
  crouching: boolean;
  sprinting: boolean;
  moving: boolean;
  speed: number;
  vx: number;
  vy: number;
  netted: number;
  hurtFlash: number;
  fireCooldown: number;
  meleeCooldown: number;
  swingAnim: number;
  fireAnim: number;
  gait: number;
  stepTimer: number;
  noiseTimer: number;
  warnedWater: boolean;
  warnedFood: boolean;
  warnedHealth: boolean;
  cause: string;
  emptyToastCooldown: number;
}

export interface EnemyCreature {
  id: number;
  type: EnemyKind;
  x: number;
  y: number;
  r: number;
  angle: number;
  homeX: number;
  homeY: number;
  homeR: number;
  state: EnemyState;
  awareness: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  deathTimer: number;
  wanderX: number;
  wanderY: number;
  wanderTimer: number;
  lastSeenX: number;
  lastSeenY: number;
  seeTimer: number;
  stateTimer: number;
  alertTimer: number;
  attackCooldown: number;
  windup: number;
  windupMax: number;
  windupType: 'melee' | 'throw' | null;
  attackAngle: number;
  hitFlash: number;
  gait: number;
  moving: boolean;
  avoidTimer: number;
  avoidSide: -1 | 0 | 1;
  stuckTimer: number;
  alertPulse: number;
  searchSeed: number;
}

export interface SiteState extends SiteDef {
  loot: LootKind[];
  depleted: boolean;
}

export type PickupKind = Exclude<LootKind, 'part'>;

export interface Pickup {
  x: number;
  y: number;
  kind: PickupKind;
  age: number;
  seed: number;
}

export interface NetProjectile {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  life: number;
  spin: number;
}

export type ParticleKind = 'dust' | 'spark' | 'blood' | 'smoke' | 'flash' | 'gold' | 'ember';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: ParticleKind;
  drag: number;
  grow: number;
}

export interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export type Effect =
  | {
      kind: 'tracer';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      life: number;
      maxLife: number;
      color: string;
    }
  | {
      kind: 'slash';
      x: number;
      y: number;
      angle: number;
      life: number;
      maxLife: number;
      color: string;
      range: number;
      arc: number;
    }
  | {
      kind: 'ring';
      x: number;
      y: number;
      life: number;
      maxLife: number;
      minR: number;
      maxR: number;
      color: string;
      lineWidth: number;
    };

export interface RunStats {
  time: number;
  scavenged: number;
  kills: number;
  shots: number;
  spotted: number;
}

export interface MapSiteView {
  x: number;
  y: number;
  kind: SiteDef['kind'];
  depleted: boolean;
  hasPart: boolean;
}

export interface MapEnemyView {
  x: number;
  y: number;
  type: EnemyKind;
  state: EnemyState;
  awareness: number;
}

export interface MapView {
  playerX: number;
  playerY: number;
  playerAngle: number;
  sites: MapSiteView[];
  enemies: MapEnemyView[];
  parts: number;
  hasParts: boolean;
}
