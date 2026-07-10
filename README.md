# Kinda Hard Golf Trajectory

A small Chrome/Edge add-on that draws the predicted ball path while you drag to aim on [Kinda Hard Golf](https://kindahardgolf.com/).

The preview mirrors the game's current launch power, gravity, damping, ball size, restitution, tile size, solid terrain, ice, rough, water, and diagonal slopes. White dashes show the path, yellow dots mark predicted bounces, and blue marks a predicted water entry.

## Install

1. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the repository folder.
5. Open or reload `https://kindahardgolf.com/`.

Drag the ball normally. Use the bottom-left button or press **T** to toggle the preview.

## Notes

- The predictor runs locally and does not send data anywhere.
- It supports the daily map, fetched challenge/bonus maps, and custom maps opened through the game's custom-map player.
- Birds move independently, so their future collisions are intentionally not predicted.
- The game can change its physics or tile definitions. If that happens, the constants and tile sets in `src/trajectory-core.js` may need updating.
- This is an unofficial visual aid. Consider the fairness rules of any leaderboard or competition before using it.

## Test

```sh
node --test tests/trajectory-core.test.js
```
