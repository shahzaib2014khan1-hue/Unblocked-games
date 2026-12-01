export const DRAG_THRESHOLD_PX = 5;

/**
 * Clamps a floating dock coordinate pair inside the current viewport bounds.
 * @param {{ left: number, top: number, dockWidth: number, dockHeight: number, viewportWidth: number, viewportHeight: number, margin?: number }} params
 * @returns {{ left: number, top: number }}
 */
export function clampDockPosition({
  left,
  top,
  dockWidth,
  dockHeight,
  viewportWidth,
  viewportHeight,
  margin = 12,
}) {
  const safeMargin = Math.max(0, Number(margin) || 0);
  const maxLeft = Math.max(safeMargin, viewportWidth - dockWidth - safeMargin);
  const maxTop = Math.max(safeMargin, viewportHeight - dockHeight - safeMargin);

  return {
    left: Math.round(Math.min(Math.max(safeMargin, left), maxLeft)),
    top: Math.round(Math.min(Math.max(safeMargin, top), maxTop)),
  };
}

/**
 * Determines whether pointer travel exceeds the click-vs-drag threshold.
 * @param {number} dx
 * @param {number} dy
 * @param {number} [threshold]
 * @returns {boolean}
 */
export function isDragDistance(dx, dy, threshold = DRAG_THRESHOLD_PX) {
  return Math.hypot(dx, dy) >= threshold;
}
