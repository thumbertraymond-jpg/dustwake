import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource-variable/jetbrains-mono';
import './style.css';
import { DustwakeGame } from './game';
import { GameUI } from './ui';

async function boot(): Promise<void> {
  // Wait briefly for the bundled fonts so canvas labels use the display face.
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
    ]);
  } catch {
    // Continue with fallback fonts if the Font Loading API misbehaves.
  }

  const canvas = document.getElementById('game');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Game canvas not found.');

  const ui = new GameUI();
  const game = new DustwakeGame(canvas, ui);
  // Handy for debugging and automated smoke checks in the browser console.
  (window as unknown as { __dustwake?: DustwakeGame }).__dustwake = game;
  game.startLoop();
}

void boot();
