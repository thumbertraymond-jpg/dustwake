import { TAU, clamp, lerp } from './math';
import type { EnemyCreature, FloatText, NetProjectile, Particle, Pickup, PlayerState } from './model';

type Ctx = CanvasRenderingContext2D;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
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

function fillRR(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string): void {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function fillCircle(ctx: Ctx, x: number, y: number, r: number, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function fillEllipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot: number, fill: string): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeLine(
  ctx: Ctx,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/* ------------------------------------------------------------------ */
/*  Player                                                             */
/* ------------------------------------------------------------------ */

export function drawPlayer(ctx: Ctx, p: PlayerState, time: number): void {
  const crouchScale = p.crouching ? 0.86 : 1;
  const bob = p.moving ? Math.sin(p.gait * 2) * 1.1 : Math.sin(time * 2.1) * 0.45;

  // Ground shadow.
  ctx.save();
  ctx.translate(p.x + 4, p.y + 7);
  ctx.rotate(p.angle);
  ctx.fillStyle = 'rgba(20, 11, 5, 0.32)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 19 * crouchScale, 13 * crouchScale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(p.x, p.y + bob);
  ctx.rotate(p.angle);
  ctx.scale(crouchScale, crouchScale);

  const step = p.moving ? Math.sin(p.gait) * 6.2 : 0;
  // Legs.
  fillRR(ctx, -10 + step, -8.5, 13, 6.2, 3.1, '#3b2d24');
  fillRR(ctx, -10 - step, 2.3, 13, 6.2, 3.1, '#3b2d24');
  fillRR(ctx, 1 + step, -8.2, 5.5, 5.8, 2.6, '#261c16');
  fillRR(ctx, 1 - step, 2.4, 5.5, 5.8, 2.6, '#261c16');

  // Backpack and bedroll.
  fillRR(ctx, -18, -11.5, 13, 23, 4.5, '#5e422b');
  fillRR(ctx, -19.5, -9.5, 5, 19, 2.4, '#3e7580');
  ctx.strokeStyle = 'rgba(32, 21, 13, 0.65)';
  ctx.lineWidth = 1.4;
  rr(ctx, -18, -11.5, 13, 23, 4.5);
  ctx.stroke();
  fillRR(ctx, -18, -2, 13, 3.6, 1.5, 'rgba(37, 25, 17, 0.55)');

  // Off arm (left side when facing forward).
  strokeLine(ctx, 1, -9, 8, -14.5, 5.2, '#b3875d');
  fillCircle(ctx, 8.6, -14.8, 2.7, '#d3a376');

  // Torso.
  ctx.beginPath();
  ctx.ellipse(0, 0, 11.5, 12.5, 0, 0, TAU);
  ctx.fillStyle = '#aa7c4d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(48, 31, 19, 0.8)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Sunlit shoulder / collar.
  ctx.beginPath();
  ctx.ellipse(-2.5, -5, 7.5, 5.4, -0.4, 0, TAU);
  ctx.fillStyle = 'rgba(236, 192, 132, 0.34)';
  ctx.fill();
  // Bandolier strap.
  strokeLine(ctx, -6.5, -7, 6, 7.5, 2.6, '#3b291b');
  // Canteen on the belt.
  fillCircle(ctx, -1, 10.5, 3.4, '#3c7776');

  // Weapon arm and weapon.
  const swingT = p.swingAnim > 0 ? 1 - p.swingAnim / 0.26 : 0;
  let handX = 15.5;
  let handY = -2.4;
  if (p.swingAnim > 0) {
    const a = lerp(-1.25, 1.1, clamp(swingT, 0, 1));
    handX = 5 + Math.cos(a) * 15.5;
    handY = Math.sin(a) * 15.5;
  }
  const recoil = p.fireAnim > 0 ? (p.fireAnim / 0.18) * 2.8 : 0;
  handX -= recoil;
  strokeLine(ctx, 2.5, -7.5, handX, handY, 5.4, '#bd9064');

  if (p.swingAnim > 0) {
    // Machete in mid-swing.
    const a = Math.atan2(handY - -7.5, handX - 2.5) * 0.25 + lerp(-1.25, 1.1, clamp(swingT, 0, 1)) * 0.75;
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(a);
    fillRR(ctx, -2, -2.2, 9, 4.4, 1.5, '#3c2b1e');
    ctx.beginPath();
    ctx.moveTo(7, -2.6);
    ctx.lineTo(31, -3.6);
    ctx.quadraticCurveTo(36, 0, 31, 3.8);
    ctx.lineTo(7, 2.4);
    ctx.closePath();
    ctx.fillStyle = '#d9d3c5';
    ctx.fill();
    ctx.strokeStyle = 'rgba(48, 42, 35, 0.7)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    strokeLine(ctx, 11, -1.8, 29, -2.5, 1, 'rgba(255, 255, 255, 0.65)');
    ctx.restore();
  } else {
    // Salvaged revolver.
    fillCircle(ctx, handX, handY, 3.4, '#d3a376');
    ctx.save();
    ctx.translate(handX, handY);
    fillRR(ctx, -2.5, -3.1, 13.5, 5.6, 1.8, '#34312e');
    fillRR(ctx, 9.5, -2.2, 10, 3.1, 1.2, '#4a4640');
    fillRR(ctx, 1, 1.8, 5.4, 6, 1.7, '#5d4229');
    fillCircle(ctx, 4.2, 0.2, 2.9, '#69645c');
    fillCircle(ctx, 3.4, -0.6, 1.2, 'rgba(245, 231, 205, 0.5)');
    ctx.restore();
  }

  // Scarf tails trailing behind the neck.
  const flutter = Math.sin(time * 6.5 + p.gait) * 2.2;
  ctx.fillStyle = '#b34833';
  ctx.beginPath();
  ctx.moveTo(-2, -6.5);
  ctx.quadraticCurveTo(-12, -11 + flutter, -21, -8 + flutter * 1.4);
  ctx.quadraticCurveTo(-14, -4.5, -4, -1.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(84, 30, 21, 0.45)';
  ctx.beginPath();
  ctx.moveTo(-4, -3.2);
  ctx.quadraticCurveTo(-12, -5 + flutter, -19, -3.5 + flutter);
  ctx.quadraticCurveTo(-12, -0.8, -4, -1.5);
  ctx.closePath();
  ctx.fill();

  // Head with wrapped scarf and goggles.
  ctx.beginPath();
  ctx.arc(4.2, 0, 7.1, 0, TAU);
  ctx.fillStyle = '#d9ab7d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(58, 36, 21, 0.7)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  // Face wrap.
  ctx.beginPath();
  ctx.arc(4.2, 0, 7.1, 0.6, 2.55);
  ctx.strokeStyle = '#87563b';
  ctx.lineWidth = 4.2;
  ctx.stroke();
  // Goggles.
  fillCircle(ctx, 8, -2.9, 2.8, '#273336');
  fillCircle(ctx, 8, 2.9, 2.8, '#273336');
  fillCircle(ctx, 8.8, -3.5, 0.95, 'rgba(123, 207, 198, 0.9)');
  fillCircle(ctx, 8.8, 2.3, 0.95, 'rgba(123, 207, 198, 0.9)');
  strokeLine(ctx, 8, -1, 8, 1, 1.3, '#273336');
  // Head wrap band.
  ctx.beginPath();
  ctx.arc(4.2, 0, 6.9, 2.55, 3.75);
  ctx.strokeStyle = '#7b4a33';
  ctx.lineWidth = 3.2;
  ctx.stroke();

  ctx.restore();

  // Net overlay.
  if (p.netted > 0) {
    drawNetOverlay(ctx, p.x, p.y, time);
  }
}

function drawNetOverlay(ctx: Ctx, x: number, y: number, time: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(time * 2.8) * 0.08);
  ctx.strokeStyle = 'rgba(213, 230, 211, 0.62)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 5, Math.sin(a) * 5);
    ctx.lineTo(Math.cos(a + 0.12) * 25, Math.sin(a + 0.12) * 25);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(122, 191, 180, 0.62)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 25, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, TAU);
  ctx.stroke();
  fillCircle(ctx, 0, 0, 4.5, 'rgba(42, 37, 30, 0.65)');
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/*  Enemies                                                            */
/* ------------------------------------------------------------------ */

export function drawEnemy(ctx: Ctx, e: EnemyCreature, time: number): void {
  if (!e.alive) {
    const alpha = clamp(e.deathTimer / 0.9, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(e.x, e.y);
    ctx.rotate(e.angle + 1.05);
    fillEllipse(ctx, 4, 6, 22, 13, 0, 'rgba(20, 11, 5, 0.27)');
    fillEllipse(ctx, 0, 0, 15, 10, 0, e.type === 'raider' ? 'rgba(83, 48, 35, 0.9)' : 'rgba(40, 88, 90, 0.9)');
    fillCircle(ctx, 11, -2, 6.2, e.type === 'raider' ? 'rgba(94, 80, 67, 0.95)' : 'rgba(53, 94, 96, 0.95)');
    fillCircle(ctx, -12, -8, 3.8, 'rgba(109, 86, 58, 0.85)');
    ctx.restore();
    return;
  }

  // Shadow.
  ctx.save();
  ctx.translate(e.x + 4, e.y + 7);
  ctx.rotate(e.angle);
  ctx.fillStyle = 'rgba(20, 11, 5, 0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 0, e.type === 'raider' ? 18 : 16, e.type === 'raider' ? 13 : 12, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.angle);
  const step = e.moving ? Math.sin(e.gait) * 5.6 : 0;

  if (e.type === 'raider') {
    // Legs.
    fillRR(ctx, -9 + step, -8, 12, 6, 3, '#33261f');
    fillRR(ctx, -9 - step, 2, 12, 6, 3, '#33261f');
    fillRR(ctx, 1 + step, -7.8, 5.2, 5.6, 2.5, '#1d1511');
    fillRR(ctx, 1 - step, 2.2, 5.2, 5.6, 2.5, '#1d1511');

    // Red scarf tails.
    const flutter = Math.sin(time * 7 + e.id * 1.7 + e.gait) * 2.4;
    ctx.fillStyle = '#a93827';
    ctx.beginPath();
    ctx.moveTo(-2, -7);
    ctx.quadraticCurveTo(-12, -12 + flutter, -21, -8 + flutter);
    ctx.quadraticCurveTo(-12, -4, -4, -2);
    ctx.closePath();
    ctx.fill();

    // Torso.
    ctx.beginPath();
    ctx.ellipse(0, 0, 11.3, 12.6, 0, 0, TAU);
    ctx.fillStyle = '#64392b';
    ctx.fill();
    ctx.strokeStyle = 'rgba(29, 18, 12, 0.8)';
    ctx.lineWidth = 1.7;
    ctx.stroke();
    // Armor plate on the shoulder.
    ctx.beginPath();
    ctx.ellipse(-1.5, -9, 8.2, 5, 0.1, 0, TAU);
    ctx.fillStyle = '#96593d';
    ctx.fill();
    ctx.strokeStyle = 'rgba(38, 24, 16, 0.75)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    fillCircle(ctx, -4, -10.4, 1.2, '#c6b59a');
    fillCircle(ctx, 0.5, -10.8, 1.2, '#c6b59a');
    // Chest strap and scrap belt.
    strokeLine(ctx, -6, 4, 6, -4, 2.4, '#2e2119');
    fillCircle(ctx, 4.8, 3.4, 1.8, '#b59a6e');

    // Weapon arm with a pipe.
    const raise = e.windupType === 'melee' ? -0.35 : 0;
    const handX = 15.5;
    const handY = -2.6 + raise * 6;
    strokeLine(ctx, 2.5, -7.5, handX, handY, 5.4, '#9b6645');
    fillCircle(ctx, handX, handY, 3.2, '#bf8a60');
    ctx.save();
    ctx.translate(handX, handY);
    fillRR(ctx, -1, -2.4, 9, 5.2, 2, '#573f2c');
    fillRR(ctx, 7, -2, 23, 4, 1.8, '#5f5c58');
    fillRR(ctx, 27, -3.2, 6, 6.2, 2, '#8d8982');
    fillCircle(ctx, 11, 0, 1.6, '#a9a39a');
    ctx.restore();

    // Head: welded helmet and mask.
    ctx.beginPath();
    ctx.arc(3.8, 0, 7.3, 0, TAU);
    ctx.fillStyle = '#3d3732';
    ctx.fill();
    ctx.strokeStyle = 'rgba(18, 13, 10, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Horn plates.
    ctx.fillStyle = '#8b8174';
    ctx.beginPath();
    ctx.moveTo(-1, -6.6);
    ctx.lineTo(-6, -12.5);
    ctx.lineTo(2, -8.4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-1, 6.6);
    ctx.lineTo(-6, 12.5);
    ctx.lineTo(2, 8.4);
    ctx.closePath();
    ctx.fill();
    // Glowing eye lenses.
    fillCircle(ctx, 7.4, -2.9, 2.5, '#ff6b47');
    fillCircle(ctx, 7.4, 2.9, 2.5, '#ff6b47');
    fillCircle(ctx, 8, -3.4, 0.9, '#ffe3c2');
    fillCircle(ctx, 8, 2.4, 0.9, '#ffe3c2');
    fillEllipse(ctx, 8.4, 0, 2.2, 3.4, 0, 'rgba(28, 22, 18, 0.8)');
  } else {
    // Net hunter: hooded, cloaked, carrying a coil of rope.
    const stepN = e.moving ? Math.sin(e.gait) * 4.6 : 0;
    fillRR(ctx, -7 + stepN, -7, 10, 5, 2.5, '#1e3d3f');
    fillRR(ctx, -7 - stepN, 2, 10, 5, 2.5, '#1e3d3f');

    // Cloak tail.
    const flutter = Math.sin(time * 6 + e.id * 1.3 + e.gait) * 2.6;
    ctx.fillStyle = '#255759';
    ctx.beginPath();
    ctx.moveTo(-4, -9);
    ctx.quadraticCurveTo(-16, -10 + flutter, -23, -4 + flutter);
    ctx.quadraticCurveTo(-16, 1 + flutter * 0.5, -21, 7 + flutter);
    ctx.quadraticCurveTo(-11, 10, -3, 9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(12, 34, 36, 0.5)';
    ctx.beginPath();
    ctx.moveTo(-5, 2);
    ctx.quadraticCurveTo(-14, 6 + flutter, -19, 8 + flutter);
    ctx.quadraticCurveTo(-11, 9.5, -4, 8);
    ctx.closePath();
    ctx.fill();

    // Torso.
    ctx.beginPath();
    ctx.ellipse(0, 0, 10.8, 12, 0, 0, TAU);
    ctx.fillStyle = '#2e6c6e';
    ctx.fill();
    ctx.strokeStyle = 'rgba(10, 29, 30, 0.85)';
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-2, -5, 6.5, 6.4, -0.3, 0, TAU);
    ctx.fillStyle = 'rgba(94, 183, 174, 0.24)';
    ctx.fill();

    // Coil of rope and net weights on the back.
    fillCircle(ctx, -10, 0, 8.2, '#4c3d2c');
    ctx.strokeStyle = '#d2bd8e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-10, 0, 6.6, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-10, 0, 3.6, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-15.6, -4.2);
    ctx.lineTo(-4.4, 4.2);
    ctx.moveTo(-4.4, -4.2);
    ctx.lineTo(-15.6, 4.2);
    ctx.stroke();
    fillCircle(ctx, -10, -8.6, 2.3, '#8c8578');
    fillCircle(ctx, -10, 8.6, 2.3, '#8c8578');

    // Throwing arm.
    const windup = e.windupType === 'throw';
    const handX = windup ? 10.5 : 15.5;
    const handY = windup ? -10.5 : -2.6;
    strokeLine(ctx, 2.5, -7.5, handX, handY, 5, '#377d7d');
    fillCircle(ctx, handX, handY, 3.1, '#cdbfa2');
    if (windup) {
      // Bunched net in the raised hand.
      ctx.save();
      ctx.translate(handX, handY);
      ctx.rotate(-0.5);
      ctx.strokeStyle = '#e2d4b0';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-5, -5);
      ctx.lineTo(5, 5);
      ctx.moveTo(5, -5);
      ctx.lineTo(-5, 5);
      ctx.stroke();
      fillCircle(ctx, -5, 5, 2.4, '#7c766a');
      ctx.restore();
    } else {
      // Hand-held net bundle.
      ctx.strokeStyle = '#cdbb92';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(handX + 3, handY + 1, 4.2, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(handX + 1, handY - 1);
      ctx.lineTo(handX + 5, handY + 3);
      ctx.stroke();
    }

    // Hood and pale mask.
    ctx.beginPath();
    ctx.arc(3.6, 0, 7.4, 0, TAU);
    ctx.fillStyle = '#255b5d';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 24, 25, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(4.2, 0, 6.4, 2.35, 3.93);
    ctx.strokeStyle = 'rgba(112, 204, 192, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Mask.
    ctx.beginPath();
    ctx.ellipse(7.1, 0, 3.7, 5.2, 0, 0, TAU);
    ctx.fillStyle = '#d8ccb4';
    ctx.fill();
    fillEllipse(ctx, 8.1, -2, 1.15, 1.7, 0.2, '#1a2627');
    fillEllipse(ctx, 8.1, 2, 1.15, 1.7, -0.2, '#1a2627');
    strokeLine(ctx, 7.6, 0, 9.2, 0, 1, 'rgba(48, 46, 40, 0.55)');
  }

  // Outline chat: impact flash.
  if (e.hitFlash > 0) {
    ctx.globalAlpha = clamp(e.hitFlash / 0.18, 0, 1) * 0.35;
    fillCircle(ctx, 0, 0, 20, '#ffe8cf');
    ctx.globalAlpha = 1;
  }

  ctx.restore();

  // Overhead awareness UI.
  if (e.state === 'alert') {
    const bob = Math.sin(time * 9 + e.id * 1.4) * 1.5;
    ctx.save();
    ctx.font = '800 25px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(18, 10, 6, 0.85)';
    ctx.strokeText('!', e.x, e.y - e.r - 22 + bob);
    ctx.fillStyle = '#ff6a48';
    ctx.fillText('!', e.x, e.y - e.r - 22 + bob);
    ctx.restore();
  } else {
    const show = e.awareness > 0.06 || e.state === 'suspicious' || e.state === 'investigate' || e.state === 'search';
    if (show) {
      const value = clamp(Math.max(e.awareness, e.state === 'search' ? 0.3 : 0), 0, 1);
      const w = 30;
      const bx = e.x - w / 2;
      const by = e.y - e.r - 16;
      ctx.fillStyle = 'rgba(16, 11, 8, 0.78)';
      ctx.fillRect(bx - 1.5, by - 1.5, w + 3, 6);
      ctx.fillStyle = e.type === 'net' ? '#63d3c5' : '#f1b052';
      ctx.fillRect(bx, by, w * value, 3);
      ctx.save();
      ctx.font = '800 15px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(16, 11, 8, 0.8)';
      ctx.strokeText('?', e.x, by - 10);
      ctx.fillStyle = e.type === 'net' ? '#8fe6da' : '#ffd17d';
      ctx.fillText('?', e.x, by - 10);
      ctx.restore();
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Pickups, projectiles, particles, effects                           */
/* ------------------------------------------------------------------ */

export function drawPickup(ctx: Ctx, pickup: Pickup, time: number): void {
  const bob = Math.sin(time * 3.2 + pickup.seed) * 2;
  const x = pickup.x;
  const y = pickup.y + bob;
  // Glow ring on the ground.
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.4 + pickup.seed);
  ctx.save();
  ctx.strokeStyle =
    pickup.kind === 'ammo'
      ? `rgba(242, 190, 92, ${0.28 + pulse * 0.22})`
      : pickup.kind === 'water'
        ? `rgba(105, 209, 199, ${0.24 + pulse * 0.2})`
        : pickup.kind === 'medkit'
          ? `rgba(238, 214, 184, ${0.24 + pulse * 0.2})`
          : `rgba(242, 190, 92, ${0.24 + pulse * 0.2})`;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(pickup.x + 2, pickup.y + 6, 18 + pulse * 2, 8 + pulse, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(x, y);
  fillEllipse(ctx, 4, 9, 13, 6, 0, 'rgba(20, 11, 5, 0.3)');
  if (pickup.kind === 'water') {
    fillRR(ctx, -7, -9, 14, 20, 4.5, '#2f8a88');
    fillRR(ctx, -4, -13, 8, 5, 2, '#3a4b49');
    fillRR(ctx, -7, -3, 14, 4.5, 1.5, 'rgba(230, 213, 179, 0.85)');
    fillRR(ctx, -5.5, -8, 3.2, 16, 1.6, 'rgba(175, 232, 222, 0.36)');
    fillCircle(ctx, 0, 0.5, 2.3, 'rgba(232, 216, 184, 0.9)');
  } else if (pickup.kind === 'food') {
    fillRR(ctx, -8, -8, 16, 18, 3.5, '#8d6a3d');
    fillRR(ctx, -8, -8, 16, 4, 2, '#c6a56d');
    fillRR(ctx, -8, 2, 16, 5.5, 1.5, '#a44735');
    fillRR(ctx, -4, 4.2, 8, 2, 1, 'rgba(240, 219, 178, 0.6)');
    ctx.strokeStyle = 'rgba(47, 32, 17, 0.55)';
    ctx.lineWidth = 1.4;
    rr(ctx, -8, -8, 16, 18, 3.5);
    ctx.stroke();
  } else if (pickup.kind === 'medkit') {
    fillRR(ctx, -10, -8, 20, 17, 4, '#d9ceb8');
    fillRR(ctx, -4, -11, 8, 4.5, 1.8, '#6c6255');
    fillRR(ctx, -2, -4.5, 4, 11, 1, '#b23f30');
    fillRR(ctx, -5.8, -1.6, 11.6, 4, 1, '#b23f30');
    ctx.strokeStyle = 'rgba(58, 43, 28, 0.5)';
    ctx.lineWidth = 1.4;
    rr(ctx, -10, -8, 20, 17, 4);
    ctx.stroke();
  } else {
    // Two revolver rounds.
    for (const [ox, oy, ang] of [
      [-4.5, 2, 0.25],
      [4, -1, -0.3],
    ] as [number, number, number][]) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      fillRR(ctx, -2.7, -8, 5.4, 11, 1.5, '#b5883f');
      ctx.beginPath();
      ctx.moveTo(-2.7, -8);
      ctx.quadraticCurveTo(0, -14.5, 2.7, -8);
      ctx.closePath();
      ctx.fillStyle = '#d9b266';
      ctx.fill();
      fillRR(ctx, -3, 2, 6, 3.2, 1, '#7b5b31');
      fillRR(ctx, -1, -6, 1.3, 7, 0.6, 'rgba(255, 235, 181, 0.55)');
      ctx.restore();
    }
  }
  ctx.restore();
}

export function drawNetProjectile(ctx: Ctx, n: NetProjectile, time: number): void {
  // Trail.
  ctx.save();
  const speed = Math.hypot(n.vx, n.vy) || 1;
  const nx = n.vx / speed;
  const ny = n.vy / speed;
  ctx.strokeStyle = 'rgba(214, 198, 160, 0.3)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(n.x - nx * 44, n.y - ny * 44);
  ctx.lineTo(n.x - nx * 10, n.y - ny * 10);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  fillEllipse(ctx, n.x + 5, n.y + 9, 15, 7, 0, 'rgba(20, 11, 5, 0.25)');
  ctx.translate(n.x, n.y);
  ctx.rotate(n.spin);
  ctx.fillStyle = 'rgba(23, 58, 56, 0.42)';
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#e0d2ad';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(14, 0);
  ctx.moveTo(0, -14);
  ctx.lineTo(0, 14);
  ctx.moveTo(-10, -10);
  ctx.lineTo(10, 10);
  ctx.moveTo(10, -10);
  ctx.lineTo(-10, 10);
  ctx.stroke();
  fillCircle(ctx, 0, 0, 3.4, '#6e685c');
  fillCircle(ctx, -12.5, -5, 3, '#8b8374');
  fillCircle(ctx, 11, 8.5, 3, '#8b8374');
  ctx.restore();
  // Subtle pulse so the projectile reads against sand.
  const glow = 0.5 + 0.5 * Math.sin(time * 16);
  ctx.save();
  ctx.strokeStyle = `rgba(112, 222, 208, ${0.18 + glow * 0.15})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(n.x, n.y, 18 + glow * 2, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

export function drawParticle(ctx: Ctx, p: Particle): void {
  const alpha = clamp(p.life / p.maxLife, 0, 1);
  ctx.save();
  if (p.kind === 'flash') {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.6 + (1 - alpha) * 0.9), 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 248, 224, 0.85)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 0.35, 0, TAU);
    ctx.fill();
  } else if (p.kind === 'smoke') {
    ctx.globalAlpha = alpha * 0.45;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (1 + p.grow * (1 - alpha)), 0, TAU);
    ctx.fill();
  } else if (p.kind === 'spark') {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = Math.max(1.2, p.size * 0.45);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
    ctx.stroke();
  } else {
    ctx.globalAlpha = alpha * (p.kind === 'dust' ? 0.6 : 0.95);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export function drawFloatText(ctx: Ctx, f: FloatText): void {
  const alpha = clamp(f.life / (f.maxLife * 0.55), 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `800 ${f.size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(16, 10, 6, 0.8)';
  ctx.strokeText(f.text, f.x, f.y);
  ctx.fillStyle = f.color;
  ctx.fillText(f.text, f.x, f.y);
  ctx.restore();
}

export function drawReticle(ctx: Ctx, x: number, y: number, time: number, locked: boolean): void {
  const pulse = locked ? 1.25 : 1 + Math.sin(time * 3) * 0.04;
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = 'rgba(18, 11, 7, 0.65)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, 9.5 * pulse, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = locked ? '#ffc66d' : 'rgba(247, 234, 213, 0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 9.5 * pulse, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 13, Math.sin(a) * 13);
    ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.strokeStyle = 'rgba(18, 11, 7, 0.65)';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.strokeStyle = locked ? '#ffc66d' : 'rgba(247, 234, 213, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.fillStyle = locked ? '#ffc66d' : '#f7ead5';
  ctx.beginPath();
  ctx.arc(0, 0, 1.6, 0, TAU);
  ctx.fill();
  ctx.restore();
}
