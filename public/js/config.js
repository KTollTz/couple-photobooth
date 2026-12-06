export const FRAMES = 4;          // shots per person
export const FW = 480;            // one person's half of one frame: 4:5
export const FH = 600;
export const COUNTDOWN = 3;       // seconds before each shot
export const POLL_MS = 5000;

// Strip proportions, as fractions of the strip width. CSS and the exported image both use these.
export const PAD_F = 0.05;
export const GAP_F = 0.024;
export const FOOT_F = 0.17;

/*
 * A colour theme is a three-stop tone map (shadow, mid, highlight).
 * Photos are stored neutral grey; the theme turns grey into colour at display and export time,
 * so the colour can be changed at any point without re-shooting.
 *   sky: the two colours of the cloudy page background (kept dark enough for light text).
 */
export const THEMES = {
  cyanotype: { id: 'cyanotype', stops: ['#0a1f55', '#3a65b8', '#e3ecfb'], sky: ['#0b2260', '#28529f'], contrast: 1.3 },
  noir:      { id: 'noir',      stops: ['#0d0d0e', '#7b7b7b', '#f1efea'], sky: ['#121213', '#34343a'], contrast: 1.18 },
  rose:      { id: 'rose',      stops: ['#46101f', '#c4647f', '#fbe3ea'], sky: ['#3a0b1c', '#7e2a45'], contrast: 1.22 },
  tea:       { id: 'tea',       stops: ['#2b1a0d', '#9a6c42', '#f6e8d2'], sky: ['#2c1b0f', '#62401f'], contrast: 1.2 },
  moss:      { id: 'moss',      stops: ['#0e2a1f', '#4f8a6a', '#e4f3e8'], sky: ['#0c2a1f', '#285b45'], contrast: 1.22 },
  lilac:     { id: 'lilac',     stops: ['#26164f', '#8a6fd0', '#efe8ff'], sky: ['#221650', '#533b9b'], contrast: 1.22 },
};
export const THEME_IDS = Object.keys(THEMES);
export const DEFAULT_THEME = 'cyanotype';
