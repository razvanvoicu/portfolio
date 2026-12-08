import { curveSaver } from './curve-saver.mjs';

// Curves export: loopy-morph-animation.json (sweep morph).
export const loopy = t => {
  const radius = 80 * (1 + 0.2 * Math.sin(48 * t * Math.PI));
  const step = Math.floor(t * 48);
  const angle = (2 * (step / 48) + 0.04 * (t * 48 - step) + 0.5) * Math.PI
    + 0.1 * Math.sin(96 * t * Math.PI);
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
};

export const wavyCircle = t => {
  const radius = 80 * (1 + 0.15 * Math.sin(24 * t * Math.PI));
  const angle = (2 * t + 0.5) * Math.PI;
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
};

export const loopyMorphPieces = [{ end: Infinity, from: loopy, to: wavyCircle }];

export const loopyMorphAnimations = {
  "shift": {
    "enabled": true,
    "duration": "4.94",
    "phase": 0.942
  },
  "morph": {
    "enabled": true,
    "duration": "5",
    "phase": 0.533,
    "min": 0,
    "max": 1
  },
  "successive": {
    "enabled": true,
    "speed1": "9.29",
    "speed2": "5",
    "position1": 0.236,
    "position2": 0.638,
    "relative": 0.402,
    "swapped": true,
    "trigger": 0.05,
    "midpoint": 0.0427,
    "amplitude": 0.00365,
    "period": "5",
    "phase": 0.957
  },
  "rotation": {
    "speed": 0.00733,
    "phase": 0.942
  },
  "sweep": {
    "enabled": true,
    "duration": "5.95",
    "phase": 0.533,
    "swapped": false,
    "epsilon": 0.0713
  }
};

const drawing = {
  "startColor": "#eddbb6",
  "endColor": "#70cae1",
  "thickness": "15"
};

const canvas = {
  "grid": false,
  "startColor": "#89a3d7",
  "endColor": "#071227",
  "type": "radial",
  "angle": 0
};

export const loopyMorph = curveSaver({ name: 'Loopy morph', mode: 'sweep',
  pieces: loopyMorphPieces, animations: loopyMorphAnimations, drawing, canvas });
