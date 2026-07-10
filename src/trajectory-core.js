(function installTrajectoryCore(root, factory) {
  const api = factory();
  root.__KHGTrajectoryCore = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function createCore() {
  "use strict";

  // Values mirrored from the game's current physics configuration.
  const TILE_PX = 32;
  const PX_PER_METER = 50;
  const TILE_SIZE = TILE_PX / PX_PER_METER;
  const BALL_RADIUS = 0.3;
  const GRAVITY = 33;
  const DEFAULT_DAMPING = 0.4;
  const ROUGH_DAMPING = 4;
  const RESTITUTION = 0.86;
  const FIXED_DT = 1 / 180;

  const IGNORED_TILE_IDS = new Set([153, 154, 209]);
  const BIRD_TILE_IDS = new Set([11, 12, 13, 14, 15, 16, 17, 18]);
  const ROUGH_TILE_IDS = new Set([496, 497, 498, 499]);
  const WATER_TILE_IDS = new Set([176]);
  const ICE_TILE_IDS = new Set([103]);
  const ASCENDING_SLOPE_IDS = new Set([169, 172, 273]);
  const DESCENDING_SLOPE_IDS = new Set([173, 202, 274]);
  const FORCED_SOLID_TILE_IDS = new Set([
    174, 175, 205, 206, 207, 208, 236, 237, 238, 239, 240, 241,
    269, 270, 271, 272, 302, 303,
  ]);

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function tileKey(x, y) {
    return `${x},${y}`;
  }

  function normalizeMapData(mapData) {
    if (!mapData) throw new Error("Missing map data");

    if (Array.isArray(mapData.tiles) && mapData.width && mapData.height) {
      return {
        width: mapData.width,
        height: mapData.height,
        data: mapData.tiles,
      };
    }

    const layer = mapData.layers?.find(
      (candidate) =>
        candidate.name === "Tile Layer 1" || candidate.name === "terrain",
    );
    if (!layer?.data || !layer.width || !layer.height) {
      throw new Error("Could not find the terrain tile layer");
    }

    return { width: layer.width, height: layer.height, data: layer.data };
  }

  function createCourse(mapData) {
    const { width, height, data } = normalizeMapData(mapData);
    const solid = new Set();
    const ice = new Set();
    const water = new Set();
    const rough = new Set();
    const slopes = [];

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const id = data[y * width + x] || 0;
        if (!id || IGNORED_TILE_IDS.has(id) || BIRD_TILE_IDS.has(id)) continue;

        const key = tileKey(x, y);
        if (WATER_TILE_IDS.has(id)) {
          water.add(key);
        } else if (ROUGH_TILE_IDS.has(id)) {
          rough.add(key);
        } else if (ICE_TILE_IDS.has(id)) {
          ice.add(key);
        } else if (ASCENDING_SLOPE_IDS.has(id)) {
          slopes.push({ x, y, direction: "ascending" });
        } else if (DESCENDING_SLOPE_IDS.has(id)) {
          slopes.push({ x, y, direction: "descending" });
        } else if (FORCED_SOLID_TILE_IDS.has(id) || id !== 0) {
          solid.add(key);
        }
      }
    }

    // The game always adds a one-tile collider around the entire map, even
    // when an edge tile happens to be empty in the JSON.
    for (let x = 0; x < width; x += 1) {
      solid.add(tileKey(x, 0));
      solid.add(tileKey(x, height - 1));
    }
    for (let y = 0; y < height; y += 1) {
      solid.add(tileKey(0, y));
      solid.add(tileKey(width - 1, y));
    }

    return {
      width,
      height,
      solid,
      ice,
      water,
      rough,
      slopes,
      has(set, x, y) {
        return set.has(tileKey(x, y));
      },
      tileAtWorld(worldX, worldY) {
        return {
          x: Math.floor(worldX / TILE_PX),
          y: Math.floor(worldY / TILE_PX),
        };
      },
      isRoughAtWorld(worldX, worldY) {
        const tile = this.tileAtWorld(worldX, worldY);
        return this.has(this.rough, tile.x, tile.y);
      },
    };
  }

  function shotFromDrag({
    ballX,
    ballY,
    pointerX,
    pointerY,
    viewportHeight,
    inRough = false,
  }) {
    const dx = ballX - pointerX;
    const dy = ballY - pointerY;
    const distance = Math.hypot(dx, dy);
    const viewportScale = viewportHeight / 672;
    const normalMaxDrag = 150 * viewportScale;
    const maxDrag = inRough ? normalMaxDrag * 0.5 : normalMaxDrag;
    const minDrag = 15 * viewportScale;

    if (distance <= minDrag) {
      return { vx: 0, vy: 0, power: 0, distance, maxDrag };
    }

    const rawPower = clamp(distance, 0, maxDrag) / maxDrag;
    const power = rawPower * (inRough ? 0.6 : 1);
    const speed = 45 * Math.pow(power, 1.2);

    return {
      vx: (dx / distance) * speed,
      vy: (dy / distance) * speed,
      power,
      distance,
      maxDrag,
    };
  }

  function circleAabbContact(x, y, radius, minX, minY, maxX, maxY) {
    const nearestX = clamp(x, minX, maxX);
    const nearestY = clamp(y, minY, maxY);
    let nx = x - nearestX;
    let ny = y - nearestY;
    let distance = Math.hypot(nx, ny);

    if (distance >= radius) return null;

    if (distance < 1e-7) {
      const edges = [
        { distance: Math.abs(x - minX), nx: -1, ny: 0 },
        { distance: Math.abs(maxX - x), nx: 1, ny: 0 },
        { distance: Math.abs(y - minY), nx: 0, ny: -1 },
        { distance: Math.abs(maxY - y), nx: 0, ny: 1 },
      ];
      edges.sort((a, b) => a.distance - b.distance);
      return { nx: edges[0].nx, ny: edges[0].ny, penetration: radius };
    }

    nx /= distance;
    ny /= distance;
    return { nx, ny, penetration: radius - distance };
  }

  function circleSegmentContact(x, y, radius, slope) {
    const x0 = slope.x * TILE_SIZE;
    const y0 = slope.y * TILE_SIZE;
    const x1 = x0 + TILE_SIZE;
    const y1 = y0 + TILE_SIZE;
    const ax = x0;
    const ay = slope.direction === "ascending" ? y1 : y0;
    const bx = x1;
    const by = slope.direction === "ascending" ? y0 : y1;
    const abx = bx - ax;
    const aby = by - ay;
    const lengthSquared = abx * abx + aby * aby;
    const t = clamp(((x - ax) * abx + (y - ay) * aby) / lengthSquared, 0, 1);
    const closestX = ax + abx * t;
    const closestY = ay + aby * t;
    let nx = x - closestX;
    let ny = y - closestY;
    const distance = Math.hypot(nx, ny);
    const effectiveRadius = radius + 0.04;

    if (distance >= effectiveRadius) return null;
    if (distance < 1e-7) {
      nx = -aby;
      ny = abx;
      const normalLength = Math.hypot(nx, ny);
      nx /= normalLength;
      ny /= normalLength;
    } else {
      nx /= distance;
      ny /= distance;
    }
    return { nx, ny, penetration: effectiveRadius - distance };
  }

  function applyContact(state, contact, restitution, friction) {
    state.x += contact.nx * (contact.penetration + 1e-4);
    state.y += contact.ny * (contact.penetration + 1e-4);
    const inwardSpeed = state.vx * contact.nx + state.vy * contact.ny;
    if (inwardSpeed >= 0) return false;

    state.vx -= (1 + restitution) * inwardSpeed * contact.nx;
    state.vy -= (1 + restitution) * inwardSpeed * contact.ny;

    const normalSpeed = state.vx * contact.nx + state.vy * contact.ny;
    const tangentX = state.vx - normalSpeed * contact.nx;
    const tangentY = state.vy - normalSpeed * contact.ny;
    state.vx -= tangentX * friction;
    state.vy -= tangentY * friction;
    return true;
  }

  function resolveCollisions(state, course) {
    let bounced = false;

    for (let pass = 0; pass < 3; pass += 1) {
      const centerTileX = Math.floor(state.x / TILE_SIZE);
      const centerTileY = Math.floor(state.y / TILE_SIZE);
      let deepest = null;
      let deepestFriction = 0.02;

      for (let ty = centerTileY - 1; ty <= centerTileY + 1; ty += 1) {
        for (let tx = centerTileX - 1; tx <= centerTileX + 1; tx += 1) {
          const isBoundary =
            tx < 0 || ty < 0 || tx >= course.width || ty >= course.height;
          const isSolid = isBoundary || course.has(course.solid, tx, ty);
          const isIce = course.has(course.ice, tx, ty);
          if (!isSolid && !isIce) continue;

          const contact = circleAabbContact(
            state.x,
            state.y,
            BALL_RADIUS,
            tx * TILE_SIZE,
            ty * TILE_SIZE,
            (tx + 1) * TILE_SIZE,
            (ty + 1) * TILE_SIZE,
          );
          if (contact && (!deepest || contact.penetration > deepest.penetration)) {
            deepest = contact;
            deepestFriction = isIce ? 0 : 0.02;
          }
        }
      }

      for (const slope of course.slopes) {
        if (
          Math.abs(slope.x - centerTileX) > 1 ||
          Math.abs(slope.y - centerTileY) > 1
        ) {
          continue;
        }
        const contact = circleSegmentContact(
          state.x,
          state.y,
          BALL_RADIUS,
          slope,
        );
        if (contact && (!deepest || contact.penetration > deepest.penetration)) {
          deepest = contact;
          deepestFriction = 0.02;
        }
      }

      if (!deepest) break;
      bounced = applyContact(state, deepest, RESTITUTION, deepestFriction) || bounced;
    }

    return bounced;
  }

  function simulateShot(initial, course, options = {}) {
    const duration = options.duration ?? 5;
    const sampleEvery = options.sampleEvery ?? 4;
    const maxSteps = Math.ceil(duration / FIXED_DT);
    const state = {
      x: initial.x / PX_PER_METER,
      y: initial.y / PX_PER_METER,
      vx: initial.vx,
      vy: initial.vy,
    };
    const points = [{ x: initial.x, y: initial.y, bounce: false }];
    let bounceCount = 0;
    let reason = "duration";

    for (let step = 1; step <= maxSteps; step += 1) {
      const tileX = Math.floor(state.x / TILE_SIZE);
      const tileY = Math.floor(state.y / TILE_SIZE);
      const inRough = course.has(course.rough, tileX, tileY);
      const damping = inRough ? ROUGH_DAMPING : DEFAULT_DAMPING;
      const dampingFactor = 1 / (1 + damping * FIXED_DT);

      state.vy += GRAVITY * FIXED_DT;
      state.vx *= dampingFactor;
      state.vy *= dampingFactor;
      state.x += state.vx * FIXED_DT;
      state.y += state.vy * FIXED_DT;

      const bounced = resolveCollisions(state, course);
      if (bounced) bounceCount += 1;

      const nextTileX = Math.floor(state.x / TILE_SIZE);
      const nextTileY = Math.floor(state.y / TILE_SIZE);
      const inWater = course.has(course.water, nextTileX, nextTileY);

      if (step % sampleEvery === 0 || bounced || inWater) {
        points.push({
          x: state.x * PX_PER_METER,
          y: state.y * PX_PER_METER,
          bounce: bounced,
          water: inWater,
        });
      }

      if (inWater) {
        reason = "water";
        break;
      }

      const speed = Math.hypot(state.vx, state.vy);
      if (step > 45 && speed < 0.45 && bounced) {
        reason = "stopped";
        break;
      }
    }

    return { points, bounceCount, reason };
  }

  return {
    constants: {
      TILE_PX,
      PX_PER_METER,
      TILE_SIZE,
      BALL_RADIUS,
      GRAVITY,
      DEFAULT_DAMPING,
      RESTITUTION,
      FIXED_DT,
    },
    createCourse,
    normalizeMapData,
    shotFromDrag,
    simulateShot,
  };
});
