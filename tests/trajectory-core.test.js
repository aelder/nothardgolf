import test from "node:test";
import assert from "node:assert/strict";

await import("../src/trajectory-core.js");
await globalThis.__KHGTrajectoryCore.ready;

const {
  canBeginAim,
  constants,
  controlledShot,
  createEditorMapData,
  createCourse,
  createGroundSlopePolygons,
  progressiveAngleSamples,
  shotVelocityForControls,
  shotFromDrag,
  simulateShot,
} = globalThis.__KHGTrajectoryCore;

test("aiming does not depend on the game's cosmetic cursor state", () => {
  assert.equal(
    canBeginAim({ distance: 4, hitRadius: 28, ballCursor: "inherit" }),
    true,
  );
  assert.equal(
    canBeginAim({
      distance: 4,
      hitRadius: 28,
      ballCursor: "url('cursors/mouse_default.png') 0 0, auto",
    }),
    true,
  );
});

test("shot controls convert strength and angle to an exact native drag", () => {
  const controlled = controlledShot({
    strengthPercent: 50,
    angleDegrees: 90,
    ballX: 400,
    ballY: 300,
    viewportHeight: 672,
  });

  assert.ok(Math.abs(controlled.pointerX - 400) < 1e-9);
  assert.ok(Math.abs(controlled.pointerY - 375) < 1e-9);
  assert.ok(Math.abs(controlled.vx) < 1e-9);
  assert.ok(Math.abs(controlled.vy + 45 * Math.pow(0.5, 1.2)) < 1e-9);
  assert.equal(controlled.power, 0.5);
});

test("shot controls preserve the game's reduced rough power", () => {
  const controlled = controlledShot({
    strengthPercent: 100,
    angleDegrees: 0,
    ballX: 400,
    ballY: 300,
    viewportHeight: 672,
    inRough: true,
  });

  assert.equal(controlled.pointerX, 325);
  assert.equal(controlled.pointerY, 300);
  assert.equal(controlled.power, 0.6);
});

test("map reachability samples the same launch velocity as the shot controls", () => {
  const velocity = shotVelocityForControls({
    strengthPercent: 50,
    angleDegrees: 90,
  });
  assert.ok(Math.abs(velocity.vx) < 1e-9);
  assert.ok(Math.abs(velocity.vy + 45 * Math.pow(0.5, 1.2)) < 1e-9);
  assert.equal(velocity.power, 0.5);
});

test("map reachability progressively refines 360 angles into 1600 samples", () => {
  const angles = progressiveAngleSamples(1600);
  assert.equal(angles.length, 1600);
  assert.deepEqual(angles.slice(0, 360), Array.from({ length: 360 }, (_, angle) => angle));
  assert.equal(new Set(angles).size, 1600);
  assert.ok(angles.every((angle) => angle >= 0 && angle < 360));
  assert.ok(angles.slice(360, 720).every((angle) => angle % 1 === 0.5));
  assert.deepEqual(
    [...angles.slice(0, 720)].sort((left, right) => left - right),
    Array.from({ length: 720 }, (_, index) => index / 2),
  );
});

function mapWith(width, height, placements = []) {
  const data = new Array(width * height).fill(0);
  for (const [x, y, id] of placements) data[y * width + x] = id;
  return { layers: [{ name: "terrain", width, height, data }] };
}

test("maximum drag matches the game's 45 m/s launch speed", () => {
  const shot = shotFromDrag({
    ballX: 200,
    ballY: 200,
    pointerX: 50,
    pointerY: 200,
    viewportHeight: 672,
  });

  assert.equal(shot.power, 1);
  assert.ok(Math.abs(shot.vx - 45) < 1e-9);
  assert.ok(Math.abs(shot.vy) < 1e-9);
});

test("short drags do not produce a shot", () => {
  const shot = shotFromDrag({
    ballX: 100,
    ballY: 100,
    pointerX: 110,
    pointerY: 100,
    viewportHeight: 672,
  });
  assert.equal(shot.power, 0);
  assert.equal(shot.vx, 0);
});

test("an unobstructed shot bends downward under gravity", () => {
  const course = createCourse(mapWith(100, 100));
  const result = simulateShot(
    { x: 1600, y: 1600, vx: 10, vy: -18 },
    course,
    { duration: 0.8, sampleEvery: 5 },
  );
  const start = result.points[0];
  const middle = result.points[Math.floor(result.points.length / 2)];
  const end = result.points[result.points.length - 1];

  assert.ok(middle.y < start.y, "the ball first travels upward");
  assert.ok(end.y > middle.y, "gravity then bends the path downward");
});

test("solid terrain produces a bounce marker", () => {
  const floor = [];
  for (let x = 1; x < 19; x += 1) floor.push([x, 10, 1]);
  const course = createCourse(mapWith(20, 20, floor));
  const result = simulateShot(
    { x: 10 * 32, y: 8 * 32, vx: 0, vy: 8 },
    course,
    { duration: 1.2, sampleEvery: 4 },
  );

  assert.ok(result.bounceCount > 0);
  assert.ok(result.points.some((point) => point.bounce));
});

test("water ends the predicted path", () => {
  const water = [];
  for (let x = 5; x < 15; x += 1) water.push([x, 10, 176]);
  const course = createCourse(mapWith(20, 20, water));
  const result = simulateShot(
    { x: 10 * 32, y: 8 * 32, vx: 0, vy: 10 },
    course,
    { duration: 2 },
  );

  assert.equal(result.reason, "water");
  assert.equal(result.points[result.points.length - 1].water, true);
});

test("core constants stay aligned with the inspected game build", () => {
  assert.equal(constants.GRAVITY, 33);
  assert.equal(constants.DEFAULT_DAMPING, 0.4);
  assert.equal(constants.RESTITUTION, 0.86);
  assert.equal(constants.FIXED_DT, 1 / 180);
  assert.equal(constants.BALL_RADIUS_PX, 15);
  assert.equal(constants.BALL_VISUAL_RADIUS_PX, 18);
});

test("editor terrain uses the game's neighbor-aware ramp auto-tiles", () => {
  const cells = new Map([
    ["1,2", "ground"],
    ["2,1", "ground"],
    ["2,2", "ground"],
    ["2,3", "ground"],
    ["3,2", "ramp-up-ceiling"],
  ]);
  const map = createEditorMapData({ width: 6, height: 6, cells });
  assert.equal(map.tiles[2 * map.width + 2], 170);
});

test("ground ramp polygons match the game's full eight-pixel thickness", () => {
  const tilemapData = Array.from({ length: 7 }, () => Array(7).fill(0));
  tilemapData[3][2] = 172;
  const [polygon] = createGroundSlopePolygons(tilemapData, 7, 7);
  assert.deepEqual(
    polygon.vertices.map((value) => Number(value.toFixed(1))),
    [63.9, 126.9, 95.9, 95.9, 95.9, 103.9, 63.1, 135.9],
  );
});

test("matches the game's radius-aware Rapier floor contact", () => {
  const floor = [];
  for (let x = 1; x < 19; x += 1) floor.push([x, 10, 1]);
  const course = createCourse(mapWith(20, 20, floor));
  const result = simulateShot(
    { x: 10 * 32, y: 7 * 32, vx: 0, vy: 0 },
    course,
    { duration: 0.5, sampleEvery: 1 },
  );

  // Reference samples from the game's Rapier 0.19.3 world. The floor begins
  // at y=320px and the 15px physics radius keeps the center above that edge.
  assert.ok(Math.abs(result.points[60].y - 304.30794) < 0.02);
  assert.ok(Math.abs(result.points[80].y - 292.25693) < 0.02);
  assert.ok(Math.abs(result.points[90].y - 293.9579) < 0.02);
});
