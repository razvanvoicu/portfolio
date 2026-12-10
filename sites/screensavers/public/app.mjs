import { loopyMorph } from './animations/curve-loopy-morph.mjs';
import { wheely } from './animations/wheely.mjs';
import { pillows } from './animations/lissajous.mjs';
import { star } from './animations/curve-star.mjs';
import { pentagram } from './animations/curve-pentagram.mjs';
import { sineflower } from './animations/curve-sineflower.mjs';
import { morph } from './animations/curve-morph.mjs';
import { pentagonWavy } from './animations/curve-pentagon-wavy.mjs';
import { wavyHeptagonSweep } from './animations/curve-wavy-heptagon-sweep.mjs';

// Reorder or extend this array to change the screensaver sequence.
export const screensavers = [loopyMorph, wheely, pillows, star, pentagram, sineflower, morph, pentagonWavy, wavyHeptagonSweep];

const canvas = document.querySelector('canvas');
const context = canvas.getContext('2d');
let index = 0;
let animation = screensavers[index].create();
let width, height;
let previous;

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  animation.resize(width, height);
}

window.addEventListener('resize', resize);
function cycle(step) {
  index = (index + step + screensavers.length) % screensavers.length;
  animation = screensavers[index].create();
  animation.resize(width, height);
}

window.addEventListener('keydown', event => {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  cycle(step);
});
for (const button of document.querySelectorAll('[data-step]')) {
  button.addEventListener('click', () => { cycle(Number(button.dataset.step)); button.blur(); });
}
document.addEventListener('visibilitychange', () => { previous = undefined; });

function frame(now) {
  // Substeps keep steering and trails independent of display refresh rate.
  let remaining = previous === undefined ? 0 : Math.min((now - previous) / 1000, 0.1);
  previous = now;
  while (remaining > 0) {
    const dt = Math.min(remaining, 1 / 120);
    animation.update(dt);
    remaining -= dt;
  }
  animation.draw(context);
  requestAnimationFrame(frame);
}

resize();
requestAnimationFrame(frame);

// Best-effort visit tracking, via the shared backend proxied at /stats/.
// Runs once per page load; never blocks or breaks the page on failure.
(function () {
  const STORAGE_KEY = 'stats-key';
  let key = null;
  try {
    key = localStorage.getItem(STORAGE_KEY);
  } catch {
    // localStorage unavailable (e.g. private browsing); proceed keyless.
  }

  fetch('/stats/visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(key ? { key } : {}),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (!data || !data.key) return;
      try {
        localStorage.setItem(STORAGE_KEY, data.key);
      } catch {
        // ignore
      }
    })
    .catch(() => {});
})();
