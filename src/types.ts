export type SiteKind =
  | 'well'
  | 'diner'
  | 'clinic'
  | 'relay'
  | 'camp'
  | 'convoy'
  | 'bus'
  | 'hollow'
  | 'market'
  | 'beacon';

export type LootKind = 'water' | 'food' | 'medkit' | 'ammo' | 'part';

export type EnemyKind = 'raider' | 'net';

export type EnemyState = 'calm' | 'suspicious' | 'investigate' | 'alert' | 'search' | 'return';

export type Phase = 'menu' | 'playing' | 'paused' | 'dead' | 'won';

export type ToastKind = 'loot' | 'part' | 'danger' | 'info' | 'good';

export type PromptTone = 'gold' | 'green' | 'muted';

export interface Vec2 {
  x: number;
  y: number;
}

export interface SiteDef {
  id: string;
  name: string;
  kind: SiteKind;
  x: number;
  y: number;
  /** How close the player must be to search the site. */
  radius: number;
  /** A key site holds one of the three signal parts. */
  key: boolean;
  tag: string;
}

export interface Obstacle {
  x: number;
  y: number;
  r: number;
  kind: 'rock' | 'wreck' | 'prop' | 'site';
}

export interface SpawnDef {
  type: EnemyKind;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  homeR: number;
  angle: number;
}

export interface RunSummary {
  won: boolean;
  time: number;
  cause: string;
  scavenged: number;
  kills: number;
  shots: number;
  parts: number;
  spotted: number;
}

export interface PromptState {
  key: string;
  title: string;
  sub: string;
  progress: number;
  tone: PromptTone;
  /** The prompt shows a progress bar only while the player is working. */
  showBar: boolean;
}
