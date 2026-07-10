# Kinda Hard Golf Trajectory

A small Chromium add-on that draws the predicted ball path while you drag to aim on [Kinda Hard Golf](https://kindahardgolf.com/). It works in Brave, Chrome, and Edge.

The preview runs the same Rapier 2D release and physics configuration as the game: launch power, 180 Hz fixed step, gravity, damping, the 15 px physics radius, CCD, friction, restitution, merged voxel terrain, ice, rough, water sensors, and convex slope colliders. White dashes show the ball center, the translucent tube shows the full physical diameter, yellow circles mark predicted bounces, and blue marks water entry.

## Install

1. Open `brave://extensions`, `chrome://extensions`, or `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the repository folder.
5. Open or reload `https://kindahardgolf.com/`.

Drag the ball normally. Use the bottom-left button or press **T** to toggle the preview.

## Precision aiming

Hold **Shift** while dragging the ball to enter precision mode. Mouse movement is reduced to 25%, giving four times finer control over launch angle and power. Release the mouse while still holding Shift to take the precision-adjusted shot.

The bottom-left indicator turns amber and displays `Precision: 25% (Shift)` while the mode is active. Releasing Shift returns to normal 1:1 control immediately.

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
