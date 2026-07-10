(function installTrajectoryOverlay() {
  "use strict";

  if (window.__KHG_TRAJECTORY_INSTALLED__) return;
  window.__KHG_TRAJECTORY_INSTALLED__ = true;

  const core = window.__KHGTrajectoryCore;
  if (!core) return;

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
    // Existing non-configurable globals remain readable directly.
  }

  let course = null;
  let overlay = null;
  let context = null;
  let panel = null;
  let controls = null;
  let enabled = true;
  let aiming = false;
  let pointer = null;
  let animationFrame = 0;
  let lastLoadedMap = null;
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
      updatePanelState();
    })
    .catch((error) => {
      physicsError = error;
      console.error("[KHG Trajectory] Rapier failed to initialize", error);
      updatePanelState();
    });

  function acceptMapData(mapData, label = "course") {
    if (!physicsReady) {
      pendingMap = { mapData, label };
      lastLoadedMap = label;
      updatePanelState();
      return;
    }
    try {
      course = core.createCourse(mapData);
      lastLoadedMap = label;
      if (controls) controls.initialPreviewRendered = false;
      updatePanelState();
    } catch (error) {
      console.debug("[KHG Trajectory] Could not read map data", error);
    }
  }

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
      // Map observation must never interfere with the game's request.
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

    createShotPanel();
    resizeOverlay();
    updatePanelState();
  }

  function createShotPanel() {
    panel = document.createElement("section");
    panel.id = "khg-shot-control-panel";
    Object.assign(panel.style, {
      position: "fixed",
      left: "12px",
      bottom: "12px",
      zIndex: "9001",
      width: "232px",
      maxHeight: "calc(100vh - 24px)",
      overflowY: "auto",
      boxSizing: "border-box",
      padding: "13px",
      border: "1px solid rgba(255,255,255,.35)",
      borderRadius: "16px",
      color: "white",
      background: "rgba(10,20,10,.92)",
      boxShadow: "0 8px 26px rgba(0,0,0,.45)",
      font: "600 12px/1.3 system-ui, sans-serif",
      userSelect: "none",
      backdropFilter: "blur(8px)",
    });
    panel.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <strong style="font-size:15px">Shot Control</strong>
        <label style="display:flex;align-items:center;gap:5px;font-size:11px;opacity:.85">
          <input id="khg-path-enabled" type="checkbox" checked style="accent-color:#65d67b"> Path
        </label>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
        <label for="khg-strength-range">Strength</label>
        <span style="font-size:10px;opacity:.65">0.001% steps</span>
      </div>
      <input id="khg-strength-range" type="range" min="10.001" max="100" step="0.001" value="50"
        style="width:100%;margin:0 0 6px;accent-color:#65d67b">
      <div style="display:grid;grid-template-columns:36px 1fr 36px;gap:6px;align-items:center;margin-bottom:12px">
        <button id="khg-strength-down" type="button" title="Decrease strength by 0.001%" style="padding:6px;border:0;border-radius:7px;background:#ffffff1f;color:white;cursor:pointer">−</button>
        <div style="display:flex;align-items:center;justify-content:center;gap:3px">
          <input id="khg-strength-number" type="number" min="10.001" max="100" step="0.001" value="50.000"
            style="width:78px;padding:5px;border:1px solid #ffffff42;border-radius:6px;background:#071107;color:white;text-align:right">
          <span>%</span>
        </div>
        <button id="khg-strength-up" type="button" title="Increase strength by 0.001%" style="padding:6px;border:0;border-radius:7px;background:#ffffff1f;color:white;cursor:pointer">+</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
        <label for="khg-zoom-range">Zoom</label>
        <span id="khg-zoom-value" style="font-variant-numeric:tabular-nums">1.00×</span>
      </div>
      <input id="khg-zoom-range" type="range" min="0.35" max="1" step="0.01" value="1"
        style="width:100%;margin:0 0 3px;accent-color:#6bbcff">
      <div style="display:flex;justify-content:space-between;margin-bottom:12px;font-size:9px;opacity:.6">
        <span>0.35× wide</span><span>1× close</span>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px">
        <span>Angle</span><span style="font-size:10px;opacity:.65">0° right · 90° up</span>
      </div>
      <div id="khg-angle-dial" role="slider" tabindex="0" aria-label="Shot angle" aria-valuemin="0" aria-valuemax="359.9" aria-valuenow="90"
        style="position:relative;width:118px;height:118px;margin:0 auto 9px;border:2px solid #ffffff55;border-radius:50%;background:radial-gradient(circle,#18351d 0 12%,#0a180d 13% 100%);cursor:crosshair;touch-action:none;box-shadow:inset 0 0 18px #0008">
        <span style="position:absolute;top:3px;left:50%;transform:translateX(-50%);font-size:9px;opacity:.7">90°</span>
        <span style="position:absolute;right:4px;top:50%;transform:translateY(-50%);font-size:9px;opacity:.7">0°</span>
        <span style="position:absolute;bottom:3px;left:50%;transform:translateX(-50%);font-size:9px;opacity:.7">270°</span>
        <span style="position:absolute;left:4px;top:50%;transform:translateY(-50%);font-size:9px;opacity:.7">180°</span>
        <div id="khg-angle-arm" style="position:absolute;left:50%;top:50%;width:47px;height:3px;border-radius:3px;background:#ffd34d;transform-origin:0 50%;transform:rotate(-90deg);box-shadow:0 0 7px #ffd34daa"></div>
        <div style="position:absolute;left:50%;top:50%;width:10px;height:10px;border-radius:50%;background:white;transform:translate(-50%,-50%)"></div>
      </div>
      <div style="display:grid;grid-template-columns:36px 1fr 36px;gap:6px;align-items:center;margin-bottom:11px">
        <button id="khg-angle-down" type="button" title="Decrease angle by 0.1°" style="padding:6px;border:0;border-radius:7px;background:#ffffff1f;color:white;cursor:pointer">−</button>
        <div style="display:flex;align-items:center;justify-content:center;gap:3px">
          <input id="khg-angle-number" type="number" min="0" max="359.99" step="0.01" value="90.00"
            style="width:72px;padding:5px;border:1px solid #ffffff42;border-radius:6px;background:#071107;color:white;text-align:right">
          <span>°</span>
        </div>
        <button id="khg-angle-up" type="button" title="Increase angle by 0.1°" style="padding:6px;border:0;border-radius:7px;background:#ffffff1f;color:white;cursor:pointer">+</button>
      </div>
      <button id="khg-fire" type="button"
        style="width:100%;padding:10px;border:0;border-radius:10px;background:#ef9f24;color:#201000;font:800 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 3px 10px #0005">FIRE</button>
      <div id="khg-control-status" style="margin-top:7px;min-height:14px;text-align:center;font-size:10px;opacity:.72">Loading physics…</div>
    `;
    document.documentElement.appendChild(panel);

    controls = {
      power: 50,
      angle: 90,
      zoom: 1,
      initialPreviewRendered: false,
      pathToggle: panel.querySelector("#khg-path-enabled"),
      strengthRange: panel.querySelector("#khg-strength-range"),
      strengthNumber: panel.querySelector("#khg-strength-number"),
      strengthDown: panel.querySelector("#khg-strength-down"),
      strengthUp: panel.querySelector("#khg-strength-up"),
      zoomRange: panel.querySelector("#khg-zoom-range"),
      zoomValue: panel.querySelector("#khg-zoom-value"),
      angleDial: panel.querySelector("#khg-angle-dial"),
      angleArm: panel.querySelector("#khg-angle-arm"),
      angleNumber: panel.querySelector("#khg-angle-number"),
      angleDown: panel.querySelector("#khg-angle-down"),
      angleUp: panel.querySelector("#khg-angle-up"),
      fire: panel.querySelector("#khg-fire"),
      status: panel.querySelector("#khg-control-status"),
    };

    for (const eventName of [
      "mousedown",
      "mouseup",
      "mousemove",
      "click",
      "pointerdown",
      "pointermove",
      "pointerup",
      "touchstart",
      "touchmove",
      "touchend",
    ]) {
      panel.addEventListener(eventName, (event) => event.stopPropagation());
    }

    controls.strengthRange.addEventListener("input", () =>
      setStrength(controls.strengthRange.value),
    );
    controls.strengthNumber.addEventListener("input", () =>
      setStrength(controls.strengthNumber.value),
    );
    controls.strengthDown.addEventListener("click", () => setStrength(controls.power - 0.001));
    controls.strengthUp.addEventListener("click", () => setStrength(controls.power + 0.001));
    controls.zoomRange.addEventListener("input", () => setZoom(controls.zoomRange.value));
    controls.angleNumber.addEventListener("input", () =>
      setAngle(controls.angleNumber.value),
    );
    controls.angleDown.addEventListener("click", () => setAngle(controls.angle - 0.1));
    controls.angleUp.addEventListener("click", () => setAngle(controls.angle + 0.1));
    controls.pathToggle.addEventListener("change", () => {
      enabled = controls.pathToggle.checked;
      if (enabled) renderControlTrajectory();
      else clearOverlay();
    });
    controls.fire.addEventListener("click", fireControlledShot);

    let dialDragging = false;
    const updateDialFromPointer = (event) => {
      const rect = controls.angleDial.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const angle = (Math.atan2(centerY - event.clientY, event.clientX - centerX) * 180) / Math.PI;
      setAngle(angle);
    };
    controls.angleDial.addEventListener("pointerdown", (event) => {
      dialDragging = true;
      controls.angleDial.setPointerCapture?.(event.pointerId);
      updateDialFromPointer(event);
    });
    controls.angleDial.addEventListener("pointermove", (event) => {
      if (dialDragging) updateDialFromPointer(event);
    });
    controls.angleDial.addEventListener("pointerup", () => {
      dialDragging = false;
    });
    controls.angleDial.addEventListener("pointercancel", () => {
      dialDragging = false;
    });
    controls.angleDial.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      setAngle(controls.angle + (event.key === "ArrowRight" ? 0.1 : -0.1));
    });

    const storedZoom = Number(window.localStorage?.getItem("khg_default_zoom"));
    controls.zoom = [1, 0.5, 0.35].includes(storedZoom) ? storedZoom : 1;
    controls.zoomRange.value = String(controls.zoom);
    controls.zoomValue.textContent = `${controls.zoom.toFixed(2)}×`;
  }

  function setStrength(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    controls.power = Math.max(10.001, Math.min(100, parsed));
    controls.strengthRange.value = String(controls.power);
    controls.strengthNumber.value = controls.power.toFixed(3);
    renderControlTrajectory();
  }

  function setAngle(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    controls.angle = ((parsed % 360) + 360) % 360;
    controls.angleNumber.value = controls.angle.toFixed(2);
    controls.angleDial.setAttribute("aria-valuenow", controls.angle.toFixed(2));
    controls.angleArm.style.transform = `rotate(${-controls.angle}deg)`;
    renderControlTrajectory();
  }

  function setZoom(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    controls.zoom = Math.max(0.35, Math.min(1, parsed));
    controls.zoomRange.value = String(controls.zoom);
    controls.zoomValue.textContent = `${controls.zoom.toFixed(2)}×`;
    window.gameplayUICallbacks?.onZoomChange?.(controls.zoom);
    renderControlTrajectory();
  }

  function updatePanelState(message) {
    if (!controls) return;
    const ball = ballState();
    const readyToShoot = Boolean(physicsReady && course && ball && !physicsError);
    panel.style.display = course || pendingMap ? "block" : "none";
    controls.fire.disabled = !readyToShoot;
    controls.fire.style.opacity = readyToShoot ? "1" : ".45";
    controls.fire.style.cursor = readyToShoot ? "pointer" : "not-allowed";
    controls.status.textContent = message
      ? message
      : physicsError
        ? "Physics failed to initialize"
        : readyToShoot
          ? `${controls.power.toFixed(3)}% · ${controls.angle.toFixed(2)}°`
          : "Loading game state…";
    controls.status.dataset.map = lastLoadedMap || "";
    if (readyToShoot && !controls.initialPreviewRendered) {
      controls.initialPreviewRendered = true;
      requestAnimationFrame(renderControlTrajectory);
    }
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
      aimX: rect.left + rect.width / 2,
      aimY: rect.top + rect.height / 2,
      canvas,
      model,
      rect,
    };
  }

  function worldToScreen(point, ball) {
    const transformed = ball.model.parent.toGlobal({ x: point.x, y: point.y });
    return { x: ball.rect.left + transformed.x, y: ball.rect.top + transformed.y };
  }

  function controlShotForBall(ball) {
    return core.controlledShot({
      strengthPercent: controls.power,
      angleDegrees: controls.angle,
      ballX: ball.aimX,
      ballY: ball.aimY,
      viewportHeight: window.innerHeight,
      inRough: course.isRoughAtWorld(ball.worldX, ball.worldY),
    });
  }

  function renderControlTrajectory() {
    if (!controls || !course || !enabled) {
      clearOverlay();
      return;
    }
    const ball = ballState();
    if (!ball) return;
    const controlled = controlShotForBall(ball);
    renderTrajectory(controlled.pointerX, controlled.pointerY, true);
    updatePanelState();
  }

  function renderTrajectory(clientX, clientY, forced = false) {
    animationFrame = 0;
    clearOverlay();
    if (!enabled || (!aiming && !forced) || !course) return;
    const ball = ballState();
    if (!ball) return;
    const shot = core.shotFromDrag({
      ballX: ball.aimX,
      ballY: ball.aimY,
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
    context.strokeStyle = "rgba(255,255,255,.12)";
    drawPath(screenPoints);
    context.stroke();

    context.setLineDash([5, 8]);
    context.lineWidth = 5;
    context.strokeStyle = "rgba(0,0,0,.42)";
    drawPath(screenPoints);
    context.stroke();
    context.lineWidth = 2.5;
    context.strokeStyle = "rgba(255,255,255,.95)";
    drawPath(screenPoints);
    context.stroke();
    context.setLineDash([]);

    for (const point of screenPoints) {
      if (!point.bounce && !point.water) continue;
      context.beginPath();
      context.arc(point.x, point.y, physicalRadius, 0, Math.PI * 2);
      context.fillStyle = point.water
        ? "rgba(85,207,255,.22)"
        : "rgba(255,211,77,.18)";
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

  function drawPath(points) {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
      context.lineTo(points[index].x, points[index].y);
    }
  }

  function scheduleRender(clientX, clientY) {
    pointer = { x: clientX, y: clientY };
    if (animationFrame) return;
    animationFrame = requestAnimationFrame(() => renderTrajectory(pointer.x, pointer.y));
  }

  function beginAim(clientX, clientY) {
    const ball = ballState();
    if (!ball) return;
    const hitRadius = Math.max(28, 36 * (window.innerHeight / 672));
    if (
      !core.canBeginAim({
        distance: Math.hypot(clientX - ball.screenX, clientY - ball.screenY),
        hitRadius,
      })
    ) {
      return;
    }
    aiming = true;
    if (enabled && course) scheduleRender(clientX, clientY);
  }

  function endAim() {
    if (!aiming) return;
    aiming = false;
    pointer = null;
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    clearOverlay();
  }

  function fireControlledShot() {
    const ball = ballState();
    if (!ball || !course || !physicsReady) return;
    const controlled = controlShotForBall(ball);
    if (!controlled.power) {
      updatePanelState("Choose strength above 0%");
      return;
    }

    const pointerInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons: 1,
      clientX: ball.screenX,
      clientY: ball.screenY,
    };
    const PointerConstructor = window.PointerEvent || window.MouseEvent;
    ball.canvas.dispatchEvent(new PointerConstructor("pointerdown", pointerInit));
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        bubbles: true,
        cancelable: true,
        view: window,
        buttons: 1,
        clientX: controlled.pointerX,
        clientY: controlled.pointerY,
      }),
    );
    window.dispatchEvent(
      new MouseEvent("mouseup", {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
        buttons: 0,
        clientX: controlled.pointerX,
        clientY: controlled.pointerY,
      }),
    );
    ball.canvas.dispatchEvent(
      new PointerConstructor("pointerup", {
        ...pointerInit,
        buttons: 0,
        clientX: controlled.pointerX,
        clientY: controlled.pointerY,
      }),
    );
    clearOverlay();
    controls.initialPreviewRendered = true;
    updatePanelState(`Fired ${controls.power.toFixed(1)}% at ${controls.angle.toFixed(2)}°`);
  }

  function touchPoint(event) {
    const touch = event.touches[0] || event.changedTouches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  window.addEventListener(
    "mousedown",
    (event) => {
      if (event.button === 0) beginAim(event.clientX, event.clientY);
    },
    true,
  );
  window.addEventListener(
    "mousemove",
    (event) => {
      if (aiming) scheduleRender(event.clientX, event.clientY);
    },
    true,
  );
  window.addEventListener(
    "mouseup",
    () => {
      if (aiming) endAim();
    },
    true,
  );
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
  window.addEventListener("blur", endAim);
  window.addEventListener("resize", () => {
    resizeOverlay();
    endAim();
    if (controls) controls.initialPreviewRendered = false;
    updatePanelState();
  });
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        event.key.toLowerCase() === "t" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        enabled = !enabled;
        if (controls) controls.pathToggle.checked = enabled;
        if (enabled) renderControlTrajectory();
        else clearOverlay();
      }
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
      updatePanelState();
      const customMapReady = wrappedNow || Boolean(window.playCustomMap?.__trajectoryWrapped);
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
