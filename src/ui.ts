import type { DustwakeGame } from './game';
import { clamp, formatTime, TAU } from './math';
import type { MapView } from './model';
import type { PromptTone, RunSummary, ToastKind } from './types';
import { ROAD_POINTS, WORLD_H, WORLD_W } from './world';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

const ALERT_TEXT: Record<'hidden' | 'wary' | 'spotted', string> = {
  hidden: 'UNSEEN',
  wary: "THEY'RE WARY",
  spotted: 'SPOTTED',
};

const TOAST_MARK: Record<ToastKind, string> = {
  loot: '+',
  part: '◆',
  danger: '!',
  info: '·',
  good: '✓',
};

export class GameUI {
  private game!: DustwakeGame;

  private overlay = byId<HTMLDivElement>('overlay');
  private menuScreen = byId<HTMLElement>('screen-menu');
  private pauseScreen = byId<HTMLElement>('screen-pause');
  private endScreen = byId<HTMLElement>('screen-end');

  private startBtn = byId<HTMLButtonElement>('start-btn');
  private resumeBtn = byId<HTMLButtonElement>('resume-btn');
  private restartBtn = byId<HTMLButtonElement>('restart-btn');
  private againBtn = byId<HTMLButtonElement>('again-btn');
  private menuBtn = byId<HTMLButtonElement>('menu-btn');
  private pauseBtn = byId<HTMLButtonElement>('pause-btn');
  private muteBtn = byId<HTMLButtonElement>('mute-btn');

  private hud = byId<HTMLDivElement>('hud');
  private alertPill = byId<HTMLDivElement>('alert-pill');
  private alertText = byId<HTMLSpanElement>('alert-text');
  private alertMeter = byId<HTMLElement>('alert-meter-fill');

  private healthRow = byId<HTMLDivElement>('health-row');
  private healthFill = byId<HTMLElement>('health-fill');
  private healthValue = byId<HTMLSpanElement>('health-value');
  private hungerRow = byId<HTMLDivElement>('hunger-row');
  private hungerFill = byId<HTMLElement>('hunger-fill');
  private hungerValue = byId<HTMLSpanElement>('hunger-value');
  private waterRow = byId<HTMLDivElement>('water-row');
  private waterFill = byId<HTMLElement>('water-fill');
  private waterValue = byId<HTMLSpanElement>('water-value');

  private objectivePanel = byId<HTMLDivElement>('objective-panel');
  private objectiveText = byId<HTMLDivElement>('objective-text');
  private objectiveSub = byId<HTMLDivElement>('objective-sub');
  private partPips = Array.from(document.querySelectorAll<HTMLElement>('.part-pip'));

  private weaponCard = byId<HTMLDivElement>('weapon-card');
  private ammoCount = byId<HTMLSpanElement>('ammo-count');
  private chambers = Array.from(document.querySelectorAll<HTMLElement>('.chamber'));

  private quickButtons: Record<'water' | 'food' | 'medkit', HTMLButtonElement> = {
    water: byId<HTMLButtonElement>('use-water'),
    food: byId<HTMLButtonElement>('use-food'),
    medkit: byId<HTMLButtonElement>('use-medkit'),
  };
  private countEls: Record<'water' | 'food' | 'medkit', HTMLElement> = {
    water: byId<HTMLSpanElement>('water-count'),
    food: byId<HTMLSpanElement>('food-count'),
    medkit: byId<HTMLSpanElement>('medkit-count'),
  };

  private prompt = byId<HTMLDivElement>('prompt');
  private promptKey = byId<HTMLSpanElement>('prompt-key');
  private promptTitle = byId<HTMLDivElement>('prompt-title');
  private promptSub = byId<HTMLDivElement>('prompt-sub');
  private promptBar = byId<HTMLDivElement>('prompt-bar');
  private promptFill = byId<HTMLElement>('prompt-fill');

  private toastStack = byId<HTMLDivElement>('toast-stack');
  private stanceChip = byId<HTMLSpanElement>('stance-chip');
  private netChip = byId<HTMLSpanElement>('net-chip');
  private damageVignette = byId<HTMLDivElement>('damage-vignette');
  private netVignette = byId<HTMLDivElement>('net-vignette');
  private survivedLabel = byId<HTMLSpanElement>('survived-label');
  private minimap = byId<HTMLCanvasElement>('minimap');

  private endKicker = byId<HTMLSpanElement>('end-kicker');
  private endTitle = byId<HTMLHeadingElement>('end-title');
  private endSub = byId<HTMLParagraphElement>('end-sub');
  private endStats = byId<HTMLDivElement>('end-stats');

  private lastObjective = '';
  private lastPromptSig = '';
  private lastAlertSig = '';
  private lastStance = '';
  private lastTime = '';

  constructor() {
    this.toastStack.setAttribute('aria-live', 'polite');
  }

  bind(game: DustwakeGame): void {
    this.game = game;
    const click = (el: HTMLElement, fn: () => void): void => {
      el.addEventListener('click', () => {
        game.audio.unlock();
        fn();
        el.blur();
      });
    };
    click(this.startBtn, () => game.startRun());
    click(this.againBtn, () => game.startRun());
    click(this.restartBtn, () => game.startRun());
    click(this.resumeBtn, () => game.resume());
    click(this.menuBtn, () => game.toMenu());
    click(this.pauseBtn, () => game.pause());
    click(this.muteBtn, () => game.toggleMute());
    click(this.quickButtons.water, () => game.useItem('water'));
    click(this.quickButtons.food, () => game.useItem('food'));
    click(this.quickButtons.medkit, () => game.useItem('medkit'));
  }

  /* ---------------------------- screens ---------------------------- */

  private hideScreens(): void {
    this.menuScreen.classList.add('is-hidden');
    this.pauseScreen.classList.add('is-hidden');
    this.endScreen.classList.add('is-hidden');
  }

  showMenu(): void {
    this.overlay.classList.remove('is-hidden');
    this.hideScreens();
    this.menuScreen.classList.remove('is-hidden');
    window.setTimeout(() => {
      if (this.game?.phase === 'menu') this.startBtn.focus({ preventScroll: true });
    }, 80);
  }

  hideOverlay(): void {
    this.overlay.classList.add('is-hidden');
    this.hideScreens();
  }

  showPause(): void {
    this.overlay.classList.remove('is-hidden');
    this.hideScreens();
    this.pauseScreen.classList.remove('is-hidden');
    window.setTimeout(() => {
      if (this.game?.phase === 'paused') this.resumeBtn.focus({ preventScroll: true });
    }, 60);
  }

  showEnd(summary: RunSummary): void {
    this.overlay.classList.remove('is-hidden');
    this.hideScreens();
    this.endScreen.classList.remove('is-hidden');

    let kicker = 'Run over';
    let title = 'You became dust.';
    let sub = 'The wastes keep what they kill.';
    if (summary.won) {
      kicker = 'Extraction complete';
      title = 'You made it out.';
      sub = `The chopper lifts you over the dunes at ${formatTime(summary.time)}. The wastes keep the rest.`;
    } else if (summary.cause === 'Dehydration') {
      title = 'The thirst took you.';
      sub = 'Your canteen ran dry. The desert does not negotiate.';
    } else if (summary.cause === 'Starvation') {
      title = 'Hunger hollowed you out.';
      sub = 'You needed rations before the last fight.';
    } else if (summary.cause === 'Raiders') {
      title = 'The Raiders got you.';
      sub = 'They saw you first. Break line of sight next time.';
    } else if (summary.cause === 'Nets') {
      title = 'The Nets took you.';
      sub = 'Weighted nets, then the pack. Do not stand still.';
    }
    this.endKicker.textContent = kicker;
    this.endTitle.textContent = title;
    this.endSub.textContent = sub;
    this.againBtn.textContent = summary.won ? 'Scavenge again' : 'Run it back';

    const stats: [string, string][] = summary.won
      ? [
          ['Run time', formatTime(summary.time)],
          ['Caches looted', String(summary.scavenged)],
          ['Enemies dropped', String(summary.kills)],
          ['Rounds fired', String(summary.shots)],
          ['Times spotted', String(summary.spotted)],
        ]
      : [
          ['Time survived', formatTime(summary.time)],
          ['Caches looted', String(summary.scavenged)],
          ['Enemies dropped', String(summary.kills)],
          ['Rounds fired', String(summary.shots)],
          ['Signal parts', `${summary.parts}/3`],
        ];
    this.endStats.replaceChildren(
      ...stats.map(([label, value]) => {
        const cell = document.createElement('div');
        cell.className = 'end-stat';
        const l = document.createElement('span');
        l.className = 'stat-label';
        l.textContent = label;
        const v = document.createElement('strong');
        v.className = 'stat-value';
        v.textContent = value;
        cell.append(l, v);
        return cell;
      }),
    );

    window.setTimeout(() => {
      if (this.game?.phase === 'dead' || this.game?.phase === 'won') {
        this.againBtn.focus({ preventScroll: true });
      }
    }, 70);
  }

  showHud(): void {
    this.hud.classList.remove('is-off');
    this.hud.setAttribute('aria-hidden', 'false');
  }

  hideHud(): void {
    this.hud.classList.add('is-off');
    this.hud.setAttribute('aria-hidden', 'true');
  }

  setMuted(muted: boolean): void {
    this.muteBtn.classList.toggle('is-muted', muted);
    this.muteBtn.title = muted ? 'Unmute sound (M)' : 'Mute sound (M)';
    this.muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  }

  /* ----------------------------- HUD ------------------------------- */

  private setVital(
    row: HTMLElement,
    fill: HTMLElement,
    valueEl: HTMLElement,
    value: number,
    lowAt: number,
  ): void {
    const v = clamp(value, 0, 100);
    fill.style.width = `${v.toFixed(1)}%`;
    const shown = v <= 0 ? 0 : Math.ceil(v);
    setText(valueEl, String(shown));
    row.classList.toggle('is-low', v < lowAt);
    row.classList.toggle('is-critical', v < 10);
  }

  updateVitals(health: number, hunger: number, water: number): void {
    this.setVital(this.healthRow, this.healthFill, this.healthValue, health, 30);
    this.setVital(this.hungerRow, this.hungerFill, this.hungerValue, hunger, 22);
    this.setVital(this.waterRow, this.waterFill, this.waterValue, water, 22);
  }

  updateSupplies(items: { water: number; food: number; medkit: number }, ammo: number): void {
    setText(this.countEls.water, String(items.water));
    setText(this.countEls.food, String(items.food));
    setText(this.countEls.medkit, String(items.medkit));
    this.quickButtons.water.classList.toggle('is-empty', items.water <= 0);
    this.quickButtons.food.classList.toggle('is-empty', items.food <= 0);
    this.quickButtons.medkit.classList.toggle('is-empty', items.medkit <= 0);

    setText(this.ammoCount, String(ammo));
    this.chambers.forEach((ch, i) => ch.classList.toggle('is-loaded', i < ammo));
    this.weaponCard.classList.toggle('is-empty', ammo <= 0);
  }

  updateStatus(stance: string, netted: number): void {
    if (stance !== this.lastStance) {
      this.lastStance = stance;
      this.stanceChip.textContent = stance;
      this.stanceChip.classList.toggle('is-active', stance !== 'Standing');
    }
    const pinned = netted > 0;
    this.netChip.classList.toggle('is-hidden', !pinned);
    if (pinned) this.netChip.textContent = `Netted ${netted.toFixed(1)}s`;
  }

  updateTime(seconds: number): void {
    const text = formatTime(seconds);
    if (text !== this.lastTime) {
      this.lastTime = text;
      this.survivedLabel.textContent = text;
    }
  }

  updateAlert(state: 'hidden' | 'wary' | 'spotted', value: number): void {
    const rounded = Math.round(clamp(value, 0, 1) * 20) / 20;
    const sig = `${state}|${rounded}`;
    if (sig === this.lastAlertSig) return;
    this.lastAlertSig = sig;
    this.alertPill.classList.remove('state-hidden', 'state-wary', 'state-spotted');
    this.alertPill.classList.add(`state-${state}`);
    this.alertText.textContent = ALERT_TEXT[state];
    this.alertMeter.style.width = `${state === 'hidden' ? 0 : Math.max(6, rounded * 100)}%`;
  }

  setObjective(text: string, sub: string, parts: number, complete: boolean): void {
    const sig = `${text}|${sub}|${parts}|${complete}`;
    if (sig === this.lastObjective) return;
    this.lastObjective = sig;
    setText(this.objectiveText, text);
    setText(this.objectiveSub, sub);
    this.objectivePanel.classList.toggle('is-complete', complete);
    this.partPips.forEach((pip, i) => pip.classList.toggle('is-filled', i < parts));
  }

  updatePrompt(prompt: { key: string; title: string; sub: string; progress: number; tone: PromptTone; showBar: boolean } | null): void {
    const sig = prompt
      ? `${prompt.key}|${prompt.title}|${prompt.sub}|${Math.round(prompt.progress * 100)}|${prompt.tone}|${prompt.showBar}`
      : 'none';
    if (sig === this.lastPromptSig) return;
    this.lastPromptSig = sig;
    if (!prompt) {
      this.prompt.classList.add('is-hidden');
      return;
    }
    this.prompt.classList.remove('is-hidden', 'tone-gold', 'tone-green', 'tone-muted');
    this.prompt.classList.add(`tone-${prompt.tone}`);
    this.prompt.classList.toggle('is-active', prompt.showBar);
    this.promptKey.textContent = prompt.key;
    this.promptTitle.textContent = prompt.title;
    this.promptSub.textContent = prompt.sub;
    this.promptBar.classList.toggle('is-hidden', !prompt.showBar);
    this.promptFill.style.width = `${clamp(prompt.progress * 100, 0, 100).toFixed(1)}%`;
  }

  setFx(hurtFlash: number, health: number, netted: number, time: number): void {
    const low = health < 30 ? 0.18 + 0.06 * Math.sin(time * 5) + ((30 - health) / 60) * 0.3 : 0;
    const damage = clamp(Math.max(hurtFlash * 0.9, low), 0, 0.9);
    this.damageVignette.style.opacity = damage > 0.015 ? damage.toFixed(2) : '0';
    const net = netted > 0 ? 0.34 + 0.1 * Math.sin(time * 6) : 0;
    this.netVignette.style.opacity = net > 0 ? net.toFixed(2) : '0';
  }

  pulseSlot(kind: 'water' | 'food' | 'medkit'): void {
    const el = this.quickButtons[kind];
    el.classList.remove('is-used');
    // Force a reflow so the animation restarts on rapid presses.
    void el.offsetWidth;
    el.classList.add('is-used');
    window.setTimeout(() => el.classList.remove('is-used'), 320);
  }

  /* ---------------------------- toasts ----------------------------- */

  toast(text: string, kind: ToastKind = 'info', duration = 3000): void {
    while (this.toastStack.children.length >= 4) {
      this.toastStack.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    const mark = document.createElement('span');
    mark.className = 'toast-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = TOAST_MARK[kind];
    const body = document.createElement('span');
    body.className = 'toast-text';
    body.textContent = text;
    el.append(mark, body);
    this.toastStack.append(el);

    const ms = Math.max(1300, duration);
    window.setTimeout(() => {
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 280);
    }, ms);
  }

  clearToasts(): void {
    this.toastStack.replaceChildren();
  }

  /* ---------------------------- minimap ---------------------------- */

  drawMinimap(view: MapView): void {
    const ctx = this.minimap.getContext('2d');
    if (!ctx) return;
    const w = this.minimap.width;
    const h = this.minimap.height;
    ctx.clearRect(0, 0, w, h);

    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#1c150f');
    bg.addColorStop(1, '#100c08');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Dune hints.
    ctx.save();
    for (const [ex, ey, rx, ry] of [
      [0.24, 0.7, 0.2, 0.08],
      [0.68, 0.35, 0.22, 0.07],
      [0.52, 0.82, 0.18, 0.06],
      [0.84, 0.76, 0.12, 0.06],
    ] as [number, number, number, number][]) {
      ctx.fillStyle = 'rgba(205, 160, 103, 0.055)';
      ctx.beginPath();
      ctx.ellipse(ex * w, ey * h, rx * w, ry * h, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    const pad = 14;
    const s = Math.min((w - pad * 2) / WORLD_W, (h - pad * 2) / WORLD_H);
    const ox = (w - WORLD_W * s) / 2;
    const oy = (h - WORLD_H * s) / 2;
    const mx = (x: number): number => ox + x * s;
    const my = (y: number): number => oy + y * s;

    // Grid.
    ctx.strokeStyle = 'rgba(231, 203, 164, 0.07)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(pad + ((w - pad * 2) * i) / 5, pad);
      ctx.lineTo(pad + ((w - pad * 2) * i) / 5, h - pad);
      ctx.stroke();
    }
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(pad, pad + ((h - pad * 2) * i) / 4);
      ctx.lineTo(w - pad, pad + ((h - pad * 2) * i) / 4);
      ctx.stroke();
    }

    // Faded road.
    ctx.save();
    ctx.strokeStyle = 'rgba(213, 182, 137, 0.32)';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ROAD_POINTS.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(mx(pt.x), my(pt.y));
      else ctx.lineTo(mx(pt.x), my(pt.y));
    });
    ctx.stroke();
    ctx.restore();

    // Frame corners.
    ctx.strokeStyle = 'rgba(242, 187, 88, 0.5)';
    ctx.lineWidth = 2;
    const c = 13;
    for (const [cx, cy, dx, dy] of [
      [pad, pad, 1, 1],
      [w - pad, pad, -1, 1],
      [pad, h - pad, 1, -1],
      [w - pad, h - pad, -1, -1],
    ] as [number, number, number, number][]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * c, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * c);
      ctx.stroke();
    }

    const t = performance.now() / 1000;
    const diamond = (x: number, y: number, r: number, fill: string, stroke: string): void => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(14, 10, 7, 0.85)';
      ctx.fillRect(-r - 2.2, -r - 2.2, (r + 2.2) * 2, (r + 2.2) * 2);
      ctx.fillStyle = fill;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    };

    // Sites.
    for (const site of view.sites) {
      const x = mx(site.x);
      const y = my(site.y);
      if (site.kind === 'beacon') {
        if (view.hasParts) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
          ctx.strokeStyle = `rgba(159, 227, 168, ${0.25 + 0.45 * pulse})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(x, y, 10 + pulse * 7, 0, TAU);
          ctx.stroke();
          diamond(x, y, 6.2, '#9fe3a8', 'rgba(14, 25, 17, 0.95)');
        } else {
          ctx.fillStyle = 'rgba(244, 234, 216, 0.25)';
          ctx.fillRect(x - 3, y - 3, 6, 6);
          ctx.strokeStyle = 'rgba(244, 234, 216, 0.28)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x - 5.5, y - 5.5, 11, 11);
        }
      } else if (site.hasPart) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.4 + site.x * 0.01);
        ctx.strokeStyle = `rgba(242, 187, 88, ${0.32 + 0.4 * pulse})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(x, y, 8.5 + pulse * 5, 0, TAU);
        ctx.stroke();
        diamond(x, y, 5.6, '#f2bb58', 'rgba(40, 27, 15, 0.95)');
      } else if (!site.depleted) {
        ctx.fillStyle = 'rgba(18, 13, 9, 0.8)';
        ctx.beginPath();
        ctx.arc(x, y, 5.4, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(244, 222, 183, 0.86)';
        ctx.beginPath();
        ctx.arc(x, y, 2.9, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(210, 190, 160, 0.26)';
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, TAU);
        ctx.fill();
      }
    }

    // Enemies: alerted ones always show. Wary ones show only when close.
    for (const e of view.enemies) {
      const x = mx(e.x);
      const y = my(e.y);
      const ed = Math.hypot(e.x - view.playerX, e.y - view.playerY);
      if (e.state === 'alert') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 8 + e.x * 0.03);
        ctx.strokeStyle = e.type === 'raider' ? `rgba(255, 104, 70, ${0.35 + 0.35 * pulse})` : `rgba(108, 222, 208, ${0.35 + 0.35 * pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 6 + pulse * 4, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = e.type === 'raider' ? '#ff6b47' : '#6fe0d2';
        ctx.beginPath();
        ctx.arc(x, y, 4.6, 0, TAU);
        ctx.fill();
      } else if (
        ed < 1050 &&
        (e.awareness > 0.2 || e.state === 'suspicious' || e.state === 'investigate' || e.state === 'search')
      ) {
        ctx.fillStyle = e.type === 'net' ? 'rgba(128, 225, 211, 0.75)' : 'rgba(255, 188, 102, 0.78)';
        ctx.beginPath();
        ctx.arc(x, y, 2.8, 0, TAU);
        ctx.fill();
      }
    }

    // Player arrow.
    const px = mx(view.playerX);
    const py = my(view.playerY);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(view.playerAngle);
    ctx.fillStyle = 'rgba(14, 10, 7, 0.85)';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-8, -9);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f7ecd9';
    ctx.beginPath();
    ctx.moveTo(10.5, 0);
    ctx.lineTo(-5.5, -6.2);
    ctx.lineTo(-1.5, 0);
    ctx.lineTo(-5.5, 6.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
