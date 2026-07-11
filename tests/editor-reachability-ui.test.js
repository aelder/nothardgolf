import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

test("the map editor previews a controlled shot and scans only on button press", async () => {
  const browserWindow = new Window({ url: "https://kindahardgolf.com/" });
  const { document } = browserWindow;
  Object.defineProperty(browserWindow, "innerHeight", { value: 672 });
  Object.defineProperty(browserWindow, "innerWidth", { value: 900 });
  const nativeSetTimeout = browserWindow.setTimeout.bind(browserWindow);
  browserWindow.setTimeout = (callback, delay, ...args) =>
    nativeSetTimeout(callback, Math.min(delay, 20), ...args);

  globalThis.window = browserWindow;
  globalThis.document = document;
  globalThis.HTMLInputElement = browserWindow.HTMLInputElement;
  globalThis.HTMLTextAreaElement = browserWindow.HTMLTextAreaElement;
  globalThis.MouseEvent = browserWindow.MouseEvent;
  globalThis.PointerEvent = browserWindow.PointerEvent;
  globalThis.requestAnimationFrame = browserWindow.requestAnimationFrame.bind(browserWindow);
  globalThis.cancelAnimationFrame = browserWindow.cancelAnimationFrame.bind(browserWindow);

  const drawCalls = [];
  Object.defineProperty(browserWindow.HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => ({
      setTransform() {},
      clearRect() {},
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      fill() {},
      arc() {
        drawCalls.push("arc");
      },
      setLineDash(values) {
        drawCalls.push(`dash:${values.join(",")}`);
      },
    }),
  });

  const grid = document.createElement("div");
  grid.style.position = "relative";
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const tile = document.createElement("div");
      tile.dataset.tileCoords = `${x},${y}`;
      tile.title =
        x === 0 || y === 0 || x === 7 || y === 7
          ? "Border tile (cannot edit)"
          : y === 5
            ? "Ground"
            : "Empty";
      grid.appendChild(tile);
    }
  }
  document.body.appendChild(grid);
  browserWindow.fetch = async () => ({ ok: false, status: 404 });
  browserWindow.playCustomMap = () => {};

  const core = (await import("../src/trajectory-core.js?editor-reachability-ui")).default;
  await core.ready;
  browserWindow.__KHGTrajectoryCore = core;
  await import("../src/trajectory-overlay.js?editor-reachability-ui");
  document.dispatchEvent(new browserWindow.Event("DOMContentLoaded"));
  await new Promise((resolve) => setTimeout(resolve, 30));

  const panel = document.querySelector("#khg-shot-control-panel");
  assert.equal(panel.dataset.editor, "true");
  const placeButton = document.querySelector("#khg-place-analysis-ball");
  const rescanButton = document.querySelector("#khg-rescan-analysis");
  assert.ok(rescanButton, "map analysis should provide an explicit Rescan button");
  assert.equal(rescanButton.disabled, true);
  placeButton.click();
  assert.equal(placeButton.dataset.placing, "true");

  const target = grid.querySelector('[data-tile-coords="3,3"]');
  target.dispatchEvent(
    new browserWindow.PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 4,
    }),
  );
  assert.equal(placeButton.dataset.placing, "false");
  assert.equal(rescanButton.disabled, false);
  assert.ok(
    document.querySelector("#khg-map-reachability-overlay").children.length >= 1,
    "the placed analysis ball should be visible on the editor grid",
  );
  assert.ok(
    document.querySelector("#khg-controlled-editor-path"),
    "placing the ball should render the normal controlled-shot prediction",
  );
  assert.ok(drawCalls.includes("dash:5,8"), "the selected path should use gameplay dashes");
  assert.ok(drawCalls.includes("arc"), "the selected path should render endpoint ghosts");
  assert.equal(
    document.querySelector("#khg-ballistic-paths"),
    null,
    "the reachability scan must not start until Rescan is pressed",
  );
  assert.match(
    document.querySelector("#khg-map-analysis-status").textContent,
    /Preview.*50\.000%.*90\.00°/,
  );
  const angle = document.querySelector("#khg-angle-number");
  angle.value = "45";
  angle.dispatchEvent(new browserWindow.Event("input", { bubbles: true }));
  assert.match(
    document.querySelector("#khg-map-analysis-status").textContent,
    /Preview.*50\.000%.*45\.00°/,
  );
  assert.equal(document.querySelector("#khg-ballistic-paths"), null);

  target.setAttribute("title", "Ground");
  target.remove();
  grid.appendChild(target);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.match(
    document.querySelector("#khg-map-analysis-status").textContent,
    /Map changed.*Rescan/,
  );
  rescanButton.click();
  assert.match(
    document.querySelector("#khg-map-analysis-status").textContent,
    /Queued|Scanning/,
  );
  target.remove();
  grid.appendChild(target);
  await new Promise((resolve) => setTimeout(resolve, 30));

  browserWindow.close();
});
