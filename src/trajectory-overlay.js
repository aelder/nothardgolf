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
  const SAVED_SHOTS_STORAGE_KEY = "khg_trajectory_saved_shots_v1";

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
      width: "min(272px, calc(100vw - 24px))",
      maxHeight: "calc(100vh - 24px)",
      overflowY: "auto",
      boxSizing: "border-box",
      border: "1px solid rgba(255,255,255,.35)",
      borderRadius: "18px",
      color: "white",
      background: "rgba(9,17,10,.96)",
      boxShadow: "0 8px 26px rgba(0,0,0,.45)",
      font: "600 12px/1.35 system-ui, sans-serif",
      userSelect: "none",
      backdropFilter: "blur(8px)",
    });
    panel.innerHTML = `
      <style>
        #khg-shot-control-panel * { box-sizing: border-box; }
        #khg-shot-control-panel .khg-header {
          display: flex; align-items: center; justify-content: space-between; padding: 14px 15px 12px;
          position: sticky; top: 0; z-index: 2; border-bottom: 1px solid rgba(255,255,255,.12);
          background: rgba(9,17,10,.98);
        }
        #khg-shot-control-panel .khg-title { font-size: 16px; letter-spacing: -.2px; }
        #khg-shot-control-panel .khg-path-toggle {
          display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 999px;
          background: rgba(255,255,255,.08); font-size: 11px; cursor: pointer;
        }
        #khg-shot-control-panel .khg-path-toggle input { margin: 0; accent-color: #65d67b; }
        #khg-shot-control-panel .khg-content { padding: 0 15px 14px; }
        #khg-shot-control-panel .khg-group { padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,.12); }
        #khg-shot-control-panel .khg-section-heading {
          display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 9px;
        }
        #khg-shot-control-panel .khg-section-title { display: flex; align-items: center; gap: 7px; font-size: 13px; }
        #khg-shot-control-panel .khg-section-title::before {
          content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--khg-accent);
          box-shadow: 0 0 8px color-mix(in srgb, var(--khg-accent) 65%, transparent);
        }
        #khg-shot-control-panel .khg-meta { color: rgba(255,255,255,.58); font-size: 10px; white-space: nowrap; }
        #khg-shot-control-panel .khg-value-row {
          display: grid; grid-template-columns: 40px minmax(0,1fr) 40px; gap: 8px; align-items: stretch;
        }
        #khg-shot-control-panel .khg-nudge {
          min-height: 36px; border: 1px solid rgba(255,255,255,.12); border-radius: 9px;
          background: rgba(255,255,255,.12); color: white; font: 800 16px system-ui,sans-serif; cursor: pointer;
        }
        #khg-shot-control-panel .khg-nudge:hover { background: rgba(255,255,255,.2); }
        #khg-shot-control-panel .khg-nudge:active { transform: translateY(1px); }
        #khg-shot-control-panel .khg-value {
          display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 0;
          border: 1px solid color-mix(in srgb, var(--khg-accent) 55%, transparent); border-radius: 9px;
          background: rgba(0,0,0,.28); box-shadow: inset 0 0 0 1px rgba(0,0,0,.15);
        }
        #khg-shot-control-panel .khg-number {
          width: 82px; padding: 7px 2px; border: 0; outline: 0; background: transparent; color: white;
          font: 800 14px/1 system-ui,sans-serif; text-align: right; font-variant-numeric: tabular-nums;
        }
        #khg-shot-control-panel .khg-value:focus-within {
          border-color: var(--khg-accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--khg-accent) 24%, transparent);
        }
        #khg-shot-control-panel .khg-unit { min-width: 16px; color: rgba(255,255,255,.78); }
        #khg-shot-control-panel .khg-hint { margin: 6px 0 9px; color: rgba(255,255,255,.56); font-size: 9.5px; text-align: center; }
        #khg-shot-control-panel .khg-hint strong { color: rgba(255,255,255,.82); font-weight: 700; }
        #khg-shot-control-panel .khg-range { width: 100%; margin: 0; accent-color: var(--khg-accent); cursor: pointer; }
        #khg-shot-control-panel .khg-range-labels {
          display: flex; justify-content: space-between; margin-top: 3px; color: rgba(255,255,255,.5); font-size: 9px;
        }
        #khg-shot-control-panel .khg-select {
          width: 100%; padding: 8px 9px; border: 1px solid rgba(255,255,255,.18); border-radius: 9px;
          outline: 0; background: #111a12; color: white; font: 650 11px system-ui,sans-serif; cursor: pointer;
        }
        #khg-shot-control-panel .khg-select:focus { border-color: var(--khg-accent); }
        #khg-shot-control-panel .khg-preset-actions {
          margin-top: 8px;
        }
        #khg-shot-control-panel .khg-preset-button {
          min-height: 34px; border: 1px solid rgba(255,255,255,.14); border-radius: 9px;
          color: white; font: 800 11px system-ui,sans-serif; cursor: pointer;
        }
        #khg-shot-control-panel .khg-save-shot { background: rgba(176,126,255,.28); border-color: rgba(193,153,255,.52); }
        #khg-shot-control-panel .khg-load-shot { width: 100%; background: rgba(255,255,255,.12); }
        #khg-shot-control-panel .khg-delete-shot {
          display: block; margin: 7px auto 0; padding: 2px 6px; border: 0; background: transparent;
          color: rgba(255,255,255,.5); font: 650 9px system-ui,sans-serif; cursor: pointer;
        }
        #khg-shot-control-panel .khg-preset-button:hover:not(:disabled),
        #khg-shot-control-panel .khg-delete-shot:hover:not(:disabled) { color: white; filter: brightness(1.18); }
        #khg-shot-control-panel button:disabled { opacity: .4; cursor: not-allowed; }
        #khg-shot-control-panel .khg-angle-dial {
          position: relative; width: 126px; height: 126px; margin: 0 auto 10px; border: 2px solid #ffffff55;
          border-radius: 50%; background: radial-gradient(circle,#18351d 0 12%,#071108 13% 100%);
          cursor: crosshair; touch-action: none; box-shadow: inset 0 0 18px #0008, 0 0 0 1px #0008;
        }
        #khg-shot-control-panel .khg-bearing { position: absolute; font-size: 9px; color: rgba(255,255,255,.7); }
        #khg-shot-control-panel .khg-bearing-n { top: 4px; left: 50%; transform: translateX(-50%); }
        #khg-shot-control-panel .khg-bearing-e { right: 5px; top: 50%; transform: translateY(-50%); }
        #khg-shot-control-panel .khg-bearing-s { bottom: 4px; left: 50%; transform: translateX(-50%); }
        #khg-shot-control-panel .khg-bearing-w { left: 5px; top: 50%; transform: translateY(-50%); }
        #khg-shot-control-panel .khg-fire {
          width: 100%; padding: 11px; border: 0; border-radius: 11px; background: #f6a21a;
          color: #201000; font: 850 14px system-ui,sans-serif; letter-spacing: .5px; cursor: pointer;
          box-shadow: 0 3px 10px #0005;
        }
        #khg-shot-control-panel .khg-fire:hover { background: #ffb12b; }
        #khg-shot-control-panel .khg-status {
          margin-top: 7px; min-height: 14px; color: rgba(255,255,255,.64); text-align: center; font-size: 10px;
        }
        #khg-shot-control-panel .khg-footer {
          position: sticky; bottom: 0; z-index: 2; padding: 11px 15px 10px; border-top: 1px solid rgba(255,255,255,.12);
          background: rgba(9,17,10,.98); box-shadow: 0 -8px 16px rgba(0,0,0,.2);
        }
        #khg-shot-control-panel .khg-footer-actions {
          display: grid; grid-template-columns: 94px minmax(0,1fr); gap: 8px;
        }
      </style>
      <header class="khg-header">
        <strong class="khg-title">Shot Control</strong>
        <label class="khg-path-toggle">
          <input id="khg-path-enabled" type="checkbox" checked> Show path
        </label>
      </header>
      <div class="khg-content">
        <section class="khg-group" data-khg-control="strength" style="--khg-accent:#65d67b">
          <div class="khg-section-heading">
            <label class="khg-section-title" for="khg-strength-number">Strength</label>
            <span class="khg-meta">Launch power</span>
          </div>
          <div class="khg-value-row">
            <button id="khg-strength-down" class="khg-nudge" type="button" title="Decrease strength by 0.001%" aria-label="Decrease strength by 0.001%">−</button>
            <div class="khg-value">
              <input id="khg-strength-number" class="khg-number" type="number" min="10.001" max="100" step="0.001" value="50.000" title="Scroll to adjust strength by 0.01%">
              <span class="khg-unit">%</span>
            </div>
            <button id="khg-strength-up" class="khg-nudge" type="button" title="Increase strength by 0.001%" aria-label="Increase strength by 0.001%">+</button>
          </div>
          <p class="khg-hint"><strong>Scroll value ±0.01%</strong> · buttons ±0.001%</p>
          <input id="khg-strength-range" class="khg-range" type="range" min="10.001" max="100" step="0.001" value="50" aria-label="Shot strength">
          <div class="khg-range-labels"><span>10.001% min</span><span>100% max</span></div>
        </section>

        <section class="khg-group" data-khg-control="angle" style="--khg-accent:#ffd34d">
          <div class="khg-section-heading">
            <span class="khg-section-title">Angle</span>
            <span class="khg-meta">0° right · 90° up</span>
          </div>
          <div id="khg-angle-dial" class="khg-angle-dial" role="slider" tabindex="0" aria-label="Shot angle" aria-valuemin="0" aria-valuemax="359.9" aria-valuenow="90">
            <span class="khg-bearing khg-bearing-n">90°</span>
            <span class="khg-bearing khg-bearing-e">0°</span>
            <span class="khg-bearing khg-bearing-s">270°</span>
            <span class="khg-bearing khg-bearing-w">180°</span>
            <div id="khg-angle-arm" style="position:absolute;left:50%;top:50%;width:50px;height:3px;border-radius:3px;background:#ffd34d;transform-origin:0 50%;transform:rotate(-90deg);box-shadow:0 0 7px #ffd34daa"></div>
            <div style="position:absolute;left:50%;top:50%;width:11px;height:11px;border-radius:50%;background:white;transform:translate(-50%,-50%);box-shadow:0 0 0 5px #65d67b24"></div>
          </div>
          <div class="khg-value-row">
            <button id="khg-angle-down" class="khg-nudge" type="button" title="Decrease angle by 0.1°" aria-label="Decrease angle by 0.1°">−</button>
            <div class="khg-value">
              <input id="khg-angle-number" class="khg-number" type="number" min="0" max="359.99" step="0.01" value="90.00">
              <span class="khg-unit">°</span>
            </div>
            <button id="khg-angle-up" class="khg-nudge" type="button" title="Increase angle by 0.1°" aria-label="Increase angle by 0.1°">+</button>
          </div>
          <p class="khg-hint">Dial to aim · buttons ±0.1° · arrow keys ±0.01°</p>
        </section>

        <section class="khg-group" data-khg-control="zoom" style="--khg-accent:#6bbcff">
          <div class="khg-section-heading">
            <label class="khg-section-title" for="khg-zoom-range">View</label>
            <span id="khg-zoom-value" class="khg-meta" style="color:white;font-variant-numeric:tabular-nums">1.00× zoom</span>
          </div>
          <input id="khg-zoom-range" class="khg-range" type="range" min="0.35" max="1" step="0.01" value="1">
          <div class="khg-range-labels"><span>Wide 0.35×</span><span>Close 1×</span></div>
        </section>

        <section class="khg-group" data-khg-control="saved" style="--khg-accent:#c199ff">
          <div class="khg-section-heading">
            <label class="khg-section-title" for="khg-saved-shot-select">Saved shots</label>
            <span id="khg-saved-shot-count" class="khg-meta">0 saved</span>
          </div>
          <select id="khg-saved-shot-select" class="khg-select" aria-label="Saved shots">
            <option value="">No saved shots yet</option>
          </select>
          <div class="khg-preset-actions">
            <button id="khg-load-shot" class="khg-preset-button khg-load-shot" type="button" disabled>LOAD SELECTED</button>
          </div>
          <button id="khg-delete-shot" class="khg-delete-shot" type="button" disabled>Delete selected shot</button>
          <p class="khg-hint" style="margin-bottom:0">Saves strength, angle, view, and starting position</p>
        </section>

      </div>
      <footer class="khg-footer">
        <div class="khg-footer-actions">
          <button id="khg-save-shot" class="khg-preset-button khg-save-shot" type="button">SAVE SHOT</button>
          <button id="khg-fire" class="khg-fire" type="button">FIRE SHOT</button>
        </div>
        <div id="khg-control-status" class="khg-status">Loading physics…</div>
      </footer>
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
      savedShots: loadSavedShots(),
      savedShotSelect: panel.querySelector("#khg-saved-shot-select"),
      savedShotCount: panel.querySelector("#khg-saved-shot-count"),
      saveShot: panel.querySelector("#khg-save-shot"),
      loadShot: panel.querySelector("#khg-load-shot"),
      deleteShot: panel.querySelector("#khg-delete-shot"),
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
    controls.strengthNumber.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.deltaY === 0) return;
        setStrength(controls.power + (event.deltaY < 0 ? 0.01 : -0.01));
      },
      { passive: false },
    );
    controls.strengthDown.addEventListener("click", () => setStrength(controls.power - 0.001));
    controls.strengthUp.addEventListener("click", () => setStrength(controls.power + 0.001));
    controls.zoomRange.addEventListener("input", () => setZoom(controls.zoomRange.value));
    controls.angleNumber.addEventListener("input", () =>
      setAngle(controls.angleNumber.value),
    );
    controls.angleDown.addEventListener("click", () => setAngle(controls.angle - 0.1));
    controls.angleUp.addEventListener("click", () => setAngle(controls.angle + 0.1));
    controls.savedShotSelect.addEventListener("change", updateSavedShotButtons);
    controls.saveShot.addEventListener("click", saveCurrentShot);
    controls.loadShot.addEventListener("click", loadSelectedShot);
    controls.deleteShot.addEventListener("click", deleteSelectedShot);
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
    controls.zoomValue.textContent = `${controls.zoom.toFixed(2)}× zoom`;
    renderSavedShots();
  }

  function loadSavedShots() {
    try {
      const parsed = JSON.parse(window.localStorage?.getItem(SAVED_SHOTS_STORAGE_KEY) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (shot) =>
            shot &&
            typeof shot.id === "string" &&
            Number.isFinite(Number(shot.number)) &&
            Number.isFinite(Number(shot.strength)) &&
            Number.isFinite(Number(shot.angle)) &&
            Number.isFinite(Number(shot.zoom)),
        )
        .slice(-100)
        .map((shot) => ({
          ...shot,
          number: Number(shot.number),
          strength: Number(shot.strength),
          angle: Number(shot.angle),
          zoom: Number(shot.zoom),
        }));
    } catch {
      return [];
    }
  }

  function persistSavedShots() {
    try {
      window.localStorage?.setItem(
        SAVED_SHOTS_STORAGE_KEY,
        JSON.stringify(controls.savedShots),
      );
      return true;
    } catch {
      updatePanelState("Could not save shots in this browser");
      return false;
    }
  }

  function renderSavedShots(preferredId) {
    if (!controls) return;
    const select = controls.savedShotSelect;
    const previousId = preferredId ?? select.value;
    select.replaceChildren();

    if (controls.savedShots.length === 0) {
      const emptyOption = document.createElement("option");
      emptyOption.value = "";
      emptyOption.textContent = "No saved shots yet";
      select.appendChild(emptyOption);
    } else {
      for (const shot of controls.savedShots) {
        const option = document.createElement("option");
        option.value = shot.id;
        option.textContent = `Shot ${shot.number} · ${shot.strength.toFixed(3)}% · ${shot.angle.toFixed(2)}°`;
        option.title = `${shot.map || "Course"} · ${shot.zoom.toFixed(2)}× zoom`;
        select.appendChild(option);
      }
      const selectedId = controls.savedShots.some((shot) => shot.id === previousId)
        ? previousId
        : controls.savedShots.at(-1).id;
      select.value = selectedId;
    }

    const count = controls.savedShots.length;
    controls.savedShotCount.textContent = `${count} saved`;
    updateSavedShotButtons();
  }

  function updateSavedShotButtons() {
    if (!controls) return;
    const hasSelection = controls.savedShots.some(
      (shot) => shot.id === controls.savedShotSelect.value,
    );
    controls.loadShot.disabled = !hasSelection;
    controls.deleteShot.disabled = !hasSelection;
  }

  function saveCurrentShot() {
    const ball = ballState();
    if (!ball || !course || !physicsReady) return;
    const previousShots = controls.savedShots.slice();
    const number =
      controls.savedShots.reduce((largest, shot) => Math.max(largest, shot.number), 0) + 1;
    const shot = {
      id: `${Date.now().toString(36)}-${number}`,
      number,
      strength: controls.power,
      angle: controls.angle,
      zoom: controls.zoom,
      map: lastLoadedMap || "Course",
      worldX: ball.worldX,
      worldY: ball.worldY,
      createdAt: new Date().toISOString(),
    };
    controls.savedShots.push(shot);
    if (controls.savedShots.length > 100) controls.savedShots.shift();
    if (!persistSavedShots()) {
      controls.savedShots = previousShots;
      renderSavedShots();
      return;
    }
    renderSavedShots(shot.id);
    updatePanelState(`Saved Shot ${number}`);
  }

  function loadSelectedShot() {
    const shot = controls.savedShots.find(
      (candidate) => candidate.id === controls.savedShotSelect.value,
    );
    if (!shot) return;
    setStrength(shot.strength, false);
    setAngle(shot.angle, false);
    setZoom(shot.zoom, false);
    renderControlTrajectory();
    updatePanelState(`Loaded Shot ${shot.number}`);
  }

  function deleteSelectedShot() {
    const selectedId = controls.savedShotSelect.value;
    const index = controls.savedShots.findIndex((shot) => shot.id === selectedId);
    if (index < 0) return;
    const previousShots = controls.savedShots.slice();
    const [deleted] = controls.savedShots.splice(index, 1);
    if (!persistSavedShots()) {
      controls.savedShots = previousShots;
      renderSavedShots(selectedId);
      return;
    }
    const nextSelection = controls.savedShots[Math.min(index, controls.savedShots.length - 1)]?.id;
    renderSavedShots(nextSelection);
    updatePanelState(`Deleted Shot ${deleted.number}`);
  }

  function setStrength(value, shouldRender = true) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(10.001, Math.min(100, parsed));
    controls.power = Math.round(clamped * 1000) / 1000;
    controls.strengthRange.value = String(controls.power);
    controls.strengthNumber.value = controls.power.toFixed(3);
    if (shouldRender) renderControlTrajectory();
  }

  function setAngle(value, shouldRender = true) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    controls.angle = ((parsed % 360) + 360) % 360;
    controls.angleNumber.value = controls.angle.toFixed(2);
    controls.angleDial.setAttribute("aria-valuenow", controls.angle.toFixed(2));
    controls.angleArm.style.transform = `rotate(${-controls.angle}deg)`;
    if (shouldRender) renderControlTrajectory();
  }

  function setZoom(value, shouldRender = true) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    controls.zoom = Math.max(0.35, Math.min(1, parsed));
    controls.zoomRange.value = String(controls.zoom);
    controls.zoomValue.textContent = `${controls.zoom.toFixed(2)}× zoom`;
    window.gameplayUICallbacks?.onZoomChange?.(controls.zoom);
    if (shouldRender) renderControlTrajectory();
  }

  function updatePanelState(message) {
    if (!controls) return;
    const ball = ballState();
    const readyToShoot = Boolean(physicsReady && course && ball && !physicsError);
    panel.style.display = course || pendingMap ? "block" : "none";
    controls.fire.disabled = !readyToShoot;
    controls.saveShot.disabled = !readyToShoot;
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
