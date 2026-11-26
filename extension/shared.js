/* Shared by the popup, content script and offline checks. No build step. */
(() => {
  const defaults = Object.freeze({
    enabled: true,
    hideSidebars: true,
    leftSpace: 0,
    rightSpace: 0,
    customGameSelector: "",
    customSidebarSelectors: []
  });
  function number(value, fallback, min, max) {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : fallback;
  }
  function normalize(raw = {}) {
    return {
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : defaults.enabled,
      hideSidebars: typeof raw.hideSidebars === "boolean" ? raw.hideSidebars : defaults.hideSidebars,
      leftSpace: number(raw.leftSpace ?? defaults.leftSpace, defaults.leftSpace, 0, 600),
      rightSpace: number(raw.rightSpace ?? defaults.rightSpace, defaults.rightSpace, 0, 600),
      customGameSelector: typeof raw.customGameSelector === "string" ? raw.customGameSelector.slice(0, 2000) : "",
      customSidebarSelectors: Array.isArray(raw.customSidebarSelectors)
        ? [...new Set(raw.customSidebarSelectors.filter(s => typeof s === "string" && s.length > 0 && s.length < 2000))].slice(0, 12)
        : []
    };
  }
  function fitWindow({ nativeWidth, leftSpace = 0, rightSpace = 0, zoom = 1,
    windowWidth, innerWidth, scrollbarWidth = 0 }) {
    const frameWidth = Math.max(0, windowWidth - innerWidth * zoom);
    return Math.ceil((nativeWidth + leftSpace + rightSpace + scrollbarWidth) * zoom + frameWidth);
  }
  function isRail(rect, gameRect, viewportHeight) {
    return rect.width >= 24 && rect.width <= 240 &&
      rect.height >= Math.min(360, viewportHeight * 0.55) &&
      (rect.right <= gameRect.left + 8 || rect.left >= gameRect.right - 8);
  }
  const api = Object.freeze({ defaults, normalize, fitWindow, isRail });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.GBFClean = api;
})();
