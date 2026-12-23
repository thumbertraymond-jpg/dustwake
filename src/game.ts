import { GameAudio } from './audio';
import { TAU, angleDelta, clamp, dist, lerp, lerpAngle } from './math';
import type {
  Effect,
  EnemyCreature,
  FloatText,
  MapView,
  NetProjectile,
  Particle,
  ParticleKind,
  Pickup,
  PickupKind,
  PlayerState,
  RunStats,
  SiteState,
} from './model';
import {
  drawEnemy,
  drawFloatText,
  drawNetProjectile,
  drawParticle,
  drawPickup,
  drawPlayer,
  drawReticle,
} from './render';
import type { EnemyKind, LootKind, Phase, PromptState, RunSummary, SpawnDef, ToastKind } from './types';
import type { GameUI } from './ui';
import {
  PLAYER_START,
  RESPAWN_POINTS,
  SITES,
  SITE_LABEL_OFFSET,
  WORLD_H,
  WORLD_W,
  buildWorld,
  generateLoot,
  getInitialSpawns,
  isSpawnClear,
  rayCircleDistance,
  raycastObstacles,
  raycastVision,
  segmentBlocked,
  type WorldData,
} from './world';

type ItemKind = 'water' | 'food' | 'medkit';
type AlertUiState = 'hidden' | 'wary' | 'spotted';

interface DustMote {
  x: number;
  y: number;
  speed: number;
  size: number;
  alpha: number;
  phase: number;
}

function freshPlayer(): PlayerState {
  return {
    x: PLAYER_START.x,
    y: PLAYER_START.y,
    r: 15,
    angle: -0.6,
    health: 100,
    hunger: 100,
    water: 100,
    ammo: 1,
    items: { water: 1, food: 1, medkit: 0 },
    parts: 0,
    crouching: false,
    sprinting: false,
    moving: false,
    speed: 0,
    vx: 0,
    vy: 0,
    netted: 0,
    hurtFlash: 0,
    fireCooldown: 0,
    meleeCooldown: 0,
    swingAnim: 0,
    fireAnim: 0,
    gait: 0,
    stepTimer: 0,
    noiseTimer: 0,
    warnedWater: false,
    warnedFood: false,
    warnedHealth: false,
    cause: '',
    emptyToastCooldown: 0,
  };
}

/** Shortest distance from a point to a line segment. Used for net collisions. */
function pointSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 0.0001) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

export class DustwakeGame {
  readonly world: WorldData;
  readonly audio = new GameAudio();
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ui: GameUI;

  phase: Phase = 'menu';
  player: PlayerState = freshPlayer();
  sites: SiteState[] = [];
  enemies: EnemyCreature[] = [];
  pickups: Pickup[] = [];
  nets: NetProjectile[] = [];
  particles: Particle[] = [];
  floats: FloatText[] = [];
  effects: Effect[] = [];
  stats: RunStats = { time: 0, scavenged: 0, kills: 0, shots: 0, spotted: 0 };

  runTime = 0;
  camera = { x: PLAYER_START.x, y: PLAYER_START.y + 160, shake: 0 };
  zoom = 1;

  private cssW = 0;
  private cssH = 0;
  private dpr = 1;
  private visualTime = 0;
  private showcaseTime = 0;

  private keys = new Set<string>();
  private mouse = { x: 0, y: 0, active: false };
  private fireQueued = false;
  private meleeQueued = false;

  private activeSite: SiteState | null = null;
  private scavengeProgress = 0;
  private signalProgress = 0;
  private workKind: 'scavenge' | 'signal' | null = null;
  private scavNoiseTimer = 0;
  private signalNoiseTimer = 0;
  private prompt: PromptState | null = null;

  private alertUi: AlertUiState = 'hidden';
  private alertValue = 0;
  private nextEnemyId = 1;
  private respawnTimer = 28;
  private packCount = 0;
  private lastSpotToast = -99;
  private lastSpottedCount = -99;
  private lastAlertSound = -99;
  private lastNetToast = -99;

  private dustMotes: DustMote[] = [];
  private endTimer: number | null = null;
  private raf = 0;
  private lastTime = 0;
  private started = false;

  constructor(canvas: HTMLCanvasElement, ui: GameUI) {
    this.canvas = canvas;
    this.ui = ui;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not supported in this browser.');
    this.ctx = ctx;

    this.world = buildWorld();
    this.ui.bind(this);
    this.ui.setMuted(this.audio.muted);

    this.resetRunState();
    this.phase = 'menu';
    this.camera.x = 1600;
    this.camera.y = 1250;

    this.bindEvents();
    this.resize();
    this.applyPhase();
    this.ui.hideHud();
    this.ui.showMenu();
    this.ui.updatePrompt(null);
  }

  /* ------------------------------------------------------------------ */
  /*  Setup, input and run flow                                          */
  /* ------------------------------------------------------------------ */

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.fireQueued = false;
      this.meleeQueued = false;
    });
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.phase === 'playing') this.pause();
    });

    this.canvas.addEventListener('mousemove', (e) => this.onMouseMove(e));
    this.canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onMouseMove(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.x = e.clientX - rect.left;
    this.mouse.y = e.clientY - rect.top;
    this.mouse.active = true;
  }

  private onMouseDown(e: MouseEvent): void {
    if (this.phase !== 'playing') return;
    this.onMouseMove(e);
    this.audio.unlock();
    if (e.button === 0) this.fireQueued = true;
    if (e.button === 2) this.meleeQueued = true;
    e.preventDefault();
  }

  private onKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const onButton = target?.tagName === 'BUTTON' || document.activeElement?.tagName === 'BUTTON';

    if (code === 'KeyM' && !e.repeat) {
      this.toggleMute();
      return;
    }

    if (this.phase === 'menu') {
      if ((code === 'Enter' || code === 'NumpadEnter') && !e.repeat && !onButton) {
        e.preventDefault();
        this.startRun();
      }
      return;
    }

    if (this.phase === 'paused') {
      if (code === 'Escape' || code === 'KeyP') {
        e.preventDefault();
        this.resume();
      } else if (code === 'Enter' && !e.repeat && !onButton) {
        e.preventDefault();
        this.resume();
      }
      return;
    }

    if (this.phase === 'dead' || this.phase === 'won') {
      if (code === 'Enter' && !e.repeat && !onButton) {
        e.preventDefault();
        this.startRun();
      }
      return;
    }

    // Playing.
    if (code === 'Escape' || code === 'KeyP') {
      if (!e.repeat) {
        e.preventDefault();
        this.pause();
      }
      return;
    }
    if (code === 'Digit1' || code === 'Numpad1') {
      if (!e.repeat) this.useItem('water');
      return;
    }
    if (code === 'Digit2' || code === 'Numpad2') {
      if (!e.repeat) this.useItem('food');
      return;
    }
    if (code === 'Digit3' || code === 'Numpad3') {
      if (!e.repeat) this.useItem('medkit');
      return;
    }
    if (code === 'KeyC') {
      if (!e.repeat) this.toggleCrouch();
      return;
    }
    this.keys.add(code);
    if (!e.repeat) this.audio.unlock();
  }

  private applyPhase(): void {
    document.body.dataset.phase = this.phase;
  }

  private resize(): void {
    this.cssW = window.innerWidth;
    this.cssH = window.innerHeight;
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.zoom = clamp(Math.min(this.cssW / 1220, this.cssH / 740), 0.82, 1.28);
    if (!this.mouse.active) {
      this.mouse.x = this.cssW / 2;
      this.mouse.y = this.cssH / 2;
    }
    this.resetDustMotes();
    if (this.phase === 'playing') {
      this.clampCamera();
    }
  }

  private resetRunState(): void {
    this.player = freshPlayer();
    this.sites = SITES.map((site) => ({
      ...site,
      loot: generateLoot(site.id),
      depleted: site.kind === 'beacon',
    }));
    this.nextEnemyId = 1;
    this.enemies = getInitialSpawns().map((spawn) => this.createEnemy(spawn));
    this.pickups = [];
    this.nets = [];
    this.particles = [];
    this.floats = [];
    this.effects = [];
    this.runTime = 0;
    this.stats = { time: 0, scavenged: 0, kills: 0, shots: 0, spotted: 0 };
    this.activeSite = null;
    this.scavengeProgress = 0;
    this.signalProgress = 0;
    this.workKind = null;
    this.scavNoiseTimer = 0;
    this.signalNoiseTimer = 0;
    this.prompt = null;
    this.alertUi = 'hidden';
    this.alertValue = 0;
    this.respawnTimer = 28;
    this.packCount = 0;
    this.lastSpotToast = -99;
    this.lastSpottedCount = -99;
    this.lastAlertSound = -99;
    this.lastNetToast = -99;
    this.camera.x = this.player.x;
    this.camera.y = this.player.y;
    this.camera.shake = 0;
    this.keys.clear();
    this.fireQueued = false;
    this.meleeQueued = false;
  }

  startLoop(): void {
    if (this.started) return;
    this.started = true;
    this.lastTime = performance.now();
    const frame = (now: number): void => {
      const dt = clamp((now - this.lastTime) / 1000, 0, 0.05);
      this.lastTime = now;
      this.tick(dt);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private tick(dt: number): void {
    this.visualTime += dt;
    if (this.phase === 'playing') {
      this.updatePlaying(dt);
    } else if (this.phase === 'menu') {
      this.showcaseTime += dt;
      this.updateShowcase();
    } else if (this.phase === 'dead' || this.phase === 'won') {
      this.updateParticles(dt * 0.65);
      this.camera.shake *= Math.exp(-6 * dt);
    }
    if (this.phase !== 'paused') this.updateDustMotes(dt);
    this.render();
  }

  private clearEndTimer(): void {
    if (this.endTimer !== null) {
      window.clearTimeout(this.endTimer);
      this.endTimer = null;
    }
  }

  private blurActive(): void {
    const el = document.activeElement;
    if (el instanceof HTMLElement) el.blur();
  }

  startRun(): void {
    this.audio.unlock();
    this.clearEndTimer();
    this.resetRunState();
    this.phase = 'playing';
    this.blurActive();
    this.applyPhase();
    this.ui.clearToasts();
    this.ui.hideOverlay();
    this.ui.showHud();
    this.ui.updatePrompt(null);
    this.ui.setMuted(this.audio.muted);
    this.clampCamera();
    this.syncHud();
    this.ui.toast('The wastes are quiet. For now.', 'info', 3000);
  }

  toMenu(): void {
    this.clearEndTimer();
    this.resetRunState();
    this.phase = 'menu';
    this.camera.x = 1600;
    this.camera.y = 1250;
    this.blurActive();
    this.applyPhase();
    this.ui.hideHud();
    this.ui.updatePrompt(null);
    this.ui.showMenu();
  }

  pause(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.keys.clear();
    this.fireQueued = false;
    this.meleeQueued = false;
    this.prompt = null;
    this.ui.updatePrompt(null);
    this.applyPhase();
    this.ui.showPause();
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.keys.clear();
    this.blurActive();
    this.applyPhase();
    this.ui.hideOverlay();
  }

  toggleMute(): void {
    this.audio.unlock();
    const muted = this.audio.toggleMuted();
    this.ui.setMuted(muted);
  }

  toggleCrouch(): void {
    if (this.phase !== 'playing') return;
    this.player.crouching = !this.player.crouching;
  }

  /* ------------------------------------------------------------------ */
  /*  Per-frame updates                                                  */
  /* ------------------------------------------------------------------ */

  private updatePlaying(dt: number): void {
    this.runTime += dt;
    this.stats.time = this.runTime;
    this.updatePlayer(dt);
    if (this.phase !== 'playing') {
      this.syncHud();
      return;
    }
    this.updateInteraction(dt);
    if (this.phase !== 'playing') {
      this.syncHud();
      return;
    }
    this.updateEnemies(dt);
    this.updateNets(dt);
    this.updatePickups(dt);
    this.updateParticles(dt);
    this.updateRespawns(dt);
    this.updateCamera(dt);
    this.computeAlert();
    this.syncHud();
  }

  private updateShowcase(): void {
    const t = this.showcaseTime;
    this.camera.shake = 0;
    this.camera.x = 1600 + Math.sin(t * 0.05) * 560 + Math.sin(t * 0.019 + 1.3) * 110;
    this.camera.y = 1280 + Math.cos(t * 0.041) * 330;
    this.clampCamera();
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.meleeCooldown = Math.max(0, p.meleeCooldown - dt);
    p.fireAnim = Math.max(0, p.fireAnim - dt);
    p.swingAnim = Math.max(0, p.swingAnim - dt);
    p.hurtFlash = Math.max(0, p.hurtFlash - dt * 1.8);
    p.emptyToastCooldown = Math.max(0, p.emptyToastCooldown - dt);
    p.noiseTimer = Math.max(0, p.noiseTimer - dt);

    const wasNetted = p.netted > 0;
    if (wasNetted) {
      p.netted = Math.max(0, p.netted - dt);
      if (p.netted <= 0) {
        this.audio.pickup();
        this.ui.toast('The net loosens. Move.', 'info', 1500);
      }
    }

    let mx = 0;
    let my = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    const wantsMove = mx !== 0 || my !== 0;
    if (wantsMove) {
      const len = Math.hypot(mx, my);
      mx /= len;
      my /= len;
    }

    const wantsSprint =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && !p.crouching && p.netted <= 0;
    p.sprinting = wantsMove && wantsSprint;
    p.moving = wantsMove;
    let speed = p.crouching ? 116 : p.sprinting ? 320 : 208;
    if (p.netted > 0) speed *= 0.33;
    p.speed = speed;
    p.vx = mx * speed;
    p.vy = my * speed;

    if (wantsMove) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this.resolveCircle(p, p.r);
      p.gait += dt * (p.sprinting ? 13.5 : p.crouching ? 6.4 : 9.4);
      p.stepTimer -= dt;
      if (p.stepTimer <= 0) {
        p.stepTimer = p.sprinting ? 0.065 : p.crouching ? 0.19 : 0.11;
        this.spawnDust(
          p.x - mx * 10 + (Math.random() - 0.5) * 8,
          p.y - my * 10 + (Math.random() - 0.5) * 8,
          p.sprinting ? 1.35 : 0.8,
        );
      }
      if (p.sprinting && p.noiseTimer <= 0) {
        p.noiseTimer = 0.34;
        this.hearNoise(p.x, p.y, 175, 'footstep');
      }
    } else {
      p.stepTimer = Math.min(p.stepTimer, 0.04);
    }

    // Aim at the mouse in world space.
    const mw = this.screenToWorld(this.mouse.x, this.mouse.y);
    const adx = mw.x - p.x;
    const ady = mw.y - p.y;
    if (Math.abs(adx) + Math.abs(ady) > 2) p.angle = Math.atan2(ady, adx);

    // Hunger and thirst drain faster on the move, and faster still when sprinting.
    const waterRate = (p.moving ? 0.235 : 0.155) + (p.sprinting ? 0.21 : 0);
    const foodRate = (p.moving ? 0.155 : 0.105) + (p.sprinting ? 0.135 : 0);
    p.water = Math.max(0, p.water - waterRate * dt);
    p.hunger = Math.max(0, p.hunger - foodRate * dt);

    let vitalsDamage = 0;
    let cause = '';
    if (p.water <= 0) {
      vitalsDamage += 0.85 * dt;
      cause = 'Dehydration';
    }
    if (p.hunger <= 0) {
      vitalsDamage += 0.42 * dt;
      if (!cause) cause = 'Starvation';
    }
    if (vitalsDamage > 0) {
      p.health = Math.max(0, p.health - vitalsDamage);
      p.hurtFlash = Math.max(p.hurtFlash, 0.18 + 0.07 * Math.sin(this.visualTime * 5));
      if (p.health <= 0) {
        this.die(cause || 'Dehydration');
        return;
      }
    }

    if (p.water < 25 && !p.warnedWater) {
      p.warnedWater = true;
      this.ui.toast('Your throat is dry. Drink water [1].', 'danger', 3200);
    }
    if (p.water > 40) p.warnedWater = false;
    if (p.hunger < 22 && !p.warnedFood) {
      p.warnedFood = true;
      this.ui.toast('Your stomach aches. Eat rations [2].', 'danger', 3200);
    }
    if (p.hunger > 38) p.warnedFood = false;
    if (p.health < 32 && !p.warnedHealth) {
      p.warnedHealth = true;
      this.ui.toast('You are badly hurt. Use a medkit [3].', 'danger', 3400);
    }
    if (p.health > 55) p.warnedHealth = false;

    // Consume queued clicks only after the aim has been refreshed.
    if (this.fireQueued) {
      this.fireQueued = false;
      this.tryFire();
    }
    if (this.phase === 'playing' && this.meleeQueued) {
      this.meleeQueued = false;
      this.tryMelee();
    }
  }

  private updateCamera(dt: number): void {
    const p = this.player;
    const mw = this.screenToWorld(this.mouse.x, this.mouse.y);
    const adx = mw.x - p.x;
    const ady = mw.y - p.y;
    const ad = Math.hypot(adx, ady) || 1;
    const look = Math.min(46, ad) * 0.34;
    const tx = p.x + (adx / ad) * look;
    const ty = p.y + (ady / ad) * look;
    const k = 1 - Math.exp(-8 * dt);
    this.camera.x = lerp(this.camera.x, tx, k);
    this.camera.y = lerp(this.camera.y, ty, k);
    this.camera.shake *= Math.exp(-7 * dt);
    if (this.camera.shake < 0.05) this.camera.shake = 0;
    this.clampCamera();
  }

  private clampCamera(): void {
    const halfW = this.cssW / (2 * this.zoom);
    const halfH = this.cssH / (2 * this.zoom);
    this.camera.x = halfW * 2 >= WORLD_W ? WORLD_W / 2 : clamp(this.camera.x, halfW, WORLD_W - halfW);
    this.camera.y = halfH * 2 >= WORLD_H ? WORLD_H / 2 : clamp(this.camera.y, halfH, WORLD_H - halfH);
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: this.camera.x + (sx - this.cssW / 2) / this.zoom,
      y: this.camera.y + (sy - this.cssH / 2) / this.zoom,
    };
  }

  private worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.camera.x) * this.zoom + this.cssW / 2,
      y: (wy - this.camera.y) * this.zoom + this.cssH / 2,
    };
  }

  /** Push a circular entity out of obstacles and keep it inside the world. */
  private resolveCircle(ent: { x: number; y: number }, radius: number): { hit: boolean; nx: number; ny: number } {
    let hit = false;
    let nx = 0;
    let ny = 0;
    const obstacles = this.world.obstacles;
    for (let iter = 0; iter < 2; iter++) {
      for (const o of obstacles) {
        const dx = ent.x - o.x;
        const dy = ent.y - o.y;
        const rr = o.r + radius;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 0.0001;
          const ux = dx / d;
          const uy = dy / d;
          const pen = rr - d;
          ent.x += ux * pen;
          ent.y += uy * pen;
          hit = true;
          nx += ux;
          ny += uy;
        }
      }
    }
    const margin = radius + 30;
    ent.x = clamp(ent.x, margin, WORLD_W - margin);
    ent.y = clamp(ent.y, margin, WORLD_H - margin);
    const nl = Math.hypot(nx, ny) || 1;
    return { hit, nx: nx / nl, ny: ny / nl };
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy *= drag;
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt;
      f.y -= 30 * dt;
      if (f.life <= 0) this.floats.splice(i, 1);
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      if (fx.life <= 0) this.effects.splice(i, 1);
    }
  }

  private addShake(amount: number): void {
    this.camera.shake = Math.max(this.camera.shake, amount);
  }

  private addParticle(
    kind: ParticleKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    size: number,
    color: string,
    drag = 0,
    grow = 0,
  ): void {
    if (this.particles.length > 650) return;
    this.particles.push({ x, y, vx, vy, life, maxLife: life, size, color, kind, drag, grow });
  }

  private spawnDust(x: number, y: number, strength = 1): void {
    this.addParticle(
      'dust',
      x + (Math.random() - 0.5) * 8,
      y + (Math.random() - 0.5) * 6,
      (Math.random() - 0.5) * 24,
      (Math.random() - 0.5) * 18 - 4,
      0.45 + Math.random() * 0.3,
      (3.5 + Math.random() * 3.5) * strength,
      'rgba(205, 160, 104, 0.7)',
      1.8,
      1.4,
    );
  }

  private addFloat(x: number, y: number, text: string, color: string, size = 16, life = 0.9): void {
    if (this.floats.length > 24) this.floats.shift();
    this.floats.push({ x, y, text, color, life, maxLife: life, size });
  }

  private addRing(
    x: number,
    y: number,
    minR: number,
    maxR: number,
    rgb: string,
    lineWidth = 2,
    life = 0.55,
  ): void {
    this.effects.push({ kind: 'ring', x, y, minR, maxR, color: rgb, lineWidth, life, maxLife: life });
  }

  private addSlash(
    x: number,
    y: number,
    angle: number,
    rgb: string,
    range: number,
    arc: number,
    life = 0.24,
  ): void {
    this.effects.push({ kind: 'slash', x, y, angle, color: rgb, range, arc, life, maxLife: life });
  }

  private addTracer(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color = 'rgba(255, 226, 166, 0.95)',
  ): void {
    this.effects.push({ kind: 'tracer', x1, y1, x2, y2, color, life: 0.13, maxLife: 0.13 });
  }

  private resetDustMotes(): void {
    this.dustMotes = [];
    const count = Math.round(clamp((this.cssW * this.cssH) / 30000, 22, 54));
    for (let i = 0; i < count; i++) {
      this.dustMotes.push({
        x: Math.random() * this.cssW,
        y: Math.random() * this.cssH,
        speed: 16 + Math.random() * 44,
        size: 0.8 + Math.random() * 1.9,
        alpha: 0.07 + Math.random() * 0.16,
        phase: Math.random() * TAU,
      });
    }
  }

  private updateDustMotes(dt: number): void {
    for (const m of this.dustMotes) {
      m.x += m.speed * dt;
      m.y += Math.sin(this.visualTime * 0.7 + m.phase) * 7 * dt + m.speed * 0.045 * dt;
      if (m.x > this.cssW + 26) {
        m.x = -24 - Math.random() * 90;
        m.y = Math.random() * this.cssH;
      }
      if (m.y > this.cssH + 20) m.y = -10;
      if (m.y < -20) m.y = this.cssH + 10;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Supplies, weapons and damage                                       */
  /* ------------------------------------------------------------------ */

  useItem(kind: ItemKind): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    const p = this.player;
    this.ui.pulseSlot(kind);

    if (kind === 'water') {
      if (p.items.water <= 0) {
        this.audio.deny();
        this.ui.toast('No canteens left. Search a water cache.', 'info', 1900);
        return;
      }
      if (p.water >= 97) {
        this.audio.deny();
        this.ui.toast('Not thirsty right now.', 'info', 1500);
        return;
      }
      p.items.water--;
      p.water = Math.min(100, p.water + 40);
      p.warnedWater = false;
      this.audio.drink();
      this.addFloat(p.x, p.y - 36, '+40 WATER', '#8fe6da', 18, 1.05);
      this.addRing(p.x, p.y, 12, 40, '111, 219, 204', 2, 0.4);
      return;
    }

    if (kind === 'food') {
      if (p.items.food <= 0) {
        this.audio.deny();
        this.ui.toast('No rations left. Search a food cache.', 'info', 1900);
        return;
      }
      if (p.hunger >= 97) {
        this.audio.deny();
        this.ui.toast('Not hungry right now.', 'info', 1500);
        return;
      }
      p.items.food--;
      p.hunger = Math.min(100, p.hunger + 38);
      p.warnedFood = false;
      this.audio.eat();
      this.addFloat(p.x, p.y - 36, '+38 FOOD', '#ffc76e', 18, 1.05);
      this.addRing(p.x, p.y, 12, 40, '242, 190, 92', 2, 0.4);
      return;
    }

    if (p.items.medkit <= 0) {
      this.audio.deny();
      this.ui.toast('No medkits left.', 'info', 1500);
      return;
    }
    if (p.health >= 98) {
      this.audio.deny();
      this.ui.toast('Health is full.', 'info', 1500);
      return;
    }
    p.items.medkit--;
    p.health = Math.min(100, p.health + 48);
    p.warnedHealth = false;
    this.audio.heal();
    this.addFloat(p.x, p.y - 36, '+48 HEALTH', '#ffe2bd', 18, 1.05);
    this.addRing(p.x, p.y, 12, 48, '255, 226, 189', 2.2, 0.5);
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU;
      this.addParticle('gold', p.x, p.y, Math.cos(a) * 36, Math.sin(a) * 36, 0.5, 2.2, '#ffe2bd', 2.2, 0.5);
    }
  }

  private tryFire(): void {
    const p = this.player;
    if (p.fireCooldown > 0) return;
    if (p.ammo <= 0) {
      this.audio.empty();
      if (p.emptyToastCooldown <= 0) {
        p.emptyToastCooldown = 1.4;
        this.ui.toast('Empty chamber. Use your machete [RMB].', 'info', 2100);
      }
      return;
    }

    p.ammo--;
    this.stats.shots++;
    p.fireCooldown = 0.46;
    p.fireAnim = 0.18;

    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    const ox = p.x + dx * 24;
    const oy = p.y + dy * 24;
    const muzzleX = ox + dx * 12;
    const muzzleY = oy + dy * 12;
    const maxRange = 920;
    const obstacleDist = raycastObstacles(ox, oy, dx, dy, maxRange, this.world.obstacles, 0);

    let hitEnemy: EnemyCreature | null = null;
    let hitDist = obstacleDist;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const t = rayCircleDistance(ox, oy, dx, dy, e.x, e.y, 18);
      if (t > 6 && t < hitDist) {
        hitDist = t;
        hitEnemy = e;
      }
    }

    const endX = ox + dx * hitDist;
    const endY = oy + dy * hitDist;
    this.addTracer(ox, oy, endX, endY);
    this.addParticle('flash', muzzleX, muzzleY, 0, 0, 0.08, 13, '#ffd889');
    this.addParticle('flash', muzzleX, muzzleY, dx * 60, dy * 60, 0.1, 7, '#ffb04a');
    this.addParticle('smoke', muzzleX, muzzleY, dx * 46 + (Math.random() - 0.5) * 24, dy * 46 + (Math.random() - 0.5) * 24, 0.55, 4, 'rgb(216, 195, 162)', 2.4, 3.4);
    for (let i = 0; i < 4; i++) {
      this.addParticle('spark', muzzleX, muzzleY, dx * (170 + Math.random() * 120) + (Math.random() - 0.5) * 110, dy * (170 + Math.random() * 120) + (Math.random() - 0.5) * 110, 0.16, 2, '#ffd889', 2.2, 0);
    }
    this.addParticle('spark', p.x - dx * 4, p.y - dy * 4, -dx * 40 + (Math.random() - 0.5) * 30, -dy * 40 + (Math.random() - 0.5) * 30, 1.3, 2.4, '#d8b05e', 2.5, 0);

    this.addShake(7.5);
    this.audio.shoot();
    this.hearNoise(p.x, p.y, 1050, 'gunshot');

    if (hitEnemy) {
      this.spawnHitSparks(endX, endY, p.angle, true);
      this.killEnemy(hitEnemy, 'shot');
    } else if (obstacleDist < maxRange) {
      this.addParticle('dust', endX, endY, -dx * 20 + (Math.random() - 0.5) * 40, -dy * 20 + (Math.random() - 0.5) * 40, 0.55, 5, 'rgba(201, 158, 102, 0.85)', 2, 2.3);
      for (let i = 0; i < 4; i++) {
        this.addParticle('spark', endX, endY, -dx * (60 + Math.random() * 100) + (Math.random() - 0.5) * 120, -dy * (60 + Math.random() * 100) + (Math.random() - 0.5) * 120, 0.18, 1.8, '#ffe2a6', 2.2, 0);
      }
    }
  }

  private spawnHitSparks(x: number, y: number, angle: number, includeGold: boolean): void {
    for (let i = 0; i < 7; i++) {
      const a = angle + Math.PI + (Math.random() - 0.5) * 2.2;
      const sp = 50 + Math.random() * 130;
      this.addParticle(
        i % 2 === 0 ? 'blood' : 'dust',
        x,
        y,
        Math.cos(a) * sp,
        Math.sin(a) * sp,
        0.3 + Math.random() * 0.3,
        2 + Math.random() * 2.6,
        i % 2 === 0 ? 'rgba(122, 43, 28, 0.9)' : 'rgba(159, 112, 68, 0.84)',
        2,
        0.8,
      );
    }
    if (includeGold) {
      for (let i = 0; i < 4; i++) {
        this.addParticle('spark', x, y, Math.cos(angle) * (90 + Math.random() * 140) + (Math.random() - 0.5) * 150, Math.sin(angle) * (90 + Math.random() * 140) + (Math.random() - 0.5) * 150, 0.22, 2.2, '#ffe0a0', 2.2, 0);
      }
    }
  }

  private tryMelee(): void {
    const p = this.player;
    if (p.meleeCooldown > 0) return;
    p.meleeCooldown = 0.56;
    p.swingAnim = 0.26;
    this.audio.swing();
    this.addSlash(p.x, p.y, p.angle, '247, 232, 199', 82, 1.08, 0.26);
    this.hearNoise(p.x, p.y, p.crouching ? 130 : 235, 'scuffle');

    let hitAny = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 78 + e.r) continue;
      const angleTo = Math.atan2(dy, dx);
      if (Math.abs(angleDelta(p.angle, angleTo)) > 1.08) continue;
      hitAny = true;
      this.damageEnemy(e, 58, p.angle);
    }
    if (hitAny) this.addShake(3.2);
  }

  private damageEnemy(e: EnemyCreature, amount: number, angle: number): void {
    if (!e.alive) return;
    e.hp -= amount;
    e.hitFlash = 0.18;
    e.x += Math.cos(angle) * 16;
    e.y += Math.sin(angle) * 16;
    e.windup = Math.min(e.windup, 0.12);
    this.resolveCircle(e, e.r);
    const hx = e.x - Math.cos(angle) * 10;
    const hy = e.y - Math.sin(angle) * 10;
    for (let i = 0; i < 6; i++) {
      const a = angle + (Math.random() - 0.5) * 2.4;
      const sp = 40 + Math.random() * 90;
      this.addParticle('blood', hx, hy, Math.cos(a) * sp, Math.sin(a) * sp, 0.35 + Math.random() * 0.25, 2 + Math.random() * 2, 'rgba(122, 43, 28, 0.9)', 2, 0.8);
    }
    this.audio.hit();
    if (e.hp <= 0) {
      this.killEnemy(e, 'machete');
      return;
    }
    if (e.state !== 'alert') {
      this.triggerAlert(e, true);
    } else {
      e.lastSeenX = this.player.x;
      e.lastSeenY = this.player.y;
      e.alertTimer = 5.5;
    }
    this.hearNoise(e.x, e.y, 260, 'scuffle');
  }

  private killEnemy(e: EnemyCreature, method: 'shot' | 'machete'): void {
    if (!e.alive) return;
    e.alive = false;
    e.deathTimer = 0.9;
    e.windup = 0;
    e.windupType = null;
    e.alertPulse = 0;
    e.moving = false;
    this.stats.kills++;
    this.addShake(method === 'shot' ? 8.5 : 4.2);
    this.audio.kill();
    this.addFloat(
      e.x,
      e.y - 30,
      method === 'shot' ? 'DROPPED' : 'DOWN',
      method === 'shot' ? '#ffd17d' : '#f3e4cb',
      method === 'shot' ? 18 : 15,
      0.9,
    );
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * TAU;
      const sp = 25 + Math.random() * 95;
      this.addParticle(
        i % 3 === 0 ? 'blood' : 'dust',
        e.x,
        e.y,
        Math.cos(a) * sp,
        Math.sin(a) * sp,
        0.4 + Math.random() * 0.35,
        2.2 + Math.random() * 3.2,
        i % 3 === 0 ? 'rgba(122, 43, 28, 0.9)' : 'rgba(170, 122, 77, 0.75)',
        1.9,
        1.6,
      );
    }
    this.rollDrop(e);
    if (method === 'machete') this.hearNoise(e.x, e.y, 290, 'scuffle');
  }

  private rollDrop(e: EnemyCreature): void {
    const table: [PickupKind, number][] =
      e.type === 'raider'
        ? [['ammo', 0.07], ['food', 0.38], ['water', 0.32], ['medkit', 0.12]]
        : [['ammo', 0.05], ['water', 0.36], ['food', 0.24], ['medkit', 0.15]];
    let r = Math.random();
    let kind: PickupKind | null = null;
    for (const [k, chance] of table) {
      if (r < chance) {
        kind = k;
        break;
      }
      r -= chance;
    }
    if (!kind) return;
    this.pickups.push({
      x: clamp(e.x + (Math.random() - 0.5) * 30, 46, WORLD_W - 46),
      y: clamp(e.y + (Math.random() - 0.5) * 30, 46, WORLD_H - 46),
      kind,
      age: 0,
      seed: Math.random() * TAU,
    });
  }

  private grantItem(kind: LootKind): void {
    const p = this.player;
    if (kind === 'part') {
      p.parts = Math.min(3, p.parts + 1);
      this.audio.part();
      this.ui.toast(`SIGNAL PART ${p.parts}/3 RECOVERED`, 'part', 4300);
      this.addRing(p.x, p.y, 16, 96, '255, 207, 118', 3, 0.8);
      this.addFloat(p.x, p.y - 38, 'SIGNAL PART', '#ffd17d', 21, 1.4);
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * TAU;
        const sp = 40 + Math.random() * 90;
        this.addParticle('gold', p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.6 + Math.random() * 0.3, 2 + Math.random() * 2.4, '#ffd17d', 2, 0.6);
      }
      if (p.parts === 3) {
        this.ui.toast('All three parts recovered. Reach The Spire.', 'good', 5600);
        const spire = this.sites.find((s) => s.kind === 'beacon');
        if (spire) this.addRing(spire.x, spire.y, 34, 160, '143, 224, 162', 3, 0.95);
      }
      return;
    }
    if (kind === 'ammo') {
      const wasFull = p.ammo >= 6;
      p.ammo = Math.min(6, p.ammo + 1);
      this.audio.pickup();
      this.ui.toast(wasFull ? 'Bandolier full · six rounds carried' : 'Revolver round +1 · one shot, one kill', 'loot', 2400);
      return;
    }
    if (kind === 'water') {
      const full = p.items.water >= 9;
      p.items.water = Math.min(9, p.items.water + 1);
      this.audio.pickup();
      this.ui.toast(full ? 'Canteens full · nine carried' : 'Water canteen +1', 'loot', 2100);
    } else if (kind === 'food') {
      const full = p.items.food >= 9;
      p.items.food = Math.min(9, p.items.food + 1);
      this.audio.pickup();
      this.ui.toast(full ? 'Ration tins full · nine carried' : 'Ration tin +1', 'loot', 2100);
    } else {
      const full = p.items.medkit >= 9;
      p.items.medkit = Math.min(9, p.items.medkit + 1);
      this.audio.pickup();
      this.ui.toast(full ? 'Medkits full · nine carried' : 'Medkit +1', 'loot', 2100);
    }
  }

  private popLoot(site: SiteState): void {
    const item = site.loot.pop();
    if (!item) return;
    if (site.loot.length === 0) site.depleted = true;
    this.stats.scavenged++;
    const p = this.player;
    this.addRing(p.x, p.y, 18, 58, '242, 190, 92', 2, 0.5);
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * TAU;
      const sp = 30 + Math.random() * 60;
      const gold = i % 3 === 0;
      this.addParticle(
        gold ? 'gold' : 'dust',
        site.x + (Math.random() - 0.5) * 34,
        site.y + (Math.random() - 0.5) * 30,
        Math.cos(a) * sp,
        Math.sin(a) * sp,
        0.5 + Math.random() * 0.35,
        2 + Math.random() * 2.4,
        gold ? '#f4c56a' : 'rgba(201, 158, 102, 0.8)',
        1.8,
        1,
      );
    }
    this.grantItem(item);
  }

  private damagePlayer(amount: number, source: string, kx = 0, ky = 0): void {
    if (this.phase !== 'playing') return;
    const p = this.player;
    p.health = Math.max(0, p.health - amount);
    p.hurtFlash = 1;
    p.cause = source;
    this.addShake(6.5);
    this.audio.hurt();
    this.addFloat(p.x + (Math.random() - 0.5) * 12, p.y - 33, `-${Math.round(amount)}`, '#ff8064', 19, 0.8);
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU;
      const sp = 30 + Math.random() * 80;
      this.addParticle('blood', p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.35 + Math.random() * 0.25, 2 + Math.random() * 2, 'rgba(128, 46, 30, 0.9)', 2, 0.8);
    }
    if (kx !== 0 || ky !== 0) {
      p.x += kx * 0.06;
      p.y += ky * 0.06;
      this.resolveCircle(p, p.r);
    }
    if (this.workKind === 'scavenge') {
      this.scavengeProgress = 0;
      this.workKind = null;
    }
    if (p.health <= 0) this.die(source);
  }

  private die(cause: string): void {
    if (this.phase !== 'playing') return;
    this.phase = 'dead';
    this.player.health = 0;
    this.player.cause = cause;
    this.keys.clear();
    this.fireQueued = false;
    this.meleeQueued = false;
    this.activeSite = null;
    this.workKind = null;
    this.scavengeProgress = 0;
    this.prompt = null;
    this.ui.updatePrompt(null);
    this.applyPhase();
    this.addShake(13);
    this.audio.death();
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU;
      const sp = 25 + Math.random() * 100;
      this.addParticle('dust', this.player.x, this.player.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.7 + Math.random() * 0.5, 4 + Math.random() * 4, 'rgba(186, 137, 88, 0.8)', 1.7, 2.2);
    }
    this.clearEndTimer();
    this.endTimer = window.setTimeout(() => {
      this.endTimer = null;
      if (this.phase === 'dead') this.ui.showEnd(this.makeSummary(false));
    }, 650);
  }

  private win(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'won';
    this.player.cause = 'Extraction';
    this.keys.clear();
    this.fireQueued = false;
    this.meleeQueued = false;
    this.activeSite = null;
    this.workKind = null;
    this.signalProgress = 1;
    this.prompt = null;
    this.ui.updatePrompt(null);
    this.applyPhase();
    this.audio.win();
    this.addShake(3);
    const p = this.player;
    this.addRing(p.x, p.y, 20, 220, '143, 224, 162', 4, 1.2);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU;
      const sp = 40 + Math.random() * 135;
      this.addParticle(i % 2 === 0 ? 'gold' : 'ember', p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.9 + Math.random() * 0.9, 2 + Math.random() * 3, i % 2 === 0 ? '#ffd17d' : '#9fe3a8', 1.4, 1.2);
    }
    this.clearEndTimer();
    this.endTimer = window.setTimeout(() => {
      this.endTimer = null;
      if (this.phase === 'won') this.ui.showEnd(this.makeSummary(true));
    }, 650);
  }

  private makeSummary(won: boolean): RunSummary {
    return {
      won,
      time: this.runTime,
      cause: won ? 'Extraction' : this.player.cause || 'The wastes',
      scavenged: this.stats.scavenged,
      kills: this.stats.kills,
      shots: this.stats.shots,
      parts: this.player.parts,
      spotted: this.stats.spotted,
    };
  }

  private createEnemy(def: SpawnDef): EnemyCreature {
    return {
      id: this.nextEnemyId++,
      type: def.type,
      x: def.x,
      y: def.y,
      r: def.type === 'raider' ? 15 : 14,
      angle: def.angle,
      homeX: def.homeX,
      homeY: def.homeY,
      homeR: def.homeR,
      state: 'calm',
      awareness: 0,
      hp: def.type === 'raider' ? 100 : 55,
      maxHp: def.type === 'raider' ? 100 : 55,
      alive: true,
      deathTimer: 0,
      wanderX: def.x,
      wanderY: def.y,
      wanderTimer: 0.4 + Math.random() * 2.2,
      lastSeenX: def.x,
      lastSeenY: def.y,
      seeTimer: 0,
      stateTimer: 0,
      alertTimer: 0,
      attackCooldown: Math.random() * 0.8,
      windup: 0,
      windupMax: 0,
      windupType: null,
      attackAngle: def.angle,
      hitFlash: 0,
      gait: Math.random() * 6,
      moving: false,
      avoidTimer: 0,
      avoidSide: 0,
      stuckTimer: 0,
      alertPulse: 0,
      searchSeed: def.x * 0.011 + def.y * 0.017,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Scavenging, projectiles, pickups, reinforcements                   */
  /* ------------------------------------------------------------------ */

  private updateInteraction(dt: number): void {
    const p = this.player;
    const eHeld = this.keys.has('KeyE');

    let nearest: SiteState | null = null;
    let nearestDist = Infinity;
    for (const site of this.sites) {
      const d = dist(p.x, p.y, site.x, site.y);
      if (d <= site.radius && d < nearestDist) {
        nearest = site;
        nearestDist = d;
      }
    }

    if (!nearest) {
      this.activeSite = null;
      this.workKind = null;
      this.scavengeProgress = 0;
      this.scavNoiseTimer = Math.min(this.scavNoiseTimer, 0.2);
      if (this.signalProgress > 0) this.signalProgress = Math.max(0, this.signalProgress - dt * 0.05);
      this.prompt = null;
      return;
    }

    this.activeSite = nearest;

    if (nearest.kind === 'beacon') {
      this.scavengeProgress = 0;
      if (p.parts < 3) {
        this.workKind = null;
        this.signalProgress = 0;
        this.prompt = {
          key: 'E',
          title: 'The Spire is silent',
          sub: 'Recover three signal parts to power extraction.',
          progress: 0,
          tone: 'muted',
          showBar: false,
        };
        return;
      }
      if (!eHeld) {
        this.workKind = null;
        this.signalProgress = Math.max(0, this.signalProgress - dt * 0.05);
        this.prompt = {
          key: 'E',
          title: 'Signal extraction',
          sub:
            this.signalProgress > 0
              ? `Hold E to resume · ${Math.round(this.signalProgress * 100)}% sent`
              : 'Hold E to send the rescue signal. Noise draws hunters.',
          progress: this.signalProgress,
          tone: 'green',
          showBar: this.signalProgress > 0,
        };
        return;
      }
      if (p.moving) {
        this.workKind = null;
        this.prompt = {
          key: 'E',
          title: 'Signal extraction',
          sub: 'Stand still and hold E to send the signal.',
          progress: this.signalProgress,
          tone: 'green',
          showBar: this.signalProgress > 0,
        };
        return;
      }
      this.workKind = 'signal';
      this.signalProgress = Math.min(1, this.signalProgress + dt / 5.2);
      this.signalNoiseTimer -= dt;
      if (this.signalNoiseTimer <= 0) {
        this.signalNoiseTimer = 0.6;
        this.hearNoise(p.x, p.y, 700, 'signal');
        this.addSignalPulse();
      }
      this.prompt = {
        key: 'E',
        title: 'Sending the signal…',
        sub: `${Math.round(this.signalProgress * 100)}% · hold your ground`,
        progress: this.signalProgress,
        tone: 'green',
        showBar: true,
      };
      if (this.signalProgress >= 1) this.win();
      return;
    }

    this.signalProgress = 0;
    this.signalNoiseTimer = 0;

    if (nearest.depleted) {
      this.workKind = null;
      this.scavengeProgress = 0;
      this.prompt = {
        key: 'E',
        title: 'Picked clean',
        sub: 'Nothing left but sand and bones.',
        progress: 0,
        tone: 'muted',
        showBar: false,
      };
      return;
    }

    const left = nearest.loot.length;
    const noun = left === 1 ? 'cache' : 'caches';

    if (eHeld && !p.moving) {
      this.workKind = 'scavenge';
      this.scavengeProgress += dt / 1.85;
      this.scavNoiseTimer -= dt;
      if (this.scavNoiseTimer <= 0) {
        this.scavNoiseTimer = 0.5;
        this.hearNoise(p.x, p.y, p.crouching ? 110 : 175, 'scavenge');
        this.addScavengePulse();
      }
      if (this.scavengeProgress >= 1) {
        this.scavengeProgress = 0;
        this.workKind = null;
        this.scavNoiseTimer = 0.22;
        this.popLoot(nearest);
        if (nearest.depleted) {
          this.prompt = {
            key: 'E',
            title: 'Picked clean',
            sub: 'Nothing left but sand and bones.',
            progress: 0,
            tone: 'muted',
            showBar: false,
          };
        } else {
          const rest = nearest.loot.length;
          this.prompt = {
            key: 'E',
            title: `Scavenge ${nearest.name}`,
            sub: `Hold to search · ${rest} ${rest === 1 ? 'cache' : 'caches'} left`,
            progress: 0,
            tone: 'gold',
            showBar: false,
          };
        }
        return;
      }
      this.prompt = {
        key: 'E',
        title: `Searching ${nearest.name}…`,
        sub: `Stay still · ${left} ${noun} left`,
        progress: this.scavengeProgress,
        tone: 'gold',
        showBar: true,
      };
      return;
    }

    this.workKind = null;
    this.scavengeProgress = 0;
    this.scavNoiseTimer = Math.min(this.scavNoiseTimer, 0.18);
    this.prompt =
      eHeld && p.moving
        ? {
            key: 'E',
            title: `Scavenge ${nearest.name}`,
            sub: 'Stand still and hold E to search.',
            progress: 0,
            tone: 'gold',
            showBar: false,
          }
        : {
            key: 'E',
            title: `Scavenge ${nearest.name}`,
            sub: `Hold to search · ${left} ${noun} left`,
            progress: 0,
            tone: 'gold',
            showBar: false,
          };
  }

  private addScavengePulse(): void {
    const site = this.activeSite;
    if (!site) return;
    const p = this.player;
    this.addRing(p.x, p.y, 15, 38, '242, 190, 92', 1.8, 0.45);
    for (let i = 0; i < 3; i++) {
      this.addParticle(
        i === 0 ? 'gold' : 'dust',
        site.x + (Math.random() - 0.5) * 36,
        site.y + (Math.random() - 0.5) * 32,
        (Math.random() - 0.5) * 34,
        -18 - Math.random() * 26,
        0.55 + Math.random() * 0.3,
        2 + Math.random() * 2,
        i === 0 ? '#f4c56a' : 'rgba(201, 158, 102, 0.8)',
        1.6,
        1.2,
      );
    }
  }

  private addSignalPulse(): void {
    const p = this.player;
    this.addRing(p.x, p.y, 18, 104, '143, 224, 162', 2.4, 0.6);
    for (let i = 0; i < 4; i++) {
      this.addParticle(
        i % 2 === 0 ? 'ember' : 'smoke',
        p.x + (Math.random() - 0.5) * 44,
        p.y + (Math.random() - 0.5) * 34,
        (Math.random() - 0.5) * 26,
        -28 - Math.random() * 40,
        0.9 + Math.random() * 0.5,
        i % 2 === 0 ? 2.6 : 4,
        i % 2 === 0 ? '#9fe3a8' : 'rgba(169, 200, 170, 0.6)',
        0.8,
        2,
      );
    }
  }

  private updateNets(dt: number): void {
    const p = this.player;
    const remaining: NetProjectile[] = [];
    for (const n of this.nets) {
      n.prevX = n.x;
      n.prevY = n.y;
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.life -= dt;
      n.spin += dt * 7.5;

      let hitPlayer = false;
      let hitWorld = false;
      if (n.x < 26 || n.y < 26 || n.x > WORLD_W - 26 || n.y > WORLD_H - 26) hitWorld = true;
      if (!hitWorld) {
        for (const o of this.world.obstacles) {
          if (dist(n.x, n.y, o.x, o.y) < o.r + 4) {
            hitWorld = true;
            break;
          }
        }
      }
      if (pointSegmentDistance(p.x, p.y, n.prevX, n.prevY, n.x, n.y) < p.r + 6) hitPlayer = true;

      if (hitPlayer) {
        this.hitPlayerWithNet(n);
        continue;
      }
      if (hitWorld) {
        this.addParticle('dust', n.x, n.y, (Math.random() - 0.5) * 50, (Math.random() - 0.5) * 50, 0.45, 5, 'rgba(201, 158, 102, 0.85)', 2, 2);
        continue;
      }
      if (n.life <= 0) {
        this.addParticle('dust', n.x, n.y, 0, -8, 0.4, 4, 'rgba(201, 158, 102, 0.7)', 2, 2);
        continue;
      }
      remaining.push(n);
    }
    this.nets = remaining;
  }

  private hitPlayerWithNet(n: NetProjectile): void {
    const p = this.player;
    p.netted = Math.max(p.netted, 2.9);
    p.crouching = false;
    p.sprinting = false;
    this.audio.netHit();
    this.addFloat(p.x, p.y - 38, 'NETTED', '#8fe6da', 19, 1.0);
    this.addRing(p.x, p.y, 12, 44, '111, 219, 204', 2.2, 0.4);
    this.damagePlayer(5, 'Nets', n.vx * 0.25, n.vy * 0.25);
    if (this.runTime - this.lastNetToast > 3) {
      this.lastNetToast = this.runTime;
      this.ui.toast('Weighted net! You are pinned. Hold still and fight.', 'danger', 2600);
    }
  }

  private updatePickups(dt: number): void {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.age += dt;
      if (dist(pk.x, pk.y, p.x, p.y) > 32) continue;
      // Do not consume a drop that would be wasted at the carry cap.
      if (pk.kind === 'ammo' && p.ammo >= 6) continue;
      if (pk.kind === 'water' && p.items.water >= 9) continue;
      if (pk.kind === 'food' && p.items.food >= 9) continue;
      if (pk.kind === 'medkit' && p.items.medkit >= 9) continue;
      this.pickups.splice(i, 1);
      this.addRing(pk.x, pk.y, 8, 34, '255, 214, 138', 1.8, 0.4);
      for (let k = 0; k < 5; k++) {
        const a = Math.random() * TAU;
        const sp = 25 + Math.random() * 40;
        this.addParticle('gold', pk.x, pk.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.45, 1.8, '#f4c56a', 2, 0.5);
      }
      this.grantItem(pk.kind);
    }
  }

  private updateRespawns(dt: number): void {
    const aliveCount = this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
    this.respawnTimer -= dt;
    if (this.respawnTimer > 0) return;
    if (aliveCount >= 14 || this.enemies.length >= 22) {
      this.respawnTimer = 10;
      return;
    }

    const type: EnemyKind = this.packCount % 2 === 0 ? 'raider' : 'net';
    const p = this.player;
    const candidates = [...RESPAWN_POINTS].sort(() => Math.random() - 0.5);
    let point: { x: number; y: number } | null = null;
    for (const c of candidates) {
      if (dist(c.x, c.y, p.x, p.y) < 880) continue;
      if (!isSpawnClear(c.x, c.y, 34, this.world.obstacles)) continue;
      point = c;
      break;
    }
    if (!point) {
      this.respawnTimer = 8;
      return;
    }

    this.packCount++;
    const offsets: [number, number][] = [
      [-24, 6],
      [26, -10],
    ];
    for (const [ox, oy] of offsets) {
      const def: SpawnDef = {
        type,
        x: clamp(point.x + ox, 50, WORLD_W - 50),
        y: clamp(point.y + oy, 50, WORLD_H - 50),
        homeX: point.x,
        homeY: point.y,
        homeR: 310,
        angle: Math.random() * TAU,
      };
      this.enemies.push(this.createEnemy(def));
    }
    this.respawnTimer = 34 + Math.random() * 12;
    this.ui.toast(
      type === 'raider'
        ? 'Dust on the horizon — Raiders are moving in.'
        : 'Dust on the horizon — a Net pack is moving in.',
      'info',
      3800,
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Enemy perception and combat                                        */
  /* ------------------------------------------------------------------ */

  private enemySightRange(e: EnemyCreature): number {
    const p = this.player;
    const base = e.type === 'raider' ? 425 : 460;
    let mult = p.crouching ? 0.6 : p.sprinting ? 1.12 : 1;
    if (e.state === 'alert') mult = Math.max(mult, 1.08);
    return base * mult;
  }

  private enemySeesPlayer(e: EnemyCreature, d: number, range: number): boolean {
    const p = this.player;
    if (d > range && d > 58) return false;
    const ang = Math.atan2(p.y - e.y, p.x - e.x);
    const fov = e.type === 'raider' ? 1.72 : 1.88;
    if (d > 58 && Math.abs(angleDelta(e.angle, ang)) > fov / 2) return false;
    if (segmentBlocked(e.x, e.y, p.x, p.y, this.world.obstacles, -3)) return false;
    return true;
  }

  private hearNoise(x: number, y: number, radius: number, kind: string): void {
    for (const e of this.enemies) {
      if (!e.alive || e.state === 'alert') continue;
      if (dist(e.x, e.y, x, y) > radius) continue;
      const floor =
        kind === 'gunshot' ? 0.55 : kind === 'signal' ? 0.35 : kind === 'footstep' ? 0.15 : 0.25;
      e.awareness = Math.min(0.96, Math.max(e.awareness, floor));
      e.lastSeenX = x;
      e.lastSeenY = y;
      if (e.state === 'investigate') {
        e.stateTimer = Math.max(e.stateTimer, kind === 'gunshot' ? 8 : 5);
      } else {
        e.state = 'investigate';
        e.stateTimer = kind === 'gunshot' ? 8 : kind === 'signal' ? 5.5 : 5;
        e.windup = 0;
        e.windupType = null;
        e.avoidTimer = 0;
        e.avoidSide = 0;
      }
    }
  }

  private triggerAlert(e: EnemyCreature, announce: boolean): void {
    if (!e.alive) return;
    const p = this.player;
    e.state = 'alert';
    e.awareness = 1;
    e.alertTimer = 5.5;
    e.lastSeenX = p.x;
    e.lastSeenY = p.y;
    e.seeTimer = 0.55;
    e.alertPulse = 1;
    if (e.windup <= 0) {
      e.windup = 0;
      e.windupType = null;
    }
    if (announce) {
      if (this.runTime - this.lastSpottedCount > 0.6) {
        this.stats.spotted++;
        this.lastSpottedCount = this.runTime;
      }
      if (this.runTime - this.lastSpotToast > 3.4) {
        this.lastSpotToast = this.runTime;
        this.ui.toast(e.type === 'raider' ? 'A Raider spotted you!' : 'Nets spotted you!', 'danger', 2800);
      }
      if (this.runTime - this.lastAlertSound > 0.35) {
        this.lastAlertSound = this.runTime;
        this.audio.alert();
      }
    }
    // One shout wakes nearby allies. They rush to the last known position.
    for (const ally of this.enemies) {
      if (ally === e || !ally.alive || ally.state === 'alert') continue;
      if (dist(ally.x, ally.y, e.x, e.y) > 440) continue;
      ally.state = 'alert';
      ally.awareness = 1;
      ally.alertTimer = 5.2;
      ally.lastSeenX = p.x;
      ally.lastSeenY = p.y;
      ally.seeTimer = 0.3;
      ally.alertPulse = 0.8;
      ally.windup = 0;
      ally.windupType = null;
    }
  }

  private startEnemyAttack(e: EnemyCreature, kind: 'melee' | 'throw', duration: number): void {
    e.windup = duration;
    e.windupMax = duration;
    e.windupType = kind;
    e.attackAngle = Math.atan2(this.player.y - e.y, this.player.x - e.x);
  }

  private resolveEnemyAttack(e: EnemyCreature): void {
    const kind = e.windupType;
    e.windup = 0;
    e.windupType = null;
    const p = this.player;

    if (kind === 'melee') {
      const reach = e.type === 'raider' ? 76 : 66;
      const d = dist(e.x, e.y, p.x, p.y);
      const ang = Math.atan2(p.y - e.y, p.x - e.x);
      const hit = d <= reach && Math.abs(angleDelta(e.attackAngle, ang)) < 1.02;
      this.addSlash(
        e.x,
        e.y,
        e.attackAngle,
        e.type === 'raider' ? '255, 118, 80' : '108, 222, 208',
        reach + 3,
        0.9,
        0.24,
      );
      this.audio.swing();
      if (hit) {
        this.damagePlayer(
          e.type === 'raider' ? 13 : 8,
          e.type === 'raider' ? 'Raiders' : 'Nets',
          Math.cos(e.attackAngle) * 230,
          Math.sin(e.attackAngle) * 230,
        );
      }
      e.attackCooldown = e.type === 'raider' ? 1.15 : 1.0;
      return;
    }

    if (kind === 'throw') {
      const sx = e.x + Math.cos(e.attackAngle) * 20;
      const sy = e.y + Math.sin(e.attackAngle) * 20;
      const speed = 535;
      this.nets.push({
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: Math.cos(e.attackAngle) * speed,
        vy: Math.sin(e.attackAngle) * speed,
        life: 1.3,
        spin: Math.random() * TAU,
      });
      this.audio.netThrow();
      e.attackCooldown = 2.8;
    }
  }

  private moveEnemyToward(e: EnemyCreature, tx: number, ty: number, speed: number, dt: number): void {
    let dx = tx - e.x;
    let dy = ty - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) {
      e.moving = false;
      return;
    }
    dx /= d;
    dy /= d;
    if (e.avoidTimer > 0) {
      const ang = (e.avoidSide === 0 ? 1 : e.avoidSide) * 1.05;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      const rx = dx * cs - dy * sn;
      const ry = dx * sn + dy * cs;
      dx = rx;
      dy = ry;
    }
    e.x += dx * speed * dt;
    e.y += dy * speed * dt;
    const wasAvoiding = e.avoidTimer > 0;
    const col = this.resolveCircle(e, e.r);
    if (col.hit) {
      if (!wasAvoiding || e.avoidSide === 0) e.avoidSide = e.id % 2 === 0 ? 1 : -1;
      e.avoidTimer = 0.42;
      e.stuckTimer += dt;
      if (e.stuckTimer > 1.4) {
        e.avoidSide = e.avoidSide === 1 ? -1 : 1;
        e.stuckTimer = 0.5;
        e.avoidTimer = 0.55;
      }
    } else {
      e.stuckTimer = 0;
    }
    e.gait += dt * (e.type === 'net' ? 10.5 : 9);
    e.moving = true;
  }

  private updateEnemies(dt: number): void {
    const p = this.player;

    for (const e of this.enemies) {
      if (!e.alive) {
        e.deathTimer -= dt;
        continue;
      }
      e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      e.alertPulse = Math.max(0, e.alertPulse - dt * 2.2);
      e.moving = false;
      if (e.avoidTimer > 0) {
        e.avoidTimer -= dt;
        if (e.avoidTimer <= 0) e.avoidSide = 0;
      }

      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const d = Math.hypot(dx, dy);
      const sightRange = this.enemySightRange(e);
      const sees = this.enemySeesPlayer(e, d, sightRange);

      if (sees) {
        const proximity = 1 - clamp(d / Math.max(1, sightRange), 0, 1);
        const stance = p.crouching ? 0.56 : p.sprinting ? 1.32 : 1;
        const rate = (0.42 + 1.3 * proximity) * stance * (e.state === 'alert' ? 1.7 : 1);
        e.awareness = Math.min(1, e.awareness + rate * dt);
        e.lastSeenX = p.x;
        e.lastSeenY = p.y;
        e.seeTimer = 0.55;
      } else {
        e.seeTimer = Math.max(0, e.seeTimer - dt);
        if (e.state !== 'alert') {
          const decay = e.state === 'investigate' ? 0.08 : 0.4;
          e.awareness = Math.max(0, e.awareness - dt * decay);
        }
      }

      if (e.state !== 'alert' && sees && e.awareness >= 1) {
        this.triggerAlert(e, true);
      }

      switch (e.state) {
        case 'calm': {
          if (e.awareness > 0.26) {
            e.state = 'suspicious';
            e.stateTimer = 2.5;
            e.angle = lerpAngle(e.angle, Math.atan2(e.lastSeenY - e.y, e.lastSeenX - e.x), 0.4);
            break;
          }
          e.wanderTimer -= dt;
          const wx = e.wanderX - e.x;
          const wy = e.wanderY - e.y;
          const wd = Math.hypot(wx, wy);
          if (e.wanderTimer <= 0 || wd < 15) {
            const a = Math.random() * TAU;
            const r = Math.sqrt(Math.random()) * e.homeR;
            e.wanderX = clamp(e.homeX + Math.cos(a) * r, 60, WORLD_W - 60);
            e.wanderY = clamp(e.homeY + Math.sin(a) * r, 60, WORLD_H - 60);
            e.wanderTimer = 2.4 + Math.random() * 3.2;
            if (wd < 15) {
              e.angle += Math.sin(this.runTime * 0.45 + e.id * 1.3) * 0.35 * dt;
            }
          } else {
            this.moveEnemyToward(e, e.wanderX, e.wanderY, e.type === 'net' ? 74 : 58, dt);
            e.angle = lerpAngle(e.angle, Math.atan2(wy, wx), 1 - Math.exp(-5 * dt));
          }
          break;
        }

        case 'suspicious': {
          e.stateTimer -= dt;
          const tx = e.lastSeenX;
          const ty = e.lastSeenY;
          e.angle = lerpAngle(e.angle, Math.atan2(ty - e.y, tx - e.x), 1 - Math.exp(-7 * dt));
          if (Math.hypot(tx - e.x, ty - e.y) > 34) this.moveEnemyToward(e, tx, ty, 58, dt);
          if (sees) e.stateTimer = 2.2;
          if (e.stateTimer <= 0 && e.awareness < 0.16) {
            e.state = 'calm';
            e.wanderTimer = 0.4;
          }
          break;
        }

        case 'investigate': {
          e.stateTimer -= dt;
          const tx = e.lastSeenX;
          const ty = e.lastSeenY;
          const td = Math.hypot(tx - e.x, ty - e.y);
          if (td > 24) {
            this.moveEnemyToward(e, tx, ty, e.type === 'net' ? 148 : 140, dt);
            e.angle = lerpAngle(e.angle, Math.atan2(ty - e.y, tx - e.x), 1 - Math.exp(-7 * dt));
          } else {
            e.state = 'search';
            e.stateTimer = 3.2;
          }
          if (e.stateTimer <= 0) e.state = 'return';
          break;
        }

        case 'search': {
          e.stateTimer -= dt;
          const tx = e.lastSeenX;
          const ty = e.lastSeenY;
          if (Math.hypot(tx - e.x, ty - e.y) > 20) {
            this.moveEnemyToward(e, tx, ty, 82, dt);
            e.angle = lerpAngle(e.angle, Math.atan2(ty - e.y, tx - e.x), 1 - Math.exp(-5 * dt));
          } else {
            e.angle += Math.sin((3.2 - e.stateTimer) * 2.7 + e.searchSeed) * dt * 1.6;
          }
          if (e.stateTimer <= 0) e.state = 'return';
          break;
        }

        case 'return': {
          const hd = Math.hypot(e.homeX - e.x, e.homeY - e.y);
          if (hd <= 28) {
            e.state = 'calm';
            e.wanderTimer = 0.6;
            e.awareness = Math.min(e.awareness, 0.18);
            break;
          }
          this.moveEnemyToward(e, e.homeX, e.homeY, 126, dt);
          e.angle = lerpAngle(e.angle, Math.atan2(e.homeY - e.y, e.homeX - e.x), 1 - Math.exp(-6 * dt));
          break;
        }

        case 'alert': {
          if (sees) {
            e.alertTimer = 5.5;
            e.awareness = 1;
          } else {
            e.alertTimer -= dt;
            if (e.alertTimer <= 0) {
              e.state = 'search';
              e.stateTimer = 3.6;
              e.windup = 0;
              e.windupType = null;
              e.awareness = 0.6;
              break;
            }
          }

          const targetX = sees ? p.x : e.lastSeenX;
          const targetY = sees ? p.y : e.lastSeenY;

          if (e.windup > 0) {
            e.windup -= dt;
            if (e.windup <= 0) this.resolveEnemyAttack(e);
            break;
          }

          e.angle = lerpAngle(e.angle, Math.atan2(targetY - e.y, targetX - e.x), 1 - Math.exp(-9 * dt));

          if (sees) {
            if (e.type === 'raider') {
              if (d <= 58 && e.attackCooldown <= 0) {
                this.startEnemyAttack(e, 'melee', 0.46);
                break;
              }
              if (d > 52) this.moveEnemyToward(e, targetX, targetY, 168, dt);
            } else {
              if (d <= 52 && e.attackCooldown <= 0) {
                this.startEnemyAttack(e, 'melee', 0.4);
                break;
              }
              if (d > 52 && d <= 370 && e.attackCooldown <= 0) {
                this.startEnemyAttack(e, 'throw', 0.55);
                break;
              }
              if (d > 46) this.moveEnemyToward(e, targetX, targetY, 188, dt);
            }
          } else if (Math.hypot(targetX - e.x, targetY - e.y) > 24) {
            this.moveEnemyToward(e, targetX, targetY, 150, dt);
          } else {
            e.angle += Math.sin(this.runTime * 3 + e.id) * dt * 1.1;
          }
          break;
        }
      }
    }

    // Keep living enemies from stacking on each other or on the player.
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (!b.alive) continue;
        const ddx = b.x - a.x;
        const ddy = b.y - a.y;
        const dd = Math.hypot(ddx, ddy);
        const min = a.r + b.r + 2;
        if (dd > 0.001 && dd < min) {
          const push = (min - dd) * 0.5;
          const ux = ddx / dd;
          const uy = ddy / dd;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
      const pdx = a.x - p.x;
      const pdy = a.y - p.y;
      const pd = Math.hypot(pdx, pdy);
      const minP = a.r + p.r - 2;
      if (pd > 0.001 && pd < minP) {
        a.x += (pdx / pd) * (minP - pd);
        a.y += (pdy / pd) * (minP - pd);
      }
      this.resolveCircle(a, a.r);
    }

    // Remove bodies once their death fade finishes.
    let write = 0;
    for (const e of this.enemies) {
      if (e.alive || e.deathTimer > 0) this.enemies[write++] = e;
    }
    this.enemies.length = write;
  }

  private computeAlert(): void {
    let spotted = false;
    let maxAware = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.state === 'alert') {
        spotted = true;
        break;
      }
      if (e.awareness > maxAware) maxAware = e.awareness;
      if (e.state === 'investigate' || e.state === 'suspicious') maxAware = Math.max(maxAware, 0.25);
      if (e.state === 'search') maxAware = Math.max(maxAware, 0.3);
    }
    if (spotted) {
      this.alertUi = 'spotted';
      this.alertValue = 1;
    } else if (maxAware > 0.08) {
      this.alertUi = 'wary';
      this.alertValue = clamp(maxAware, 0, 1);
    } else {
      this.alertUi = 'hidden';
      this.alertValue = 0;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  HUD sync and rendering                                             */
  /* ------------------------------------------------------------------ */

  private syncHud(): void {
    const p = this.player;
    this.ui.updateVitals(p.health, p.hunger, p.water);
    this.ui.updateSupplies(p.items, p.ammo);
    const stance = p.crouching ? 'Crouched' : p.sprinting ? 'Sprinting' : 'Standing';
    this.ui.updateStatus(stance, p.netted);
    this.ui.updateTime(this.runTime);
    this.ui.updateAlert(this.alertUi, this.alertValue);

    let objText: string;
    let objSub: string;
    const complete = p.parts >= 3;
    if (complete) {
      objText = 'Reach The Spire. Signal extraction.';
      objSub =
        this.workKind === 'signal'
          ? `Signal at ${Math.round(this.signalProgress * 100)}% — hold your ground.`
          : 'Hold E at the extraction pad. Noise draws hunters.';
    } else {
      objText = 'Recover three signal parts';
      objSub =
        p.parts === 0
          ? 'Search the three marked signal sites.'
          : `${p.parts} of 3 recovered. Keep searching the marked sites.`;
    }
    this.ui.setObjective(objText, objSub, p.parts, complete);
    this.ui.updatePrompt(this.phase === 'playing' || this.phase === 'paused' ? this.prompt : null);
    this.ui.setFx(p.hurtFlash, p.health, p.netted, this.visualTime);
    this.ui.drawMinimap(this.buildMapView());
  }

  private buildMapView(): MapView {
    const p = this.player;
    return {
      playerX: p.x,
      playerY: p.y,
      playerAngle: p.angle,
      sites: this.sites.map((s) => ({
        x: s.x,
        y: s.y,
        kind: s.kind,
        depleted: s.depleted,
        hasPart: s.kind !== 'beacon' && s.loot.includes('part'),
      })),
      enemies: this.enemies
        .filter((e) => e.alive)
        .map((e) => ({ x: e.x, y: e.y, type: e.type, state: e.state, awareness: e.awareness })),
      parts: p.parts,
      hasParts: p.parts >= 3,
    };
  }

  private render(): void {
    const ctx = this.ctx;
    const { cssW, cssH, dpr, zoom } = this;
    const cam = this.camera;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = '#120d09';
    ctx.fillRect(0, 0, cssW, cssH);

    const shakeX = (Math.random() - 0.5) * cam.shake * 1.7;
    const shakeY = (Math.random() - 0.5) * cam.shake * 1.7;
    const halfW = cssW / (2 * zoom);
    const halfH = cssH / (2 * zoom);
    const view = {
      x1: cam.x - halfW - 90,
      y1: cam.y - halfH - 90,
      x2: cam.x + halfW + 90,
      y2: cam.y + halfH + 90,
    };

    ctx.save();
    ctx.translate(cssW / 2 + shakeX, cssH / 2 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-cam.x, -cam.y);

    ctx.drawImage(this.world.terrain, 0, 0);
    this.drawSiteDynamics(ctx, view);
    if (this.phase !== 'menu') {
      this.drawVisionCones(ctx, view);
      this.drawTelegraphs(ctx, view);
    }
    this.drawPickups(ctx, view);
    this.drawEnemies(ctx, view);
    drawPlayer(ctx, this.player, this.visualTime);
    for (const n of this.nets) drawNetProjectile(ctx, n, this.visualTime);
    this.drawEffects(ctx);
    this.drawParticleLayer(ctx, view);
    for (const f of this.floats) drawFloatText(ctx, f);
    if (this.phase !== 'menu') this.drawSiteMarkers(ctx, view);
    ctx.restore();

    this.drawAmbientDust(ctx);
    if (this.phase === 'playing') {
      this.drawThreatArrows(ctx);
      this.drawReticleLayer(ctx);
    }
  }

  private drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  private drawSiteDynamics(
    ctx: CanvasRenderingContext2D,
    view: { x1: number; y1: number; x2: number; y2: number },
  ): void {
    const t = this.visualTime;
    for (const site of this.sites) {
      if (site.x < view.x1 - 170 || site.x > view.x2 + 170 || site.y < view.y1 - 170 || site.y > view.y2 + 170) {
        continue;
      }
      if (site.kind === 'camp') {
        this.drawGlow(ctx, site.x, site.y + 10, 64, `rgba(255, 128, 48, ${0.07 + 0.035 * Math.sin(t * 7 + 1)})`);
      } else if (site.kind === 'relay') {
        this.drawGlow(ctx, site.x, site.y, 30, `rgba(255, 86, 56, ${0.18 + 0.11 * Math.sin(t * 3.2)})`);
      } else if (site.kind === 'beacon' && this.player.parts >= 3) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.6);
        this.drawGlow(ctx, site.x, site.y, 98, `rgba(146, 226, 166, ${0.14 + pulse * 0.1})`);
        ctx.save();
        ctx.strokeStyle = `rgba(156, 232, 172, ${0.4 - pulse * 0.22})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(site.x, site.y, 60 + pulse * 46, 0, TAU);
        ctx.stroke();
        ctx.restore();
        const emberRate = 0.05;
        if (Math.random() < emberRate && this.phase === 'playing') {
          this.addParticle('ember', site.x + (Math.random() - 0.5) * 36, site.y - 8, (Math.random() - 0.5) * 16, -24 - Math.random() * 26, 1 + Math.random() * 0.6, 2.2, '#9fe3a8', 0.7, 1.4);
        }
      }
    }
  }

  private drawVisionCones(
    ctx: CanvasRenderingContext2D,
    view: { x1: number; y1: number; x2: number; y2: number },
  ): void {
    const rays = 20;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const range = this.enemySightRange(e);
      if (e.x < view.x1 - range || e.x > view.x2 + range || e.y < view.y1 - range || e.y > view.y2 + range) {
        continue;
      }
      const fov = e.type === 'raider' ? 1.72 : 1.88;
      const alert = e.state === 'alert';
      const wary = e.state === 'suspicious' || e.state === 'investigate' || e.state === 'search';
      let fill: string;
      if (alert) {
        fill = `rgba(255, 86, 56, ${0.085 + 0.022 * Math.sin(this.visualTime * 7 + e.id)})`;
      } else if (e.type === 'net') {
        fill = wary ? 'rgba(104, 217, 202, 0.08)' : 'rgba(104, 217, 202, 0.04)';
      } else {
        fill = wary ? 'rgba(255, 188, 96, 0.08)' : 'rgba(255, 188, 96, 0.04)';
      }
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      for (let i = 0; i <= rays; i++) {
        const ang = e.angle - fov / 2 + (fov * i) / rays;
        const pt = raycastVision(e.x, e.y, ang, range, this.world.obstacles);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }
  }

  private drawTelegraphs(
    ctx: CanvasRenderingContext2D,
    view: { x1: number; y1: number; x2: number; y2: number },
  ): void {
    for (const e of this.enemies) {
      if (!e.alive || e.windup <= 0 || !e.windupType) continue;
      if (e.x < view.x1 - 260 || e.x > view.x2 + 260 || e.y < view.y1 - 260 || e.y > view.y2 + 260) continue;
      const progress = clamp(1 - e.windup / Math.max(0.01, e.windupMax), 0, 1);
      if (e.windupType === 'melee') {
        const reach = e.type === 'raider' ? 76 : 66;
        const half = 0.95;
        const rgb = e.type === 'raider' ? '255, 104, 66' : '100, 222, 208';
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach, e.attackAngle - half, e.attackAngle + half);
        ctx.closePath();
        ctx.fillStyle = `rgba(${rgb}, ${0.07 + 0.14 * progress})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${rgb}, ${0.28 + 0.45 * progress})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, reach, e.attackAngle - half, e.attackAngle + half);
        ctx.stroke();
        ctx.restore();
      } else {
        const len = 382;
        const dx = Math.cos(e.attackAngle);
        const dy = Math.sin(e.attackAngle);
        ctx.save();
        ctx.setLineDash([11, 9]);
        ctx.lineWidth = 1.6 + progress * 2;
        ctx.strokeStyle = `rgba(104, 222, 208, ${0.2 + 0.34 * progress})`;
        ctx.beginPath();
        ctx.moveTo(e.x + dx * 20, e.y + dy * 20);
        ctx.lineTo(e.x + dx * len, e.y + dy * len);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(e.x + dx * len, e.y + dy * len, 9 + progress * 4, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawPickups(
    ctx: CanvasRenderingContext2D,
    view: { x1: number; y1: number; x2: number; y2: number },
  ): void {
    for (const pk of this.pickups) {
      if (pk.x < view.x1 - 30 || pk.x > view.x2 + 30 || pk.y < view.y1 - 30 || pk.y > view.y2 + 30) continue;
      drawPickup(ctx, pk, this.visualTime);
    }
  }

  private drawEnemies(
    ctx: CanvasRenderingContext2D,
    view: { x1: number; y1: number; x2: number; y2: number },
  ): void {
    const visible: EnemyCreature[] = [];
    for (const e of this.enemies) {
      const margin = e.alive ? 110 : 60;
      if (e.x < view.x1 - margin || e.x > view.x2 + margin || e.y < view.y1 - margin || e.y > view.y2 + margin) continue;
      visible.push(e);
    }
    visible.sort((a, b) => a.y - b.y);
    for (const e of visible) drawEnemy(ctx, e, this.visualTime);
  }

  private drawEffects(ctx: CanvasRenderingContext2D): void {
    for (const fx of this.effects) {
      const a = clamp(fx.life / fx.maxLife, 0, 1);
      if (fx.kind === 'tracer') {
        ctx.save();
        ctx.globalAlpha = clamp(a * 1.35, 0, 1);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255, 196, 108, 0.25)';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
        ctx.fillStyle = '#ffe7b5';
        ctx.beginPath();
        ctx.arc(fx.x2, fx.y2, 2.6, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (fx.kind === 'slash') {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = a;
        ctx.strokeStyle = `rgba(${fx.color}, 0.95)`;
        ctx.lineWidth = 8 * (0.55 + a * 0.45);
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.range, fx.angle - fx.arc, fx.angle + fx.arc);
        ctx.stroke();
        ctx.globalAlpha = a * 0.7;
        ctx.strokeStyle = `rgba(${fx.color}, 0.8)`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.range * 0.78, fx.angle - fx.arc * 0.9, fx.angle + fx.arc * 0.9);
        ctx.stroke();
        ctx.restore();
      } else {
        const radius = lerp(fx.minR, fx.maxR, 1 - a);
        ctx.save();
        ctx.strokeStyle = `rgba(${fx.color}, ${0.2 + 0.62 * a})`;
        ctx.lineWidth = fx.lineWidth * (0.4 + a * 0.6);
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, radius, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawParticleLayer(
    ctx: CanvasRenderingContext2D,
    view: { x1: number; y1: number; x2: number; y2: number },
  ): void {
    for (const p of this.particles) {
      if (p.x < view.x1 - 50 || p.x > view.x2 + 50 || p.y < view.y1 - 50 || p.y > view.y2 + 50) continue;
      drawParticle(ctx, p);
    }
  }

  private drawSiteMarkers(
    ctx: CanvasRenderingContext2D,
    view: { x1: number; y1: number; x2: number; y2: number },
  ): void {
    const p = this.player;
    const t = this.visualTime;
    const gold = '#f2bb58';
    const green = '#9fe3a8';

    for (const site of this.sites) {
      const mx = site.x;
      const markerY = site.y - SITE_LABEL_OFFSET[site.kind];
      if (mx < view.x1 - 170 || mx > view.x2 + 170 || markerY < view.y1 - 90 || markerY > view.y2 + 70) continue;

      const d = dist(p.x, p.y, site.x, site.y);
      const isBeacon = site.kind === 'beacon';
      const activeBeacon = isBeacon && p.parts >= 3;
      const hasPart = !isBeacon && site.loot.includes('part');
      const meters = Math.max(0, Math.round(d / 10));
      let show = false;
      let title = site.name;
      let sub = site.tag.toUpperCase();
      let tone: 'gold' | 'green' | 'muted' = 'gold';
      let marker: 'diamond' | 'beacon' | 'dot' | 'cross' = 'dot';

      if (isBeacon) {
        if (activeBeacon) {
          show = true;
          marker = 'beacon';
          tone = 'green';
          sub =
            this.workKind === 'signal'
              ? `SIGNALING · ${Math.round(this.signalProgress * 100)}%`
              : 'EXTRACTION · HOLD E';
        } else if (d < 560) {
          show = true;
          marker = 'dot';
          tone = 'muted';
          title = 'The Spire';
          sub = 'EXTRACTION OFFLINE';
        }
      } else if (hasPart) {
        show = true;
        marker = 'diamond';
        tone = 'gold';
        sub = `SIGNAL PART · ${meters} M`;
      } else if (!site.depleted) {
        show = d < 640;
        marker = 'dot';
        tone = 'gold';
        sub = `${site.key ? 'SCAVENGE SITE' : site.tag.toUpperCase()} · ${meters} M`;
      } else {
        show = d < 360;
        marker = 'cross';
        tone = 'muted';
        sub = 'PICKED CLEAN';
      }
      if (!show) continue;

      // Do not draw world labels underneath HUD panels. The minimap still marks every site.
      ctx.font = '700 16px "Barlow Condensed", "Arial Narrow", sans-serif';
      const preW = Math.max(ctx.measureText(title).width, (ctx.font = '600 9.5px "JetBrains Mono Variable", monospace', ctx.measureText(sub).width)) + 28;
      const scrX = (mx - preW / 2 - this.camera.x) * this.zoom + this.cssW / 2;
      const scrY = (markerY - 59 - this.camera.y) * this.zoom + this.cssH / 2;
      const scrW = preW * this.zoom;
      const scrH = 69 * this.zoom;
      const hudZones: [number, number, number, number][] = [
        [0, 0, Math.min(350, this.cssW * 0.35), 220],
        [Math.max(0, this.cssW / 2 - 262), 0, 524, 170],
        [Math.max(0, this.cssW - 300), 0, 300, 285],
        [0, Math.max(0, this.cssH - 235), 305, 235],
        [Math.max(0, this.cssW / 2 - 335), Math.max(0, this.cssH - 160), 670, 160],
        [Math.max(0, this.cssW - 235), Math.max(0, this.cssH - 75), 235, 75],
      ];
      let hiddenByHud = false;
      for (const [zx, zy, zw, zh] of hudZones) {
        if (scrX < zx + zw && scrX + scrW > zx && scrY < zy + zh && scrY + scrH > zy) {
          hiddenByHud = true;
          break;
        }
      }
      if (hiddenByHud) continue;

      const pulse = 0.5 + 0.5 * Math.sin(t * 3.4 + site.x * 0.013);
      const toneColor = tone === 'gold' ? gold : tone === 'green' ? green : 'rgba(244, 234, 216, 0.55)';

      ctx.save();
      if (marker === 'diamond') {
        ctx.strokeStyle = `rgba(242, 187, 88, ${0.2 + 0.35 * pulse})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(mx, markerY, 11 + pulse * 3.5, 0, TAU);
        ctx.stroke();
        ctx.save();
        ctx.translate(mx, markerY);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = 'rgba(18, 13, 9, 0.85)';
        ctx.fillRect(-8.5, -8.5, 17, 17);
        ctx.fillStyle = gold;
        ctx.fillRect(-5.2, -5.2, 10.4, 10.4);
        ctx.strokeStyle = 'rgba(40, 27, 15, 0.9)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(-5.2, -5.2, 10.4, 10.4);
        ctx.restore();
      } else if (marker === 'beacon') {
        ctx.strokeStyle = `rgba(159, 227, 168, ${0.25 + 0.4 * pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx, markerY, 12 + pulse * 4, 0, TAU);
        ctx.stroke();
        ctx.save();
        ctx.translate(mx, markerY);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = 'rgba(14, 25, 17, 0.88)';
        ctx.fillRect(-9.5, -9.5, 19, 19);
        ctx.fillStyle = green;
        ctx.fillRect(-6, -6, 12, 12);
        ctx.strokeStyle = 'rgba(14, 25, 17, 0.9)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(-6, -6, 12, 12);
        ctx.restore();
      } else if (marker === 'dot') {
        ctx.fillStyle = 'rgba(18, 13, 9, 0.78)';
        ctx.beginPath();
        ctx.arc(mx, markerY, 6.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = tone === 'muted' ? 'rgba(244, 234, 216, 0.55)' : 'rgba(244, 222, 183, 0.92)';
        ctx.beginPath();
        ctx.arc(mx, markerY, 3.2, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(18, 13, 9, 0.7)';
        ctx.beginPath();
        ctx.arc(mx, markerY, 6, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(244, 234, 216, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(mx - 3.2, markerY - 3.2);
        ctx.lineTo(mx + 3.2, markerY + 3.2);
        ctx.moveTo(mx + 3.2, markerY - 3.2);
        ctx.lineTo(mx - 3.2, markerY + 3.2);
        ctx.stroke();
      }

      const titleFont = '700 16px "Barlow Condensed", "Arial Narrow", sans-serif';
      const subFont = '600 9.5px "JetBrains Mono Variable", monospace';
      ctx.font = titleFont;
      const w1 = ctx.measureText(title).width;
      ctx.font = subFont;
      const w2 = ctx.measureText(sub).width;
      const boxW = Math.max(w1, w2) + 28;
      const boxH = 44;
      const boxBottom = markerY - 15;
      const boxTop = boxBottom - boxH;
      const left = mx - boxW / 2;
      ctx.fillStyle = 'rgba(16, 11, 8, 0.84)';
      ctx.fillRect(left, boxTop, boxW, boxH);
      ctx.strokeStyle =
        tone === 'gold'
          ? 'rgba(242, 187, 88, 0.45)'
          : tone === 'green'
            ? 'rgba(159, 227, 168, 0.55)'
            : 'rgba(230, 210, 180, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(left + 0.5, boxTop + 0.5, boxW - 1, boxH - 1);
      ctx.fillStyle =
        tone === 'gold'
          ? 'rgba(242, 187, 88, 0.85)'
          : tone === 'green'
            ? 'rgba(159, 227, 168, 0.85)'
            : 'rgba(230, 210, 180, 0.35)';
      ctx.fillRect(left, boxTop, 3, boxH);
      ctx.beginPath();
      ctx.moveTo(mx - 5.5, boxBottom);
      ctx.lineTo(mx + 5.5, boxBottom);
      ctx.lineTo(mx, boxBottom + 6);
      ctx.closePath();
      ctx.fillStyle = 'rgba(16, 11, 8, 0.84)';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = titleFont;
      ctx.fillStyle = tone === 'muted' ? 'rgba(244, 234, 216, 0.62)' : '#f5ead7';
      ctx.fillText(title, mx, boxTop + 15);
      ctx.font = subFont;
      ctx.fillStyle = toneColor;
      ctx.fillText(sub, mx, boxTop + 32);
      ctx.restore();
    }
  }

  private drawAmbientDust(ctx: CanvasRenderingContext2D): void {
    const t = this.visualTime;
    ctx.save();
    ctx.lineCap = 'round';
    for (const m of this.dustMotes) {
      const alpha = m.alpha * (0.65 + 0.35 * Math.sin(t * 1.3 + m.phase));
      ctx.strokeStyle = `rgba(247, 218, 173, ${Math.max(0, alpha)})`;
      ctx.lineWidth = m.size;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x - m.speed * 0.3, m.y - m.speed * 0.035 - Math.sin(t + m.phase) * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawThreatArrows(ctx: CanvasRenderingContext2D): void {
    const cx = this.cssW / 2;
    const cy = this.cssH / 2;
    const inset = 58;
    const hw = this.cssW / 2 - inset;
    const hh = this.cssH / 2 - inset;
    for (const e of this.enemies) {
      if (!e.alive || e.state !== 'alert') continue;
      const sc = this.worldToScreen(e.x, e.y);
      if (sc.x > 36 && sc.x < this.cssW - 36 && sc.y > 36 && sc.y < this.cssH - 36) continue;
      const dx = sc.x - cx;
      const dy = sc.y - cy;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
      const k = Math.min(hw / Math.max(0.01, Math.abs(dx)), hh / Math.max(0.01, Math.abs(dy)));
      const ax = cx + dx * k;
      const ay = cy + dy * k;
      const ang = Math.atan2(dy, dx);
      const pulse = 0.72 + 0.28 * Math.sin(this.visualTime * 7 + e.id);
      const color = e.type === 'raider' ? '255, 104, 70' : '108, 222, 208';
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = `rgba(16, 11, 8, 0.7)`;
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-8, -12);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-8, 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgb(${color})`;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-5, -8.5);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-5, 8.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawReticleLayer(ctx: CanvasRenderingContext2D): void {
    const mw = this.screenToWorld(this.mouse.x, this.mouse.y);
    let locked = false;
    for (const e of this.enemies) {
      if (e.alive && dist(mw.x, mw.y, e.x, e.y) < 26) {
        locked = true;
        break;
      }
    }
    drawReticle(ctx, this.mouse.x, this.mouse.y, this.visualTime, locked);
  }
}
