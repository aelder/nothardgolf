import RAPIER from "@dimforge/rapier2d-compat";

const TILE_PX = 32;
const PX_PER_METER = 50;
const VOXEL_SIZE = TILE_PX / PX_PER_METER;
const BALL_RADIUS = 0.3;
const BALL_RADIUS_PX = BALL_RADIUS * PX_PER_METER;
const BALL_VISUAL_RADIUS_PX = 18;
const GRAVITY = 33;
const DEFAULT_DAMPING = 0.4;
const RESTITUTION = 0.86;
const FIXED_DT = 1 / 180;
const IGNORED_TILES = [153, 154, 209];

const TILE_TYPES = {
  176: "water",
  103: "ice",
  496: "rough",
  497: "rough",
  498: "rough",
  499: "rough",
  11: "bird",
  12: "bird",
  13: "bird",
  14: "bird",
  15: "bird",
  16: "bird",
  17: "bird",
  18: "bird",
  169: "diagonal",
  202: "reverse-diagonal",
  170: "diagonal-adjacent",
  203: "reverse-diagonal-adjacent",
  172: "ground-slope-up",
  173: "ground-slope-down",
  205: "ground-slope-up-adjacent-empty",
  238: "ground-slope-up-adjacent-filled",
  206: "ground-slope-down-adjacent-empty",
  239: "ground-slope-down-adjacent-filled",
  174: "ground-slope-down-adjacent-filled-left",
  175: "ground-slope-up-adjacent-filled-right",
  207: "ground-slope-down-adjacent-isolated",
  208: "ground-slope-up-adjacent-isolated",
  236: "solid",
  237: "solid",
  240: "ground-ramp-ceiling-ramp-junction",
  241: "ceiling-ramp-ground-ramp-junction",
  269: "solid",
  270: "solid",
  271: "solid",
  272: "solid",
  273: "diagonal-adjacent",
  274: "reverse-diagonal-adjacent",
  302: "solid",
  303: "solid",
};

const FORCED_SOLID_TILES = new Set([
  205, 206, 174, 175, 207, 208, 240, 241, 269, 270, 271, 272, 302, 303,
]);

let physicsInitialized = false;
const ready = RAPIER.init().then(() => {
  physicsInitialized = true;
});

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeMapData(mapData) {
  if (!mapData) throw new Error("Missing map data");

  let width;
  let height;
  let data;
  if (Array.isArray(mapData.tiles) && mapData.width && mapData.height) {
    ({ width, height } = mapData);
    data = mapData.tiles;
  } else {
    const layer = mapData.layers?.find(
      (candidate) =>
        candidate.name === "Tile Layer 1" || candidate.name === "terrain",
    );
    if (!layer?.data || !layer.width || !layer.height) {
      throw new Error("Could not find the terrain tile layer");
    }
    ({ width, height, data } = layer);
  }

  const tilemapData = [];
  for (let y = 0; y < height; y += 1) {
    tilemapData.push(data.slice(y * width, (y + 1) * width));
  }
  return { width, height, data, tilemapData };
}

function isEditorBoundary(x, y, width, height) {
  return x === 0 || x === width - 1 || y === 0 || y === height - 1;
}

function editorSemanticAt(cells, x, y, width, height) {
  if (x < 0 || x >= width || y < 0 || y >= height) return null;
  if (isEditorBoundary(x, y, width, height)) return "ground";
  return cells.get(`${x},${y}`) || null;
}

function rawEditorSemanticAt(cells, x, y, width, height) {
  if (x < 0 || x >= width || y < 0 || y >= height) return null;
  return cells.get(`${x},${y}`) || null;
}

function editorTileIdAt(cells, x, y, width, height) {
  const type = editorSemanticAt(cells, x, y, width, height);
  if (!type) return 0;
  const simpleTiles = {
    water: 176,
    bird: 11,
    "checkpoint-ground": 200,
    "checkpoint-flag": 153,
    "finish-ground": 112,
    "finish-flag": 154,
    spawn: 209,
    rough: 497,
    "ramp-up-ground": 172,
    "ramp-down-ground": 173,
  };
  if (simpleTiles[type]) return simpleTiles[type];
  if (type === "ramp-up-ceiling") {
    const left = editorSemanticAt(cells, x - 1, y, width, height);
    const upperLeft = editorSemanticAt(cells, x - 1, y - 1, width, height);
    return left !== null && upperLeft === null ? 273 : 169;
  }
  if (type === "ramp-down-ceiling") {
    const right = editorSemanticAt(cells, x + 1, y, width, height);
    const upperRight = editorSemanticAt(cells, x + 1, y - 1, width, height);
    return right !== null && upperRight === null ? 274 : 202;
  }
  if (type !== "ground") return 0;

  const right = rawEditorSemanticAt(cells, x + 1, y, width, height);
  const left = rawEditorSemanticAt(cells, x - 1, y, width, height);
  const below = rawEditorSemanticAt(cells, x, y + 1, width, height);
  const above = rawEditorSemanticAt(cells, x, y - 1, width, height);
  const leftEmpty = left === null && !isEditorBoundary(x - 1, y, width, height) && x !== 0;
  const rightEmpty = right === null && !isEditorBoundary(x + 1, y, width, height) && x !== width - 1;

  if (above === "rough") return leftEmpty && rightEmpty ? 532 : leftEmpty ? 529 : rightEmpty ? 531 : 530;
  if (right === "ramp-up-ceiling" && above !== null && below !== null && !leftEmpty) return 170;
  if (above === "ramp-up-ground" && left === "ramp-up-ground" && right === "ramp-up-ceiling" && below !== null) return 240;
  if (left === "ramp-down-ceiling" && above === "ramp-down-ground" && right === "ramp-down-ground") return 241;
  if (left === "ramp-down-ceiling" && above !== null && below !== null && !rightEmpty) return 203;

  const belowEmpty = below === null && !isEditorBoundary(x, y + 1, width, height) && y !== height - 1;
  if (above === "ramp-up-ground") {
    if (leftEmpty && rightEmpty && belowEmpty) return 208;
    if (leftEmpty && rightEmpty && !belowEmpty) return 271;
    if (!leftEmpty && rightEmpty && belowEmpty) return 236;
    if (leftEmpty && !rightEmpty && belowEmpty) return 175;
    if (!(leftEmpty || rightEmpty || !belowEmpty)) return 302;
    if (!(leftEmpty || !rightEmpty || belowEmpty)) return 269;
    return leftEmpty ? 205 : 238;
  }
  if (above === "ramp-down-ground") {
    if (leftEmpty && rightEmpty && belowEmpty) return 207;
    if (leftEmpty && rightEmpty && !belowEmpty) return 272;
    if (leftEmpty && !rightEmpty && belowEmpty) return 237;
    if (!leftEmpty && rightEmpty && belowEmpty) return 174;
    if (!(leftEmpty || rightEmpty || !belowEmpty)) return 303;
    if (!(!leftEmpty || rightEmpty || belowEmpty)) return 270;
    return right !== null ? 239 : 206;
  }
  return 1;
}

function createEditorMapData({ width, height, cells }) {
  const tiles = new Array(width * height).fill(0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      tiles[y * width + x] = editorTileIdAt(cells, x, y, width, height);
    }
  }
  return { width, height, tiles };
}

function baseTileType(tileId) {
  return TILE_TYPES[tileId] || "solid";
}

function createMergedColliders(
  tilemapData,
  width,
  height,
  includeSpecial = true,
  excludedTiles = [],
) {
  const processed = Array.from({ length: height }, () =>
    Array(width).fill(false),
  );
  const colliders = [];

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const tileId = tilemapData[y][x];
      if (
        processed[y][x] ||
        tileId === 0 ||
        excludedTiles.includes(tileId)
      ) {
        continue;
      }

      let type = baseTileType(tileId);
      if (FORCED_SOLID_TILES.has(tileId)) type = "solid";
      if (!includeSpecial && type !== "solid") continue;

      const isBird = type === "bird";
      let colliderWidth = 1;
      while (
        !isBird &&
        x + colliderWidth < width &&
        !processed[y][x + colliderWidth] &&
        tilemapData[y][x + colliderWidth] !== 0 &&
        !excludedTiles.includes(tilemapData[y][x + colliderWidth]) &&
        baseTileType(tilemapData[y][x + colliderWidth]) === type
      ) {
        colliderWidth += 1;
      }

      let colliderHeight = 1;
      let canGrow = !isBird;
      while (canGrow && y + colliderHeight < height) {
        for (let offset = 0; offset < colliderWidth; offset += 1) {
          const nextX = x + offset;
          const nextY = y + colliderHeight;
          const nextTile = tilemapData[nextY][nextX];
          if (
            processed[nextY][nextX] ||
            nextTile === 0 ||
            excludedTiles.includes(nextTile) ||
            baseTileType(nextTile) !== type
          ) {
            canGrow = false;
            break;
          }
        }
        if (canGrow) colliderHeight += 1;
      }

      for (let dy = 0; dy < colliderHeight; dy += 1) {
        for (let dx = 0; dx < colliderWidth; dx += 1) {
          processed[y + dy][x + dx] = true;
        }
      }
      colliders.push({
        x,
        y,
        width: colliderWidth,
        height: colliderHeight,
        type,
        tileId,
      });
    }
  }

  colliders.push({ x: 0, y: height - 1, width, height: 1, type: "solid" });
  colliders.push({ x: 0, y: 0, width, height: 1, type: "solid" });
  colliders.push({ x: 0, y: 0, width: 1, height, type: "solid" });
  colliders.push({ x: width - 1, y: 0, width: 1, height, type: "solid" });
  return colliders;
}

function createVoxelData(solidColliders, width, height) {
  const occupied = Array.from({ length: height }, () => Array(width).fill(false));
  const excludedShapes = new Set([169, 202, 172, 173, 238, 239]);

  for (const collider of solidColliders) {
    if (excludedShapes.has(collider.tileId)) continue;
    for (let y = collider.y; y < collider.y + collider.height; y += 1) {
      for (let x = collider.x; x < collider.x + collider.width; x += 1) {
        if (x >= 0 && x < width && y >= 0 && y < height) occupied[y][x] = true;
      }
    }
  }

  const points = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (occupied[y][x]) points.push((x + 0.5) * VOXEL_SIZE, (y + 0.5) * VOXEL_SIZE);
    }
  }
  return new Float32Array(points);
}

function collectSlopeRun(tilemapData, width, height, startX, startY, tileId) {
  const ascending = tileId === 169 || tileId === 273 || tileId === 172;
  const run = [];
  const visited = new Set();
  const collect = (x, y, dx, dy, prepend = false) => {
    while (
      x >= 0 &&
      x < width &&
      y >= 0 &&
      y < height &&
      tilemapData[y][x] === tileId &&
      !visited.has(`${x},${y}`)
    ) {
      const tile = { x, y };
      if (prepend) run.unshift(tile);
      else run.push(tile);
      visited.add(`${x},${y}`);
      x += dx;
      y += dy;
    }
  };
  collect(startX, startY, 1, ascending ? -1 : 1);
  collect(startX - 1, startY + (ascending ? 1 : -1), -1, ascending ? 1 : -1, true);
  return run;
}

function createDiagonalPolygons(tilemapData, width, height) {
  const processed = Array.from({ length: height }, () => Array(width).fill(false));
  const polygons = [];

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const tileId = tilemapData[y][x];
      if (
        processed[y][x] ||
        (tileId !== 169 && tileId !== 202 && tileId !== 273 && tileId !== 274)
      ) {
        continue;
      }
      const run = collectSlopeRun(tilemapData, width, height, x, y, tileId);
      for (const tile of run) processed[tile.y][tile.x] = true;
      if (!run.length) continue;

      const ascending = tileId === 169 || tileId === 273;
      const first = run[0];
      const last = run[run.length - 1];
      let startX;
      let startY;
      let endX;
      let endY;
      if (ascending) {
        startX = first.x * TILE_PX;
        startY = (first.y + 1) * TILE_PX;
        endX = (last.x + 1) * TILE_PX;
        endY = last.y * TILE_PX;
      } else {
        startX = first.x * TILE_PX;
        startY = first.y * TILE_PX;
        endX = (last.x + 1) * TILE_PX;
        endY = (last.y + 1) * TILE_PX;
      }

      const dx = endX - startX;
      const dy = endY - startY;
      const length = Math.hypot(dx, dy);
      const halfThickness = 4;
      const normalX = (-dy / length) * halfThickness;
      const normalY = (dx / length) * halfThickness;
      let vertices = [
        startX - normalX,
        startY - normalY,
        endX - normalX,
        endY - normalY,
        endX + normalX,
        endY + normalY,
        startX + normalX,
        startY + normalY,
      ];

      if (ascending) {
        vertices = vertices.map((value, index) => value - 4);
      } else {
        vertices = vertices.map((value, index) => value + (index % 2 === 0 ? 4 : -4));
      }
      polygons.push({ vertices, type: ascending ? "diagonal" : "reverse-diagonal" });
    }
  }
  return polygons;
}

function createGroundSlopePolygons(tilemapData, width, height) {
  const processed = Array.from({ length: height }, () => Array(width).fill(false));
  const polygons = [];

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const tileId = tilemapData[y][x];
      if (processed[y][x] || (tileId !== 172 && tileId !== 173)) continue;
      const run = collectSlopeRun(tilemapData, width, height, x, y, tileId);
      for (const tile of run) processed[tile.y][tile.x] = true;
      if (!run.length) continue;

      const first = run[0];
      const last = run[run.length - 1];
      let vertices;
      if (tileId === 172) {
        const startX = first.x * TILE_PX;
        const startY = (first.y + 1) * TILE_PX;
        const endX = (last.x + 1) * TILE_PX;
        const endY = last.y * TILE_PX;
        vertices = [
          startX - 0.1,
          startY - 1.1,
          endX - 0.1,
          endY - 0.1,
          endX - 0.1,
          endY + 7.9,
          startX - 0.9,
          startY + 7.9,
        ];
      } else {
        const startX = first.x * TILE_PX;
        const startY = first.y * TILE_PX;
        const endX = (last.x + 1) * TILE_PX;
        const endY = (last.y + 1) * TILE_PX;
        vertices = [
          startX + 0.1,
          startY - 0.1,
          endX + 0.1,
          endY - 1.1,
          endX - 0.9,
          endY + 0.1,
          startX + 0.1,
          startY + 7.9,
        ];
      }
      polygons.push({
        vertices,
        type: tileId === 172 ? "ground-slope-up" : "ground-slope-down",
      });
    }
  }
  return polygons;
}

class GamePhysics {
  constructor(course) {
    this.course = course;
    this.world = new RAPIER.World({ x: 0, y: GRAVITY });
    this.world.integrationParameters.dt = FIXED_DT;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.colliderTypes = new Map();
    this.grounded = false;
    this.loadMapColliders();
    this.createBall();
  }

  createCollider(description, body, type) {
    const collider = this.world.createCollider(description, body);
    this.colliderTypes.set(collider.handle, type);
    return collider;
  }

  loadMapColliders() {
    const { width, height, tilemapData, mergedColliders } = this.course;
    const byType = {};
    for (const collider of mergedColliders) {
      (byType[collider.type] ||= []).push(collider);
    }

    if (byType.solid) {
      const points = createVoxelData(byType.solid, width, height);
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const description = RAPIER.ColliderDesc.voxels(points, {
        x: VOXEL_SIZE,
        y: VOXEL_SIZE,
      })
        .setContactForceEventThreshold(1e6)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      this.createCollider(description, body, "solid");
    }

    if (byType.ice) {
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      for (const collider of byType.ice) {
        const halfWidth = (collider.width * TILE_PX + 0.08) / 2 / PX_PER_METER;
        const halfHeight = (collider.height * TILE_PX + 0.08) / 2 / PX_PER_METER;
        const centerX =
          (collider.x * TILE_PX + (collider.width * TILE_PX) / 2) / PX_PER_METER;
        const centerY =
          (collider.y * TILE_PX + (collider.height * TILE_PX) / 2) / PX_PER_METER;
        const description = RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight)
          .setTranslation(centerX, centerY)
          .setFriction(0)
          .setContactForceEventThreshold(1e6)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
        this.createCollider(description, body, "ice");
      }
    }

    for (const collider of byType.water || []) {
      const halfWidth = (collider.width * TILE_PX + 0.08) / 2 / PX_PER_METER;
      const halfHeight = (collider.height * TILE_PX + 0.08) / 2 / PX_PER_METER;
      const centerX =
        (collider.x * TILE_PX + (collider.width * TILE_PX) / 2) / PX_PER_METER;
      const centerY =
        (collider.y * TILE_PX + (collider.height * TILE_PX) / 2) / PX_PER_METER;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const description = RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight)
        .setTranslation(centerX, centerY)
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      this.createCollider(description, body, "water");
    }

    for (const collider of byType.rough || []) {
      const halfWidth =
        (collider.width * TILE_PX - 16 + 0.08) / 2 / PX_PER_METER;
      const halfHeight =
        (collider.height * TILE_PX * 0.6 + 0.08) / 2 / PX_PER_METER;
      const centerX =
        (collider.x * TILE_PX + (collider.width * TILE_PX) / 2) / PX_PER_METER;
      const centerY =
        (collider.y * TILE_PX + (collider.height * TILE_PX) / 2) /
          PX_PER_METER +
        (0.4 * collider.height * TILE_PX) / 2 / PX_PER_METER;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const description = RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight)
        .setTranslation(centerX, centerY)
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      this.createCollider(description, body, "rough");
    }

    const polygons = [
      ...createDiagonalPolygons(tilemapData, width, height),
      ...createGroundSlopePolygons(tilemapData, width, height),
    ];
    for (const polygon of polygons) {
      const vertices = new Float32Array(
        polygon.vertices.map((value) => value / PX_PER_METER),
      );
      const description = RAPIER.ColliderDesc.convexHull(vertices)
        ?.setContactForceEventThreshold(1e6)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      if (!description) continue;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      this.createCollider(description, body, polygon.type);
    }
  }

  createBall() {
    const bodyDescription = RAPIER.RigidBodyDesc.dynamic()
      .setLinearDamping(DEFAULT_DAMPING)
      .setAngularDamping(15)
      .setCanSleep(false)
      .setCcdEnabled(true);
    this.ball = this.world.createRigidBody(bodyDescription);
    const colliderDescription = RAPIER.ColliderDesc.ball(BALL_RADIUS)
      .setRestitution(RESTITUTION)
      .setFriction(0.1)
      .setContactForceEventThreshold(1e6);
    this.world.createCollider(colliderDescription, this.ball);
  }

  reset(initial) {
    const position = {
      x: initial.x / PX_PER_METER,
      y: initial.y / PX_PER_METER,
    };
    this.grounded = false;
    this.ball.setTranslation(position, true);
    this.ball.setLinvel({ x: 0, y: 0 }, true);
    this.ball.setAngvel(0, true);
    this.ball.setLinearDamping(DEFAULT_DAMPING);
    this.ball.collider(0)?.setRestitution(RESTITUTION);
    for (let index = 0; index < 5; index += 1) {
      this.world.step(this.eventQueue);
      this.eventQueue.drainCollisionEvents(() => {});
    }
    this.ball.setTranslation(position, true);
    this.ball.setLinvel({ x: initial.vx, y: initial.vy }, true);
    this.ball.setAngvel(0, true);
  }

  isSlowBall() {
    const velocity = this.ball.linvel();
    const speed = Math.hypot(velocity.x, velocity.y);
    this.ball.setLinearDamping(
      speed < 0.8 && speed > 0.1 ? 0.1 : DEFAULT_DAMPING,
    );
    return speed < 0.5 && this.grounded;
  }

  updateGrounded() {
    this.grounded = false;
    const ballCollider = this.ball.collider(0);
    if (!ballCollider) return;
    this.world.narrowPhase.contactPairsWith(ballCollider.handle, (otherHandle) => {
      const type = this.colliderTypes.get(otherHandle);
      if (type !== "solid" && type !== "ice") return;
      const otherCollider = this.world.getCollider(otherHandle);
      this.world.contactPair(ballCollider, otherCollider, (manifold) => {
        if (manifold.numContacts() > 0 && Math.abs(manifold.normal().y) > 0.5) {
          this.grounded = true;
        }
      });
    });
  }

  step(inWater, inRough) {
    const velocity = this.ball.linvel();
    if (inWater) {
      this.ball.applyImpulse({ x: -0.13 * velocity.x, y: -0.13 * velocity.y }, true);
    }
    const slow = this.isSlowBall();
    const roughActivated = slow && inRough;
    if (inRough && !roughActivated && !slow) {
      this.ball.applyImpulse({ x: -0.2 * velocity.x, y: -0.2 * velocity.y }, true);
    }
    this.ball.setLinearDamping(inWater ? 2 : inRough && !roughActivated ? 4 : DEFAULT_DAMPING);
    this.ball.collider(0)?.setRestitution(
      inRough && !roughActivated ? 0.3 : RESTITUTION,
    );

    this.world.step(this.eventQueue);
    let waterStarted = false;
    let roughStarted = false;
    this.eventQueue.drainCollisionEvents((first, second, started) => {
      const firstCollider = this.world.getCollider(first);
      const secondCollider = this.world.getCollider(second);
      const firstParent = firstCollider.parent();
      const secondParent = secondCollider.parent();
      if (firstParent !== this.ball && secondParent !== this.ball) return;
      const otherHandle = firstParent === this.ball ? second : first;
      const otherCollider = firstParent === this.ball ? secondCollider : firstCollider;
      if (!otherCollider.isSensor() || !started) return;
      const type = this.colliderTypes.get(otherHandle);
      if (type === "water") waterStarted = true;
      if (type === "rough") roughStarted = true;
    });
    this.updateGrounded();
    return { waterStarted, roughStarted };
  }
}

function createCourse(mapData) {
  if (!physicsInitialized) {
    throw new Error("Trajectory physics is not initialized; await core.ready first");
  }
  const normalized = normalizeMapData(mapData);
  return {
    ...normalized,
    mergedColliders: createMergedColliders(
      normalized.tilemapData,
      normalized.width,
      normalized.height,
      true,
      IGNORED_TILES,
    ),
    simulator: null,
    isRoughAtWorld(worldX, worldY) {
      const x = Math.floor(worldX / TILE_PX);
      const y = Math.floor(worldY / TILE_PX);
      return TILE_TYPES[this.tilemapData[y]?.[x]] === "rough";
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

function canBeginAim({ distance, hitRadius }) {
  return distance <= hitRadius;
}

function controlledShot({
  strengthPercent,
  angleDegrees,
  ballX,
  ballY,
  viewportHeight,
  inRough = false,
}) {
  const strength = clamp(strengthPercent, 0, 100) / 100;
  const angle = ((angleDegrees % 360) + 360) % 360;
  const radians = (angle * Math.PI) / 180;
  const launchX = Math.cos(radians);
  const launchY = -Math.sin(radians);
  const viewportScale = viewportHeight / 672;
  const maxDrag = 150 * viewportScale * (inRough ? 0.5 : 1);
  const dragDistance = maxDrag * strength;
  const pointerX = ballX - launchX * dragDistance;
  const pointerY = ballY - launchY * dragDistance;
  const shot = shotFromDrag({
    ballX,
    ballY,
    pointerX,
    pointerY,
    viewportHeight,
    inRough,
  });
  return {
    ...shot,
    strengthPercent: strength * 100,
    angleDegrees: angle,
    pointerX,
    pointerY,
  };
}

function shotVelocityForControls({ strengthPercent, angleDegrees, inRough = false }) {
  const strength = clamp(strengthPercent, 0, 100) / 100;
  const angle = ((angleDegrees % 360) + 360) % 360;
  const radians = (angle * Math.PI) / 180;
  const effectivePower = strength * (inRough ? 0.6 : 1);
  const speed = 45 * Math.pow(effectivePower, 1.2);
  return {
    vx: Math.cos(radians) * speed,
    vy: -Math.sin(radians) * speed,
    power: effectivePower,
    strengthPercent: strength * 100,
    angleDegrees: angle,
  };
}

function progressiveAngleSamples(totalSamples = 1600) {
  const target = Math.max(0, Math.floor(totalSamples));
  const angles = [];
  const append = (angle) => {
    if (angles.length < target) angles.push(angle);
  };

  for (let angle = 0; angle < 360; angle += 1) append(angle);
  for (let angle = 0; angle < 360; angle += 1) append(angle + 0.5);
  for (let angle = 0; angle < 360; angle += 1) {
    append(angle + 0.25);
    append(angle + 0.75);
  }

  const remaining = target - angles.length;
  for (let index = 0; index < remaining; index += 1) {
    append((index * 360) / remaining + 0.125);
  }
  return angles;
}

function simulateShot(initial, course, options = {}) {
  const duration = options.duration ?? 10;
  const sampleEvery = options.sampleEvery ?? 5;
  const maxSteps = Math.min(9000, Math.ceil(duration / FIXED_DT));
  const simulator = course.simulator || (course.simulator = new GamePhysics(course));
  simulator.reset(initial);

  const points = [{ x: initial.x, y: initial.y, bounce: false }];
  let previousVelocity = { x: initial.vx, y: initial.vy };
  let inWater = false;
  let inRough = false;
  let pendingBounce = false;
  let pendingWater = false;
  let bounceCount = 0;
  let settledFrames = 0;
  let reason = "duration";

  for (let step = 1; step <= maxSteps; step += 1) {
    const events = simulator.step(inWater, inRough);
    inWater = events.waterStarted;
    inRough = events.roughStarted;
    const velocity = simulator.ball.linvel();
    const previousSpeed = Math.hypot(previousVelocity.x, previousVelocity.y);
    const directionDot =
      velocity.x * previousVelocity.x + velocity.y * previousVelocity.y;
    if (directionDot < 0 && previousSpeed > 1.5) {
      pendingBounce = true;
      bounceCount += 1;
    }
    previousVelocity = { x: velocity.x, y: velocity.y };
    if (events.waterStarted) pendingWater = true;

    if (step % sampleEvery === 0 || pendingBounce || pendingWater) {
      const position = simulator.ball.translation();
      points.push({
        x: position.x * PX_PER_METER,
        y: position.y * PX_PER_METER,
        bounce: pendingBounce,
        water: pendingWater,
      });
      pendingBounce = false;
      pendingWater = false;
    }

    if (events.waterStarted && options.stopAtWater !== false) {
      reason = "water";
      break;
    }

    const speed = Math.hypot(velocity.x, velocity.y);
    if (speed < 0.5 && simulator.grounded) {
      settledFrames += 1;
      if (settledFrames >= 5) {
        reason = "stopped";
        break;
      }
    } else {
      settledFrames = 0;
    }
  }

  return { points, bounceCount, reason };
}

const api = {
  ready,
  constants: {
    TILE_PX,
    PX_PER_METER,
    VOXEL_SIZE,
    BALL_RADIUS,
    BALL_RADIUS_PX,
    BALL_VISUAL_RADIUS_PX,
    GRAVITY,
    DEFAULT_DAMPING,
    RESTITUTION,
    FIXED_DT,
    RAPIER_VERSION: "0.19.3",
  },
  createCourse,
  createEditorMapData,
  createGroundSlopePolygons,
  createMergedColliders,
  canBeginAim,
  controlledShot,
  normalizeMapData,
  progressiveAngleSamples,
  shotVelocityForControls,
  shotFromDrag,
  simulateShot,
};

globalThis.__KHGTrajectoryCore = api;
export default api;
