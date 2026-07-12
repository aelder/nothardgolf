import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

test("Fire preserves exact strength when the rendered ball is offset from the game aim origin", async () => {
  const browserWindow = new Window({ url: "https://kindahardgolf.com/" });
  const { document } = browserWindow;
  Object.defineProperty(browserWindow, "innerHeight", { value: 672 });
  Object.defineProperty(browserWindow, "innerWidth", { value: 900 });
  const windowSetTimeout = browserWindow.setTimeout.bind(browserWindow);
  browserWindow.setTimeout = (callback, delay, ...args) =>
    windowSetTimeout(callback, Math.min(delay, 20), ...args);

  globalThis.window = browserWindow;
  globalThis.document = document;
  globalThis.HTMLInputElement = browserWindow.HTMLInputElement;
  globalThis.HTMLTextAreaElement = browserWindow.HTMLTextAreaElement;
  globalThis.MouseEvent = browserWindow.MouseEvent;
  globalThis.PointerEvent = browserWindow.PointerEvent;
  globalThis.requestAnimationFrame = browserWindow.requestAnimationFrame.bind(browserWindow);
  globalThis.cancelAnimationFrame = browserWindow.cancelAnimationFrame.bind(browserWindow);

  const context = {
    setTransform() {},
    clearRect() {},
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    arc() {},
    fill() {},
  };
  Object.defineProperty(browserWindow.HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => context,
  });

  const container = document.createElement("div");
  container.id = "canvas-container";
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: 900,
    bottom: 672,
    width: 900,
    height: 672,
  });
  container.appendChild(canvas);
  document.body.appendChild(container);

  let pointerDown = null;
  let mouseUp = null;
  let requestedZoom = null;
  canvas.addEventListener("pointerdown", (event) => {
    pointerDown = { x: event.clientX, y: event.clientY };
  });
  browserWindow.addEventListener("mouseup", (event) => {
    mouseUp = { x: event.clientX, y: event.clientY };
  });

  const core = (await import("../src/trajectory-core.js?shot-control-ui")).default;
  await core.ready;
  browserWindow.__KHGTrajectoryCore = core;
  browserWindow.__KHG_MAP_NUMBER__ = 1;
  browserWindow.gameBall = {
    Model: {
      x: 400,
      y: 300,
      visible: true,
      parent: { toGlobal: (point) => ({ x: point.x + 49.25, y: point.y + 35.75 }) },
    },
  };
  browserWindow.playCustomMap = () => {};
  browserWindow.gameplayUICallbacks = {
    onZoomChange(value) {
      requestedZoom = value;
    },
  };
  const map = {
    layers: [
      {
        name: "terrain",
        width: 20,
        height: 20,
        data: new Array(400).fill(0),
      },
    ],
  };
  browserWindow.fetch = async () => ({
    ok: true,
    status: 200,
    clone() {
      return this;
    },
    async json() {
      return map;
    },
  });

  await import("../src/trajectory-overlay.js?shot-control-ui");
  document.dispatchEvent(new browserWindow.Event("DOMContentLoaded"));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const fire = document.querySelector("#khg-fire");
  assert.ok(fire, "shot-control Fire button should be mounted");
  assert.equal(fire.disabled, false);
  assert.deepEqual(
    [...document.querySelectorAll("[data-khg-control]")].map(
      (section) => section.dataset.khgControl,
    ),
    ["strength", "map-reachability", "angle", "zoom", "saved"],
  );

  const panel = document.querySelector("#khg-shot-control-panel");
  const collapse = document.querySelector("#khg-collapse-panel");
  collapse.click();
  assert.equal(panel.dataset.collapsed, "true");
  assert.equal(collapse.getAttribute("aria-expanded"), "false");
  assert.equal(
    browserWindow.localStorage.getItem("khg_trajectory_panel_collapsed_v1"),
    "true",
  );
  collapse.click();
  assert.equal(panel.dataset.collapsed, "false");

  const zoom = document.querySelector("#khg-zoom-range");
  zoom.value = "0.35";
  zoom.dispatchEvent(new browserWindow.Event("input", { bubbles: true }));
  assert.equal(requestedZoom, 0.35);

  const strength = document.querySelector("#khg-strength-number");
  strength.value = "50.001";
  strength.dispatchEvent(new browserWindow.Event("input", { bubbles: true }));
  document.querySelector("#khg-strength-up").click();
  assert.equal(strength.value, "50.002");

  document.querySelector("#khg-save-shot").click();
  const savedShots = JSON.parse(
    browserWindow.localStorage.getItem("khg_trajectory_saved_shots_v1"),
  );
  assert.equal(savedShots.length, 1);
  assert.deepEqual(
    {
      number: savedShots[0].number,
      strength: savedShots[0].strength,
      angle: savedShots[0].angle,
      zoom: savedShots[0].zoom,
      worldX: savedShots[0].worldX,
      worldY: savedShots[0].worldY,
    },
    { number: 1, strength: 50.002, angle: 90, zoom: 0.35, worldX: 400, worldY: 300 },
  );

  const wheelUp = new browserWindow.WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    deltaY: -100,
  });
  strength.dispatchEvent(wheelUp);
  assert.equal(wheelUp.defaultPrevented, true);
  assert.equal(strength.value, "50.012");
  strength.dispatchEvent(
    new browserWindow.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 }),
  );
  assert.equal(strength.value, "50.002");

  document.querySelector("#khg-strength-down").click();
  assert.equal(strength.value, "50.001");
  document.querySelector("#khg-load-shot").click();
  assert.equal(strength.value, "50.002");
  assert.equal(requestedZoom, 0.35);

  fire.click();

  assert.deepEqual(pointerDown, { x: 449.25, y: 335.75 });
  const triggeredStrength = (Math.hypot(450 - mouseUp.x, 336 - mouseUp.y) / 150) * 100;
  assert.ok(Math.abs(triggeredStrength - 50.002) < 1e-9);
  browserWindow.close();
});
