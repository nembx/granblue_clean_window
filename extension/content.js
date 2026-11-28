/* global chrome, GBFClean */
(() => {
  if (globalThis.__gbfCleanLoaded) return;
  globalThis.__gbfCleanLoaded = true;
  const ROOT = "data-gbf-clean-root";
  const PATH = "data-gbf-clean-path"; // Also removed when restoring a legacy page.
  const VIEWPORT = "data-gbf-clean-viewport";
  const HIDDEN = "data-gbf-clean-hidden";
  const gameSelectors = [
    "#mobage-game-container", "#mbga-pf-game-container", "#game-container",
    "#game", "#wrapper", "#contents", ".prt-game-container",
    'iframe[src*="game.granbluefantasy.jp/"]', 'iframe[src*="gbf.game.mbga.jp/"]'
  ];
  const railSelectors = [
    "#mobage-platform-menu", "#mobage-menu", "#mobage-sidebar",
    "#mbga-pf-menu", "#mbga-pf-side-menu", "#mbga-pf-sidebar",
    "#mobage-game-menu", ".mobage-sidebar", ".mbga-sidebar",
    "#global-menu", "#side-menu", "#sidebar-left", "#sidebar-right",
    "#cnt-submenu-navi-vertical"
  ];
  let settings = GBFClean.normalize();
  let game = null;
  let hiddenCount = 0;
  let timer;
  let picker = null;
  let nativeWidth = 320;
  const marked = new Set();
  const style = document.createElement("style");
  style.id = "gbf-clean-style";
  style.setAttribute("data-gbf-clean-ui", "");
  (document.head || document.documentElement).append(style);

  function query(selector) {
    try { return [...document.querySelectorAll(selector)]; }
    catch { return []; }
  }
  function isSafe(element) {
    return element instanceof HTMLElement && element !== document.body &&
      element !== document.documentElement && !element.closest("[data-gbf-clean-ui]") &&
      !["SCRIPT", "STYLE", "LINK", "META"].includes(element.tagName);
  }
  function mark(element, attribute) {
    element.setAttribute(attribute, "");
    marked.add(element);
  }
  function restore() {
    for (const element of marked) {
      element.removeAttribute(ROOT);
      element.removeAttribute(PATH);
      element.removeAttribute(HIDDEN);
      element.removeAttribute(VIEWPORT);
    }
    marked.clear();
    if (style.textContent) style.textContent = "";
    hiddenCount = 0;
  }
  function findGame() {
    const platform = query("#mobage-game-container").find(element => isSafe(element) &&
      element.querySelectorAll("#wrapper").length > 0);
    // Event/battle pages are not complete layout roots. The platform container
    // owns the wrapper, popups, footer, loading overlays and chat together.
    if (settings.customGameSelector) {
      const selected = query(settings.customGameSelector).find(isSafe);
      if (selected) return platform?.contains(selected) ? platform : selected;
    }
    if (platform) return platform;
    const knownRails = query(railSelectors.filter(selector => /mobage|mbga/.test(selector)).join(","));
    for (const selector of gameSelectors) {
      const candidate = query(selector).find(element => {
        if (!isSafe(element) || knownRails.some(rail => element.contains(rail))) return false;
        const rect = element.getBoundingClientRect();
        return rect.width >= 240 && rect.width <= 1600 && rect.height >= 200;
      });
      if (candidate) return candidate;
    }
    return null;
  }
  function findRails(root) {
    // With no recognized game, only branded platform rails are safe to hide.
    const automatic = root ? railSelectors : railSelectors.filter(selector => /mobage|mbga/.test(selector));
    const result = new Set(query(automatic.join(",")));
    for (const selector of settings.customSidebarSelectors) {
      for (const element of query(selector)) if (isSafe(element)) result.add(element);
    }
    if (root) {
      const gameRect = root.getBoundingClientRect();
      // Only inspect siblings along the game's ancestor path. Internal game controls
      // and modal contents are never candidates for automatic geometric detection.
      for (let branch = root; branch?.parentElement; branch = branch.parentElement) {
        for (const sibling of branch.parentElement.children) {
          if (!isSafe(sibling) || sibling === branch) continue;
          const label = `${sibling.id} ${sibling.className}`;
          const semantic = sibling.matches('aside, nav, [role="navigation"]') ||
            /mobage|mbga|sidebar|side[-_]?menu|global[-_]?menu/i.test(label) ||
            sibling.querySelectorAll('nav, [role="navigation"]').length > 0;
          if (semantic && GBFClean.isRail(sibling.getBoundingClientRect(), gameRect, window.innerHeight)) result.add(sibling);
        }
      }
    }
    const safe = [...result].filter(element => isSafe(element) &&
      (!root || (!element.contains(root) && (!root.contains(element) || element.id === "cnt-submenu-navi-vertical"))));
    return safe.filter(element => !safe.some(parent => parent !== element && parent.contains(element)));
  }
  function apply() {
    if (picker) return;
    clearTimeout(timer);
    timer = undefined;
    restore();
    game = findGame();
    if (!settings.enabled) return;
    const rails = settings.hideSidebars ? findRails(game) : [];
    for (const rail of rails) mark(rail, HIDDEN);
    hiddenCount = rails.length;
    const wrapper = game?.id === "mobage-game-container" ? game.querySelectorAll("#wrapper")[0] : null;
    const centered = wrapper && settings.hideSidebars;
    let css = centered ? `[${HIDDEN}] { display: none !important; }` :
      rails.length ? `[${HIDDEN}], [${HIDDEN}] * { visibility: hidden !important; }` : "";
    if (game) {
      nativeWidth = wrapper?.offsetWidth || game.offsetWidth || game.getBoundingClientRect().width || 320;
      mark(game, ROOT);
      const layoutWidth = nativeWidth + settings.leftSpace + settings.rightSpace;
      const viewport = game.parentElement;
      if (centered) {
        if (viewport !== document.body) {
          mark(viewport, VIEWPORT);
          css += `\n[${VIEWPORT}] { flex: 1 1 0% !important; min-width: 0 !important; }`;
        }
        css += `\n[${ROOT}] { width: ${nativeWidth}px !important;
          margin-left: calc(${settings.leftSpace}px + max(0px, (100% - ${layoutWidth}px) / 2)) !important;
          margin-right: ${settings.rightSpace}px !important; }`;
      } else {
        if (settings.leftSpace) css += `\n[${ROOT}] { margin-left: ${settings.leftSpace}px !important; }`;
        if (settings.rightSpace) css += `\n[${ROOT}] { margin-right: ${settings.rightSpace}px !important; }`;
      }
      style.textContent = css;
      if (viewport !== document.body && viewport.clientWidth < layoutWidth) {
        mark(viewport, VIEWPORT);
        style.textContent += `\n[${VIEWPORT}] { overflow-x: auto !important; }`;
      }
      if (game.id === "mobage-game-container" && (centered || settings.leftSpace)) {
        const left = (wrapper || game).getBoundingClientRect().left;
        style.textContent += `\n[${ROOT}] #general-chat .chat-mask { left: ${left}px !important; }`;
      }
    } else style.textContent = css;
  }
  function schedule() {
    if (!timer && !picker) timer = setTimeout(apply, 150);
  }
  function status() {
    const viewport = game?.parentElement;
    let scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    if (viewport?.hasAttribute(VIEWPORT)) {
      const computed = window.getComputedStyle(viewport);
      const borders = (parseFloat(computed.borderLeftWidth) || 0) + (parseFloat(computed.borderRightWidth) || 0);
      scrollbarWidth += Math.max(0, viewport.offsetWidth - viewport.clientWidth - borders);
    }
    return { enabled: settings.enabled, hideSidebars: settings.hideSidebars,
      gameFound: Boolean(game), hiddenCount, nativeWidth, innerWidth: window.innerWidth, scrollbarWidth };
  }
  function layoutSnapshot() {
    const properties = ["display", "position", "left", "right", "top", "bottom", "width", "height",
      "minWidth", "maxWidth", "marginLeft", "marginRight", "paddingLeft", "paddingRight",
      "transform", "transformOrigin", "zoom", "overflow", "overflowX", "overflowY", "zIndex", "boxSizing"];
    const label = element => ({ tag: element.tagName.toLowerCase(), id: element.id.slice(0, 200),
      classes: [...element.classList].slice(0, 12).map(name => name.slice(0, 100)) });
    function node(element) {
      const rect = element.getBoundingClientRect();
      const computed = window.getComputedStyle(element);
      return { ...label(element), rect: Object.fromEntries(["left", "top", "right", "bottom", "width", "height"].map(key => [key, Math.round(rect[key] * 100) / 100])),
        styles: Object.fromEntries(properties.map(key => [key, computed[key] || ""])),
        marked: [ROOT, PATH, HIDDEN].filter(attribute => element.hasAttribute(attribute)),
        ...(element.tagName === "IFRAME" ? { frame: "iframe contents not inspected" } : {}) };
    }
    let count = 0;
    function tree(element, depth) {
      if (!(element instanceof HTMLElement) || element.closest("[data-gbf-clean-ui]") ||
        ["SCRIPT", "STYLE", "LINK", "META"].includes(element.tagName) || count >= 1500) return null;
      count++;
      const entry = node(element);
      if (depth > 0) entry.children = [...element.children].map(child => tree(child, depth - 1)).filter(Boolean);
      else entry.childCount = element.children.length;
      return entry;
    }
    const ancestors = [];
    for (let ancestor = game?.parentElement; ancestor; ancestor = ancestor.parentElement) ancestors.push(node(ancestor));
    const selectors = [...gameSelectors, ...railSelectors, settings.customGameSelector, ...settings.customSidebarSelectors,
      '[id*="game"]', '[id*="mobage"]', '[class*="mobage"]', '[class*="mbga"]', "iframe", "canvas"].filter(Boolean);
    const candidates = [];
    for (const selector of selectors) {
      const elements = query(selector).filter(isSafe).slice(0, 16);
      if (elements.length) candidates.push({ selector, nodes: elements.map(node) });
    }
    return { viewport: { width: document.documentElement.clientWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio },
      game: game ? node(game) : null, ancestors, candidates, body: tree(document.body, 5),
      selectedGameTree: game ? tree(game, 4) : null, nodeLimitReached: count >= 1500 };
  }
  async function diagnose() {
    if (picker) picker.close();
    const before = layoutSnapshot();
    settings.enabled = false;
    clearTimeout(timer);
    timer = undefined;
    restore();
    await chrome.storage.local.set({ enabled: false });
    game = findGame();
    return { format: "gbf-clean-layout-v1", extensionVersion: "1.3.2", hostname: window.location.hostname,
      settings: { ...settings }, previousLayout: before, nativeLayout: layoutSnapshot() };
  }
  function selectorFor(element) {
    if (element.id && query(`#${CSS.escape(element.id)}`).length === 1) return `#${CSS.escape(element.id)}`;
    const parts = [];
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (node.id && query(`#${CSS.escape(node.id)}`).length === 1) {
        parts.unshift(`#${CSS.escape(node.id)}`);
        break;
      }
      const stableClasses = [...node.classList].filter(name => !/\d{5,}|^(active|selected|show|hide|open|on|off|js-)/.test(name)).slice(0, 2);
      let part = node.tagName.toLowerCase() + stableClasses.map(name => `.${CSS.escape(name)}`).join("");
      const siblings = node.parentElement ? [...node.parentElement.children].filter(sibling => sibling.tagName === node.tagName) : [];
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(node) + 1})`;
      parts.unshift(part);
    }
    const selector = parts.join(" > ");
    // A selector is persisted only if it uniquely resolves to the chosen element.
    return query(selector).length === 1 && query(selector)[0] === element ? selector : "";
  }
  function startPicker(kind) {
    if (picker) picker.close();
    clearTimeout(timer);
    restore();
    game = findGame();
    const host = document.createElement("div");
    host.setAttribute("data-gbf-clean-ui", "");
    host.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host { color-scheme: dark; }
        #box { position:fixed; border:2px solid #80dfff; background:#80dfff22; pointer-events:none; box-sizing:border-box; }
        #panel { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); max-width:calc(100vw - 24px); width:500px; box-sizing:border-box; padding:14px 18px; border:1px solid #54839c; border-radius:12px; background:#122331; color:#e8f6ff; box-shadow:0 8px 32px #0008; pointer-events:auto; font:13px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif; }
        #label { display:block; margin:5px 0; overflow-wrap:anywhere; color:#96bdd1; font-size:11px; }
        button { border:1px solid #547487; border-radius:5px; background:#274458; color:#e8f6ff; padding:5px 11px; cursor:pointer; margin-right:7px; font:12px/1.5 sans-serif; }
      </style>
      <div id="box" hidden></div><div id="panel"><strong id="title"></strong><span id="label">移动鼠标查看选区，点击确认。上下方向键选择外层 / 内层。</span><button id="parent">上一级 ↑</button><button id="cancel">取消 Esc</button></div>`;
    shadow.getElementById("title").textContent = kind === "sidebar" ? "选择要隐藏的侧栏" : "选择完整游戏区域（包含底部按钮和弹窗）";
    document.documentElement.append(host);
    let selected;
    const descent = [];
    let saving = false;
    function draw(element) {
      if (!isSafe(element)) return;
      selected = element;
      const rect = element.getBoundingClientRect();
      const box = shadow.getElementById("box");
      box.hidden = false;
      box.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;`;
      shadow.getElementById("label").textContent = `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""} · ${Math.round(rect.width)} × ${Math.round(rect.height)} px · 点击选区确认`;
    }
    function pickContainer(element) {
      if (kind === "game") return game && game.contains(element) ? game : element;
      const gameRect = game?.getBoundingClientRect();
      if (!gameRect) return element;
      let candidate = element;
      for (let node = element; isSafe(node); node = node.parentElement) {
        if (node.contains(game)) break;
        if (GBFClean.isRail(node.getBoundingClientRect(), gameRect, window.innerHeight)) candidate = node;
      }
      return candidate;
    }
    function move(event) {
      if (event.composedPath().includes(host)) return;
      descent.length = 0;
      draw(pickContainer(event.target));
    }
    function parent() {
      if (selected && isSafe(selected.parentElement)) { descent.push(selected); draw(selected.parentElement); }
    }
    function key(event) {
      if (!["Escape", "ArrowUp", "ArrowDown", "Enter"].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") close();
      else if (event.key === "ArrowUp") parent();
      else if (event.key === "ArrowDown" && descent.length) draw(descent.pop());
      else if (event.key === "Enter") commit();
    }
    async function commit() {
      if (!selected || saving) return;
      if (kind === "sidebar" && game && (selected.contains(game) || game.contains(selected))) {
        shadow.getElementById("label").textContent = "选区包含游戏内容，请选择游戏外侧的独立侧栏。";
        return;
      }
      const selector = selectorFor(selected);
      if (!selector || selector.length >= 2000) {
        shadow.getElementById("label").textContent = "这个选区无法保存，请用 ↑ 选择外层容器。";
        return;
      }
      saving = true;
      try {
        const latest = GBFClean.normalize(await chrome.storage.local.get(GBFClean.defaults));
        if (kind === "sidebar" && latest.customSidebarSelectors.length >= 12 && !latest.customSidebarSelectors.includes(selector)) {
          shadow.getElementById("label").textContent = "最多保存 12 个侧栏，请先在插件面板中清除旧选择。";
          saving = false;
          return;
        }
        const patch = kind === "game" ? { customGameSelector: selector, enabled: true }
          : { customSidebarSelectors: [...new Set([...latest.customSidebarSelectors, selector])], enabled: true, hideSidebars: true };
        await chrome.storage.local.set(patch);
        settings = GBFClean.normalize({ ...latest, ...patch });
        close();
      } catch {
        saving = false;
        shadow.getElementById("label").textContent = "保存失败，请重试或刷新页面。";
      }
    }
    function click(event) {
      if (event.composedPath().includes(host)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!selected) draw(pickContainer(event.target));
      commit();
    }
    function blockPointer(event) {
      if (!event.composedPath().includes(host)) { event.preventDefault(); event.stopImmediatePropagation(); }
    }
    function close() {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", blockPointer, true);
      document.removeEventListener("pointerup", blockPointer, true);
      document.removeEventListener("mousedown", blockPointer, true);
      document.removeEventListener("mouseup", blockPointer, true);
      window.removeEventListener("scroll", redraw, true);
      host.remove();
      picker = null;
      apply();
    }
    function redraw() { if (selected?.isConnected) draw(selected); }
    shadow.getElementById("cancel").addEventListener("click", close);
    shadow.getElementById("parent").addEventListener("click", parent);
    document.addEventListener("mousemove", move, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
    for (const event of ["pointerdown", "pointerup", "mousedown", "mouseup"]) document.addEventListener(event, blockPointer, true);
    window.addEventListener("scroll", redraw, true);
    picker = { close };
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const patch = {};
    for (const key of Object.keys(GBFClean.defaults)) if (key in changes) patch[key] = changes[key].newValue ?? GBFClean.defaults[key];
    if (!Object.keys(patch).length) return;
    settings = GBFClean.normalize({ ...settings, ...patch });
    schedule();
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === "gbf-clean:diagnose") {
      diagnose().then(respond).catch(() => respond({ error: "Could not capture layout" }));
      return true;
    } else if (message.type === "gbf-clean:pick") {
      startPicker(message.kind === "game" ? "game" : "sidebar");
      respond({ ok: true });
    } else if (message.type === "gbf-clean:status") {
      chrome.storage.local.get(GBFClean.defaults).then(async raw => {
        settings = GBFClean.normalize(raw);
        apply();
        respond(status());
      }).catch(() => respond(status()));
      return true;
    }
  });
  const observer = new MutationObserver(records => {
    if (records.some(record => !record.target.closest?.("[data-gbf-clean-ui]"))) schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("resize", schedule);
  chrome.storage.local.get({ ...GBFClean.defaults, layoutRevision: 0 }).then(async raw => {
    if (raw.layoutRevision !== 3) {
      Object.assign(raw, { enabled: true, customGameSelector: "", leftSpace: 0, rightSpace: 0 });
      await chrome.storage.local.set({ enabled: true, customGameSelector: "", leftSpace: 0, rightSpace: 0, layoutRevision: 3 });
    }
    settings = GBFClean.normalize(raw);
    apply();
  }).catch(() => {});
})();
