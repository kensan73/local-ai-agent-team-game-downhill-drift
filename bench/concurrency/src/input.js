// Keyboard + mouse input state.
export function createInput(canvas) {
  const keys = new Set();
  const drag = { active: false, dx: 0, dy: 0 };
  let zoomDelta = 0;
  const listeners = [];

  function onKeyDown(e) {
    if (e.repeat) return;
    keys.add(e.code);
    for (const fn of listeners) fn(e.code, e);
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Space'].includes(e.code)) e.preventDefault();
  }
  function onKeyUp(e) { keys.delete(e.code); }

  let lastX = 0, lastY = 0;
  function onPointerDown(e) {
    drag.active = true;
    lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e) {
    if (!drag.active) return;
    drag.dx += e.clientX - lastX;
    drag.dy += e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
  }
  function onPointerUp(e) { drag.active = false; }
  function onWheel(e) { zoomDelta += e.deltaY; e.preventDefault(); }
  function onContext(e) { e.preventDefault(); }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContext);

  return {
    keys, drag,
    getZoomDelta() { const z = zoomDelta; zoomDelta = 0; return z; },
    onKey(fn) { listeners.push(fn); },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContext);
    },
  };
}