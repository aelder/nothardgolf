# Kinda Hard Golf Trajectory

A small Chromium add-on that draws the predicted ball path while you drag to aim on [Kinda Hard Golf](https://kindahardgolf.com/). It works in Brave, Chrome, and Edge.

The preview runs the same Rapier 2D release and physics configuration as the game: launch power, 180 Hz fixed step, gravity, damping, the 15 px physics radius, CCD, friction, restitution, merged voxel terrain, ice, rough, water sensors, and convex slope colliders. White dashes show the ball center, the translucent tube shows the full physical diameter, yellow circles mark predicted bounces, and blue marks water entry.

Shot power is measured from the game's exact canvas-center aim origin, independent of subpixel camera and sprite rounding.

## Install

1. Open `brave://extensions`, `chrome://extensions`, or `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the repository folder.
5. Open or reload `https://kindahardgolf.com/`.

Ordinary click-drag aiming still works. Press **T** or use the panel's **Path** checkbox to toggle the trajectory.

## Shot controls

The bottom-left **Shot Control** panel provides an alternative to dragging:

- Set **Strength** from 10.001–100%. Hover over the percentage field and use the mouse wheel for 0.01% adjustments, or click −/+ for finer 0.001% steps. The slider and direct numeric entry remain available for larger changes.
- Rotate the circular **Angle** control. `0°` fires right, `90°` fires up, `180°` fires left, and `270°` fires down.
- Use the angle number field for 0.01° precision or the −/+ buttons for 0.1° adjustments.
- Set **Zoom** from 0.35×–1×. This calls the game's own camera zoom hook, so the map and predicted path remain aligned.
- Press **Save Shot** to store the current strength, angle, zoom, map, and starting position in the browser. Choose any saved shot and press **Load** to restore its controls and recalculate the path without firing.
- The trajectory recalculates immediately whenever either setting changes.
- Press **FIRE** to send those exact settings through the game's native launch controls.

## Notes

- The predictor runs locally and does not send data anywhere.
- It supports the daily map, fetched challenge/bonus maps, and custom maps opened through the game's custom-map player.
- Birds move independently, so their future collisions are intentionally not predicted. Terrain and ball contacts use the real game physics.
- The game can change its Rapier version, physics constants, or tile definitions. If that happens, `src/trajectory-core.js` and the pinned package version may need updating.
- This is an unofficial visual aid. Consider the fairness rules of any leaderboard or competition before using it.

## Test

```sh
npm install
npm run check
```

`npm run check` rebuilds `dist/trajectory.js` and runs the deterministic trajectory regression suite.
