# Kinda Hard Golf Trajectory

Kinda Hard Golf Trajectory is an unofficial Chromium extension for [Kinda Hard Golf](https://kindahardgolf.com/). It adds a real-time shot preview and precise controls for strength, angle, zoom, and firing.

The extension recreates the game's ball and terrain physics in the browser with Rapier 2D. As you aim, it renders the predicted route directly over the course:

- White dashes trace the center of the ball.
- A translucent tube shows the ball's full physical diameter.
- Yellow circles mark predicted bounces.
- Blue markers show where the ball is expected to enter water.

The simulation mirrors the game's launch power, 180 Hz fixed step, gravity, damping, ball radius, continuous collision detection, friction, restitution, and supported terrain types. Shot power is measured from the game's canvas-center aim origin so camera and sprite rounding do not affect the result.

## Features

- Live trajectory previews while click-drag aiming
- Precise strength and angle inputs with fine-step controls
- Camera zoom control that stays aligned with the predicted path
- A **Fire** button that sends the selected values through the game's native launch controls
- Saved shot presets containing strength, angle, zoom, map, and starting position
- Live map-editor reachability analysis across all 360 launch angles
- Support for the daily course, challenge and bonus courses, and custom maps
- Local-only operation with no data sent by the extension

## Install

This project is currently installed as an unpacked extension:

1. Clone or download the repository.
2. Open `brave://extensions`, `chrome://extensions`, or `edge://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the repository folder.
5. Open or reload [Kinda Hard Golf](https://kindahardgolf.com/).

Ordinary click-drag aiming continues to work. Press **T** or use the **Path** checkbox in the control panel to toggle the trajectory display.

## Shot controls

The bottom-left **Shot Control** panel provides an alternative to dragging:

- Set **Strength** from 10.001% to 100%. Use the slider or enter a number directly; the mouse wheel adjusts by 0.01%, and the −/+ buttons adjust by 0.001%.
- Set **Angle** with the circular control or number field. `0°` fires right, `90°` up, `180°` left, and `270°` down. The number field supports 0.01° precision, while the −/+ buttons adjust by 0.1°.
- Set **Zoom** from 0.35× to 1× using the game's camera zoom hook.
- Select **Save Shot** to store the current shot in browser storage. Select a saved shot and choose **Load** to restore its settings and recalculate the path without firing.
- Select **Fire** to launch the ball with the displayed settings.

The prediction updates immediately when a shot setting changes.

## Map editor reachability

While the map editor is open, the Shot Control panel switches to map-analysis mode:

1. Select **Place Analysis Ball**, then choose a cell in the editor.
2. Use the normal **Strength** and **Angle** controls to preview one selected shot with the gameplay-style dashed line, full-ball tube, bounce ghosts, water ghosts, and final resting ghost.
3. Select **Rescan** when you want a full reachability analysis.
4. Cyan scan paths appear at 1° intervals, then fill in to every 0.5° (720 visible paths).
5. Surface fills progressively refine to 1,600 total samples.

Placing or moving the analysis ball does not start a reachability scan. Strength, angle, and terrain changes update the selected-shot preview while marking existing scan results as stale. Brighter fills indicate that more sampled angles reach that surface.

Editor analysis uses the game's current 15 px Rapier collision radius, 18 px visual ball radius, launch curve, fixed timestep, damping, restitution, friction, gravity, sensors, and neighbor-aware ramp auto-tiling.

## Development

Requirements:

- Node.js
- npm

Install dependencies and run the full build and test check:

```sh
npm install
npm run check
```

Useful commands:

```sh
npm run build  # Bundle the extension into dist/trajectory.js
npm test       # Run the deterministic physics and UI tests
```

The main implementation is split into:

- `src/trajectory-core.js` — course construction, shot conversion, and physics simulation
- `src/trajectory-overlay.js` — in-game overlay and shot-control interface
- `src/trajectory-entry.js` — extension entry point
- `tests/` — deterministic trajectory and control regression tests

After changing the source, rebuild the bundle before reloading the unpacked extension.

## Limitations

- Birds move independently, so future bird collisions are not predicted.
- Game updates may change the Rapier version, physics constants, or tile definitions. The simulator and pinned dependency may then need to be updated.
- This is an unofficial visual aid. Check the rules of any leaderboard or competition before using it.

## License

See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
