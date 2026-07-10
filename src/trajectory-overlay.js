(function installTrajectoryOverlay() {
  "use strict";

  if (window.__KHG_TRAJECTORY_INSTALLED__) return;
  window.__KHG_TRAJECTORY_INSTALLED__ = true;

  const core = window.__KHGTrajectoryCore;
  if (!core) return;

  // Keep a stable reference even if a future game build removes its debug
  // global after initialization.
  let capturedGameBall = window.gameBall;
  try {
    Object.defineProperty(window, "gameBall", {
      configurable: true,
      get() {
        return capturedGameBall;
      },
      set(value) {
        capturedGameBall = value;
      },
    });
  } catch {
    // Existing non-configurable globals are still readable directly.
  }

  let course = null;
  let overlay = null;
  let context = null;
  let status = null;
  let enabled = true;
  let aiming = false;
  let pointer = null;
  let animationFrame = 0;
  let lastLoadedMap = null;
  let precisionHeld = false;
  let rawPointer = null;
  let physicsReady = false;
  let physicsError = null;
  let pendingMap = null;

  core.ready
    .then(() => {
      physicsReady = true;
      if (pendingMap) {
        const { mapData, label } = pendingMap;
        pendingMap = null;
        acceptMapData(mapData, label);
      }
      updateStatus();
    })
    .catch((error) => {
      physicsError = error;
      console.error("[KHG Trajectory] Rapier failed to initialize", error);
      updateStatus();
    });

  function acceptMapData(mapData, label = "course") {
    if (!physicsReady) {
      pendingMap = { mapData, label };
      lastLoadedMap = label;
      updateStatus();
      return;
    }
    try {
      course = core.createCourse(mapData);
      lastLoadedMap = label;
      updateStatus();
    } catch (error) {
      console.debug("[KHG Trajectory] Could not read map data", error);
    }
  }

  // Capture map responses before the game consumes them. This also keeps the
  // preview in sync when challenge or bonus holes replace the daily map.
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function trajectoryAwareFetch(...args) {
    const response = await nativeFetch(...args);
    try {
      const input = args[0];
      const url = typeof input === "string" ? input : input?.url;
      if (url && /(?:^|\/)tilemap\/map-\d+\.json(?:\?|$)/.test(url)) {
        response
          .clone()
          .json()
          .then((data) => acceptMapData(data, url))
          .catch(() => {});
      }
    } catch {
      // The add-on must never interfere with the game's network requests.
    }
    return response;
  };

  function createUi() {
    if (overlay || !document.documentElement) return;

    overlay = document.createElement("canvas");
    overlay.id = "khg-trajectory-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      inset: "0",
      width: "100vw",
      height: "100vh",
      pointerEvents: "none",
      zIndex: "9000",
    });
    document.documentElement.appendChild(overlay);
    context = overlay.getContext("2d");

    status = document.createElement("button");
    status.id = "khg-trajectory-toggle";
    status.type = "button";
    status.title = "Toggle trajectory preview (T)";
    Object.assign(status.style, {
      position: "fixed",
      left: "12px",
      bottom: "12px",
      zIndex: "9001",
      border: "1px solid rgba(255,255,255,.45)",
      borderRadius: "999px",
      padding: "7px 11px",
      color: "white",
      background: "rgba(10,20,10,.78)",
      boxShadow: "0 2px 10px rgba(0,0,0,.35)",
      font: "700 12px/1.2 system-ui, sans-serif",
      cursor: "pointer",
    });
    status.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      enabled = !enabled;
      aiming = false;
      clearOverlay();
      updateStatus();
    });
    document.documentElement.appendChild(status);

    resizeOverlay();
    updateStatus();
  }

  function updateStatus() {
    if (!status) return;
    status.textContent = precisionHeld
      ? `Precision: ${Math.round(core.constants.PRECISION_SENSITIVITY * 100)}% (Shift)`
      : !enabled
        ? "Trajectory: OFF"
        : physicsError
          ? "Trajectory: physics error"
          : course
            ? "Trajectory: ON · hold Shift for precision"
            : "Trajectory: loading physics…";
    status.style.opacity = enabled ? "1" : ".65";
    status.style.background = precisionHeld
      ? "rgba(75, 55, 5, .9)"
      : "rgba(10, 20, 10, .78)";
    status.dataset.map = lastLoadedMap || "";
  }

  function resizeOverlay() {
    if (!overlay) return;
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    const width = Math.round(window.innerWidth * pixelRatio);
    const height = Math.round(window.innerHeight * pixelRatio);
    if (overlay.width !== width || overlay.height !== height) {
      overlay.width = width;
      overlay.height = height;
    }
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function clearOverlay() {
    if (!context || !overlay) return;
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  function gameCanvas() {
    return document.querySelector("#canvas-container canvas");
  }

  function ballState() {
    const model = (capturedGameBall || window.gameBall)?.Model;
    const canvas = gameCanvas();
    if (!model?.parent || !canvas || model.visible === false) return null;

    let globalPoint;
    try {
      globalPoint = model.parent.toGlobal({ x: model.x, y: model.y });
    } catch {
      return null;
    }

    const rect = canvas.getBoundingClientRect();
    return {
      worldX: model.x,
      worldY: model.y,
      screenX: rect.left + globalPoint.x,
      screenY: rect.top + globalPoint.y,
      canvas,
      model,
      rect,
    };
  }

  function worldToScreen(point, ball) {
    const transformed = ball.model.parent.toGlobal({ x: point.x, y: point.y });
    return {
      x: ball.rect.left + transformed.x,
      y: ball.rect.top + transformed.y,
    };
  }

  function renderTrajectory(clientX, clientY) {
    animationFrame = 0;
    clearOverlay();
    if (!enabled || !aiming || !course) return;

    const ball = ballState();
    if (!ball) return;
    const shot = core.shotFromDrag({
      ballX: ball.screenX,
      ballY: ball.screenY,
      pointerX: clientX,
      pointerY: clientY,
      viewportHeight: window.innerHeight,
      inRough: course.isRoughAtWorld(ball.worldX, ball.worldY),
    });
    if (!shot.power) return;

    const result = core.simulateShot(
      { x: ball.worldX, y: ball.worldY, vx: shot.vx, vy: shot.vy },
      course,
      { duration: 10, sampleEvery: 5 },
    );
    const screenPoints = result.points.map((point) => ({
      ...worldToScreen(point, ball),
      bounce: point.bounce,
      water: point.water,
    }));
    if (screenPoints.length < 2) return;

    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";

    // Render the physical footprint as well as the center line. The game uses
    // a 0.3m (15px) Rapier circle, so this translucent tube shows whether the
    // actual ball body clears an obstacle rather than implying a point mass.
    const radiusPoint = worldToScreen(
      { x: ball.worldX + core.constants.BALL_RADIUS_PX, y: ball.worldY },
      ball,
    );
    const physicalRadius = Math.max(
      1,
      Math.hypot(radiusPoint.x - ball.screenX, radiusPoint.y - ball.screenY),
    );
    context.setLineDash([]);
    context.lineWidth = physicalRadius * 2;
    context.strokeStyle = "rgba(255, 255, 255, .12)";
    context.beginPath();
    context.moveTo(screenPoints[0].x, screenPoints[0].y);
    for (let index = 1; index < screenPoints.length; index += 1) {
      context.lineTo(screenPoints[index].x, screenPoints[index].y);
    }
    context.stroke();

    context.setLineDash([5, 8]);
    context.lineWidth = 5;
    context.strokeStyle = "rgba(0, 0, 0, .42)";
    context.beginPath();
    context.moveTo(screenPoints[0].x, screenPoints[0].y);
    for (let index = 1; index < screenPoints.length; index += 1) {
      context.lineTo(screenPoints[index].x, screenPoints[index].y);
    }
    context.stroke();

    context.lineWidth = 2.5;
    context.strokeStyle = "rgba(255, 255, 255, .95)";
    context.beginPath();
    context.moveTo(screenPoints[0].x, screenPoints[0].y);
    for (let index = 1; index < screenPoints.length; index += 1) {
      context.lineTo(screenPoints[index].x, screenPoints[index].y);
    }
    context.stroke();
    context.setLineDash([]);

    for (const point of screenPoints) {
      if (!point.bounce && !point.water) continue;
      context.beginPath();
      context.arc(point.x, point.y, physicalRadius, 0, Math.PI * 2);
      context.fillStyle = point.water
        ? "rgba(85, 207, 255, .22)"
        : "rgba(255, 211, 77, .18)";
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = point.water ? "#55cfff" : "#ffd34d";
      context.stroke();
    }

    const end = screenPoints[screenPoints.length - 1];
    context.beginPath();
    context.arc(end.x, end.y, physicalRadius, 0, Math.PI * 2);
    context.fillStyle = "rgba(255,255,255,.25)";
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = "rgba(255,255,255,.9)";
    context.stroke();
    context.restore();
  }

  function scheduleRender(clientX, clientY) {
    pointer = { x: clientX, y: clientY };
    if (animationFrame) return;
    animationFrame = requestAnimationFrame(() => renderTrajectory(pointer.x, pointer.y));
  }

  function beginAim(clientX, clientY) {
    const ball = ballState();
    if (!ball) return;
    const ballCursor = (capturedGameBall || window.gameBall)?.Ball?.cursor;
    if (ballCursor && !ballCursor.includes("hand_open")) return;
    const hitRadius = Math.max(28, 36 * (window.innerHeight / 672));
    if (Math.hypot(clientX - ball.screenX, clientY - ball.screenY) > hitRadius) return;
    aiming = true;
    rawPointer = { x: clientX, y: clientY };
    if (enabled && course) scheduleRender(clientX, clientY);
  }

  function endAim() {
    aiming = false;
    pointer = null;
    rawPointer = null;
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    clearOverlay();
  }

  function mousePoint(event) {
    return { x: event.clientX, y: event.clientY };
  }

  function adjustedMousePoint(clientX, clientY) {
    if (!precisionHeld) return { x: clientX, y: clientY };
    const ball = ballState();
    if (!ball) return { x: clientX, y: clientY };
    return core.precisionPointer({
      anchorX: ball.screenX,
      anchorY: ball.screenY,
      pointerX: clientX,
      pointerY: clientY,
    });
  }

  function forwardMouseEvent(type, source, point) {
    window.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        button: source.button,
        buttons: source.buttons,
        clientX: point.x,
        clientY: point.y,
        screenX: source.screenX - source.clientX + point.x,
        screenY: source.screenY - source.clientY + point.y,
        ctrlKey: source.ctrlKey,
        shiftKey: source.shiftKey,
        altKey: source.altKey,
        metaKey: source.metaKey,
      }),
    );
  }

  function handleMouseMove(event) {
    if (!event.isTrusted || !aiming) return;
    rawPointer = { x: event.clientX, y: event.clientY };
    const point = adjustedMousePoint(event.clientX, event.clientY);
    scheduleRender(point.x, point.y);
    if (!precisionHeld) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    forwardMouseEvent("mousemove", event, point);
  }

  function handleMouseUp(event) {
    if (!event.isTrusted) {
      endAim();
      return;
    }
    if (aiming && precisionHeld) {
      const point = adjustedMousePoint(event.clientX, event.clientY);
      event.preventDefault();
      event.stopImmediatePropagation();
      forwardMouseEvent("mouseup", event, point);
      return;
    }
    endAim();
  }

  function touchPoint(event) {
    const touch = event.touches[0] || event.changedTouches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  window.addEventListener(
    "mousedown",
    (event) => {
      if (event.button !== 0) return;
      const point = mousePoint(event);
      beginAim(point.x, point.y);
    },
    true,
  );
  window.addEventListener(
    "mousemove",
    handleMouseMove,
    true,
  );
  window.addEventListener("mouseup", handleMouseUp, true);
  window.addEventListener(
    "touchstart",
    (event) => {
      const point = touchPoint(event);
      if (point) beginAim(point.x, point.y);
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    "touchmove",
    (event) => {
      const point = touchPoint(event);
      if (aiming && point) scheduleRender(point.x, point.y);
    },
    { capture: true, passive: true },
  );
  window.addEventListener("touchend", endAim, true);
  window.addEventListener("touchcancel", endAim, true);
  window.addEventListener("blur", () => {
    precisionHeld = false;
    endAim();
    updateStatus();
  });
  window.addEventListener("resize", () => {
    resizeOverlay();
    endAim();
  });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Shift" && !precisionHeld) {
        precisionHeld = true;
        updateStatus();
        if (aiming && rawPointer) {
          const point = adjustedMousePoint(rawPointer.x, rawPointer.y);
          scheduleRender(point.x, point.y);
        }
      }
      if (
        event.key.toLowerCase() === "t" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        enabled = !enabled;
        endAim();
        updateStatus();
      }
    },
    true,
  );
  window.addEventListener(
    "keyup",
    (event) => {
      if (event.key !== "Shift") return;
      precisionHeld = false;
      updateStatus();
      if (aiming && rawPointer) scheduleRender(rawPointer.x, rawPointer.y);
    },
    true,
  );

  function loadInitialMap() {
    const mapNumber = Number(window.__KHG_MAP_NUMBER__);
    if (!Number.isFinite(mapNumber)) return false;
    nativeFetch(`/tilemap/map-${mapNumber}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`Map request failed: ${response.status}`);
        return response.json();
      })
      .then((data) => acceptMapData(data, `map-${mapNumber}`))
      .catch((error) =>
        console.debug("[KHG Trajectory] Initial map load failed", error),
      );
    return true;
  }

  function wrapCustomMapPlayer() {
    const original = window.playCustomMap;
    if (typeof original !== "function" || original.__trajectoryWrapped) return false;
    function wrappedPlayCustomMap(mapData, ...args) {
      acceptMapData(mapData, "custom-map");
      return original.call(this, mapData, ...args);
    }
    wrappedPlayCustomMap.__trajectoryWrapped = true;
    window.playCustomMap = wrappedPlayCustomMap;
    return true;
  }

  function boot() {
    createUi();
    loadInitialMap();
    const timer = window.setInterval(() => {
      createUi();
      if (!course) loadInitialMap();
      const wrappedNow = wrapCustomMapPlayer();
      const customMapReady =
        wrappedNow || Boolean(window.playCustomMap?.__trajectoryWrapped);
      if (course && (capturedGameBall || window.gameBall) && customMapReady) {
        window.clearInterval(timer);
      }
    }, 500);
    window.setTimeout(() => window.clearInterval(timer), 30000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
