/* global chrome, GBFClean */
(() => {
  const $ = id => document.getElementById(id);
  let settings = GBFClean.normalize();
  let tabId;
  let currentWindow;
  let queue = Promise.resolve();
  let statusRequest = 0;
  let nativeWidth = 320;
  function draw() {
    for (const key of ["enabled", "hideSidebars"]) $(key).checked = settings[key];
    for (const key of ["leftSpace", "rightSpace"]) $(key).value = settings[key];
    const total = nativeWidth + settings.leftSpace + settings.rightSpace;
    $("preview-left").style.width = `${settings.leftSpace / total * 100}%`;
    $("preview-game").style.width = `${nativeWidth / total * 100}%`;
    $("preview-right").style.width = `${settings.rightSpace / total * 100}%`;
    $("customCount").textContent = `已手动选择 ${settings.customSidebarSelectors.length} 个侧栏${settings.customGameSelector ? "，已指定游戏区域" : ""}。`;
  }
  function showStatus(text, warning = false) {
    $("status").textContent = text;
    $("status").classList.toggle("warning", warning);
  }
  async function refreshStatus() {
    const request = ++statusRequest;
    try {
      const status = await chrome.tabs.sendMessage(tabId, { type: "gbf-clean:status" });
      if (request !== statusRequest) return;
      if (!status.enabled) showStatus("已暂停 · 页面布局已恢复");
      else if (!status.gameFound) showStatus("未识别游戏区域，请展开下方手动选择。", true);
      else if (status.hideSidebars && !status.hiddenCount) showStatus("宽度设置已应用；如侧栏仍在，请手动选择。", true);
      else showStatus(`${status.hideSidebars ? `已隐藏 ${status.hiddenCount} 个侧栏` : "侧栏保持显示"} · 保持游戏原大小`);
      nativeWidth = status.nativeWidth || 320;
      draw();
      $("fitWindow").disabled = !status.gameFound;
      $("compactBookmarks").disabled = !status.gameFound;
      $("pickSidebar").disabled = false;
      $("pickGame").disabled = false;
      $("diagnose").disabled = false;
    } catch {
      if (request !== statusRequest) return;
      showStatus("请打开碧蓝幻想游戏页；已打开时刷新一次。", true);
      $("pickSidebar").disabled = true;
      $("pickGame").disabled = true;
      $("diagnose").disabled = true;
      $("fitWindow").disabled = true;
      $("compactBookmarks").disabled = true;
    }
  }
  function save(patch) {
    settings = GBFClean.normalize({ ...settings, ...patch });
    const validPatch = Object.fromEntries(Object.keys(patch).map(key => [key, settings[key]]));
    draw();
    $("saved").textContent = "正在保存…";
    // Serialize settings updates.
    queue = queue.catch(() => {}).then(async () => {
      await chrome.storage.local.set(validPatch);
      $("saved").textContent = "已保存";
      await refreshStatus();
    }).catch(() => { $("saved").textContent = "保存失败，请重试"; });
  }
  async function startPicker(kind) {
    try {
      await queue;
      await chrome.tabs.sendMessage(tabId, { type: "gbf-clean:pick", kind });
      window.close();
    } catch { showStatus("无法连接页面，请刷新游戏页后再试。", true); }
  }
  async function init() {
    try {
      settings = GBFClean.normalize(await chrome.storage.local.get(GBFClean.defaults));
      currentWindow = await chrome.windows.getCurrent();
      $("restoreNormalWindow").hidden = currentWindow.type !== "popup";
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tab?.id;
      $("windowWidth").value = currentWindow.width || 720;
      draw();
      await refreshStatus();
    } catch { showStatus("无法读取设置，请关闭并重新打开插件。", true); }
  }
  for (const key of ["enabled", "hideSidebars"]) $(key).addEventListener("change", () => save({ [key]: $(key).checked }));
  for (const key of ["leftSpace", "rightSpace"]) $(key).addEventListener("change", () => save({ [key]: $(key).value === "" ? GBFClean.defaults[key] : Number($(key).value) }));
  $("pickSidebar").addEventListener("click", () => startPicker("sidebar"));
  $("pickGame").addEventListener("click", () => startPicker("game"));
  $("clearSelections").addEventListener("click", () => save({ customSidebarSelectors: [], customGameSelector: "" }));
  $("reset").addEventListener("click", () => save({ ...GBFClean.defaults }));
  $("diagnose").addEventListener("click", async () => {
    $("diagnose").disabled = true;
    let url;
    try {
      await queue;
      const report = await chrome.tabs.sendMessage(tabId, { type: "gbf-clean:diagnose" });
      if (!report?.nativeLayout) throw new Error("Missing report");
      settings.enabled = false;
      draw();
      url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "gbf-layout-diagnostic.json";
      document.body.append(link);
      link.click();
      link.remove();
      // Keep the URL alive until the browser has started the download.
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      showStatus("已恢复原页面，诊断已导出为 gbf-layout-diagnostic.json。");
    } catch {
      if (url) URL.revokeObjectURL(url);
      showStatus("诊断失败。请在扩展管理页重新加载插件，再刷新游戏页。", true);
    } finally { $("diagnose").disabled = false; }
  });
  $("resizeWindow").addEventListener("click", async () => {
    const width = Number($("windowWidth").value);
    if (!Number.isFinite(width) || width < 120 || width > 3840) return showStatus("窗口宽度请输入 120–3840 px。", true);
    try {
      currentWindow = await chrome.windows.getCurrent();
      if (currentWindow.type === "popup") return showStatus("请先点击「恢复普通浏览器窗口」，再调整宽度以保留书签栏。", true);
      if (currentWindow.state !== "normal") await chrome.windows.update(currentWindow.id, { state: "normal" });
      currentWindow = await chrome.windows.update(currentWindow.id, { width: Math.round(width) });
      $("windowWidth").value = currentWindow.width;
      showStatus(currentWindow.width > width + 2 ? `Iron 普通窗口实际停在 ${currentWindow.width} px，已保留浏览器栏位。` : `窗口宽度已调整为 ${currentWindow.width} px · 保留书签栏`, currentWindow.width > width + 2);
    } catch { showStatus("浏览器未允许调整此窗口，请先退出全屏后重试。", true); }
  });
  async function measureFit() {
    await queue;
    settings.enabled = true;
    settings.hideSidebars = true;
    await chrome.storage.local.set({ enabled: true, hideSidebars: true });
    const status = await chrome.tabs.sendMessage(tabId, { type: "gbf-clean:status" });
    if (!status.gameFound) throw new Error("Game not found");
    currentWindow = await chrome.windows.getCurrent();
    const zoom = await chrome.tabs.getZoom(tabId);
    const width = GBFClean.fitWindow({ nativeWidth: status.nativeWidth,
      leftSpace: (status.platformInset || 0) + settings.leftSpace, rightSpace: settings.rightSpace, zoom,
      windowWidth: currentWindow.width, innerWidth: status.innerWidth, scrollbarWidth: status.scrollbarWidth });
    return Math.max(120, Math.min(3840, width));
  }
  $("fitWindow").addEventListener("click", async () => {
    $("fitWindow").disabled = true;
    try {
      const width = await measureFit();
      if (currentWindow.type === "popup") return showStatus("请先点击「恢复普通浏览器窗口」，再收窄窗口以保留书签栏。", true);
      if (currentWindow.state !== "normal") await chrome.windows.update(currentWindow.id, { state: "normal" });
      currentWindow = await chrome.windows.update(currentWindow.id, { width });
      $("windowWidth").value = currentWindow.width;
      if (currentWindow.width > width + 2) showStatus(`Iron 普通窗口实际停在 ${currentWindow.width} px，已保留浏览器栏位。`, true);
      else showStatus(`窗口已贴合游戏 · ${currentWindow.width} px · 保留书签栏`);
    } catch { showStatus("无法贴合窗口，请重新加载插件并刷新游戏页。", true); }
    finally { $("fitWindow").disabled = false; }
  });
  $("restoreNormalWindow").addEventListener("click", async () => {
    $("restoreNormalWindow").disabled = true;
    try {
      currentWindow = await chrome.windows.getCurrent();
      if (currentWindow.type !== "popup") { $("restoreNormalWindow").hidden = true; return; }
      // Recover an existing 1.2 popup using the same game tab.
      await chrome.windows.create({ tabId, type: "normal", width: currentWindow.width, height: currentWindow.height,
        left: currentWindow.left, top: currentWindow.top, focused: true });
      window.close();
    } catch { showStatus("无法恢复普通窗口，请将游戏标签页手动移回普通浏览器窗口。", true); }
    finally { $("restoreNormalWindow").disabled = false; }
  });
  $("compactBookmarks").addEventListener("click", async () => {
    $("compactBookmarks").disabled = true;
    try {
      // Request directly from the button gesture, before awaiting measurements.
      const allowed = await chrome.permissions.request({ permissions: ["bookmarks"],
        origins: ["http://*/*", "https://*/*"] });
      if (!allowed) return showStatus("未获得书签栏权限。可以继续使用普通窗口。", true);
      const width = await measureFit();
      const result = await chrome.runtime.sendMessage({ type: "gbf-clean:compact-open", tabId, width });
      if (!result?.ok) throw new Error(result?.error || "创建小窗口失败。");
      window.close();
    } catch (error) { showStatus(error.message || "请重新加载插件并刷新游戏页后重试。", true); }
    finally { $("compactBookmarks").disabled = false; }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const patch = {};
    for (const key of Object.keys(GBFClean.defaults)) if (key in changes) patch[key] = changes[key].newValue ?? GBFClean.defaults[key];
    settings = GBFClean.normalize({ ...settings, ...patch });
    draw();
  });
  init();
})();
