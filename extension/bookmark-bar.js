/* global chrome, GBFBookmarks */
(() => {
  if (globalThis.__gbfBookmarkBar) { globalThis.__gbfBookmarkBar.refresh(); return; }
  const BAR = "data-gbf-bookmark-shell";
  const BODY = "data-gbf-bookmark-body";
  let host, shadow, sheet, observer, resizeTimer;
  let markedShell, markedBody, bookmarkTree = [], folderId, loading = false, closed = false;
  async function request(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error || "此窗口的书签栏未启用。");
    return response;
  }
  function create(tag, text, parent, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    if (parent) parent.append(node);
    return node;
  }
  function notice(text) {
    const node = shadow.getElementById("notice");
    node.textContent = text;
    node.hidden = !text;
  }
  async function action(message) {
    try { return await request(message); }
    catch (error) { notice(error.message); return null; }
  }
  function alignPage() {
    markedShell?.removeAttribute(BAR);
    markedBody?.removeAttribute(BODY);
    markedShell = markedBody = null;
    const platform = document.getElementById("mobage-game-container");
    if (platform) {
      let shell = platform;
      while (shell.parentElement && shell.parentElement !== document.body) shell = shell.parentElement;
      const computed = window.getComputedStyle(shell);
      if (["absolute", "fixed"].includes(computed.position)) {
        shell.setAttribute(BAR, "");
        markedShell = shell;
        sheet.textContent = `[${BAR}] { top:36px !important; height:calc(100% - 36px) !important; }`;
        return;
      }
    }
    if (document.body) {
      const padding = parseFloat(window.getComputedStyle(document.body).paddingTop) || 0;
      markedBody = document.body;
      markedBody.setAttribute(BODY, "");
      sheet.textContent = `[${BODY}] { padding-top:${padding + 36}px !important; }`;
    }
  }
  function close() {
    closed = true;
    clearTimeout(resizeTimer);
    observer?.disconnect();
    markedShell?.removeAttribute(BAR);
    markedBody?.removeAttribute(BODY);
    host?.remove();
    sheet?.remove();
    chrome.runtime.onMessage.removeListener(messageListener);
    window.removeEventListener("resize", scheduleAlignment);
    delete globalThis.__gbfBookmarkBar;
  }
  function scheduleAlignment() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(alignPage, 100);
  }
  function openBookmark(bookmark) {
    if (!bookmark.url || bookmark.unavailable) return notice("此书签不是普通网页，不能在小窗口内打开。");
    action({ type: "gbf-clean:bookmark-open", id: bookmark.id });
  }
  function bookmarkButton(bookmark, parent) {
    const button = create("button", `${bookmark.children ? "▸ " : ""}${bookmark.title}`, parent, "bookmark");
    button.title = bookmark.children ? bookmark.title : bookmark.url || "此书签不能在小窗口中打开";
    button.disabled = Boolean(bookmark.unavailable);
    button.addEventListener("click", () => {
      if (bookmark.children) { folderId = bookmark.id; draw(); }
      else openBookmark(bookmark);
    });
    return button;
  }
  function draw() {
    if (closed || !shadow) return;
    let folder = GBFBookmarks.find(bookmarkTree, folderId);
    if (!folder?.children) folder = GBFBookmarks.initialFolder(bookmarkTree);
    folderId = folder?.id;
    const strip = shadow.getElementById("strip");
    const list = shadow.getElementById("list");
    strip.replaceChildren(); list.replaceChildren();
    shadow.getElementById("folderTitle").textContent = folder?.title || "书签";
    for (const bookmark of folder?.children || []) {
      bookmarkButton(bookmark, strip);
      bookmarkButton(bookmark, list);
    }
    if (!folder?.children?.length) create("span", "此文件夹没有书签", list, "empty");
    const folders = shadow.getElementById("folders");
    folders.replaceChildren();
    function visit(nodes, depth) {
      for (const node of nodes) {
        if (!node.children) continue;
        const option = create("option", `${"　".repeat(depth)}${node.title}`, folders);
        option.value = node.id;
        option.selected = node.id === folderId;
        visit(node.children, depth + 1);
      }
    }
    visit(bookmarkTree[0]?.children || bookmarkTree, 0);
  }
  async function refresh() {
    if (loading || closed) return;
    loading = true;
    try {
      const reply = await chrome.runtime.sendMessage({ type: "gbf-clean:bar-load" });
      if (!reply?.ok) { if (host) close(); return; }
      bookmarkTree = reply.tree;
      if (!host) mount();
      shadow.getElementById("width").value = reply.window.width;
      draw();
    } catch { if (host) notice("书签栏连接失败，请重新加载插件并刷新此页面。"); }
    finally { loading = false; }
  }
  function messageListener(message) {
    if (message.type === "gbf-clean:bar-refresh") refresh();
    if (message.type === "gbf-clean:bar-close") close();
  }
  function mount() {
    host = document.createElement("div");
    host.setAttribute("data-gbf-clean-ui", "");
    host.style.cssText = "all:initial;position:fixed;top:0;left:0;width:100%;height:36px;z-index:2147483647;";
    // Keep bookmark names and URLs out of the page's DOM traversal.
    shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        :host { color-scheme:dark; }
        * { box-sizing:border-box; }
        #bar { display:flex; align-items:center; gap:3px; height:36px; padding:3px 5px; border-bottom:1px solid #435261; background:#18222e; color:#e2eaf1; font:12px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif; }
        button,select,input { font:inherit; color:#ddebf7; background:#263647; border:1px solid transparent; border-radius:4px; }
        button { padding:5px 7px; cursor:pointer; }
        button:hover { border-color:#80c8e4; background:#30495f; }
        button:focus-visible,select:focus-visible,input:focus-visible { outline:2px solid #8dd8ee; outline-offset:1px; }
        button:disabled { opacity:.4; cursor:default; }
        #strip { display:flex; gap:2px; flex:1; min-width:0; overflow:hidden; }
        .bookmark { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:left; max-width:130px; flex-shrink:0; background:transparent; }
        #menu { position:fixed; right:5px; top:39px; width:290px; max-width:calc(100vw - 10px); max-height:calc(100vh - 45px); overflow:auto; padding:12px; background:#182735; border:1px solid #5e8199; border-radius:9px; color:#dbeaf5; box-shadow:0 7px 25px #0008; font:12px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif; }
        #menu[hidden],#notice[hidden] { display:none; }
        #folderTitle { display:block; margin-bottom:8px; font-weight:600; }
        select { width:100%; padding:6px; margin-bottom:7px; }
        #list { max-height:240px; overflow:auto; padding-bottom:8px; border-bottom:1px solid #3c4c5b; }
        #list button { width:100%; max-width:none; padding:7px; }
        .empty { display:block; color:#95aabc; padding:7px; }
        #size { display:flex; align-items:center; gap:6px; margin-top:10px; }
        input { width:70px; padding:5px; border-color:#54748a; }
        #normal { width:100%; margin-top:9px; }
        #notice { position:fixed; top:39px; left:5px; right:5px; padding:9px; border:1px solid #9d8a5f; background:#30291d; color:#f3ddb5; border-radius:6px; font:12px/1.6 sans-serif; }
      </style>
      <nav id="bar" aria-label="本地书签栏"><button id="back" title="后退" aria-label="后退">‹</button><button id="forward" title="前进" aria-label="前进">›</button><div id="strip"></div><button id="more" title="本地书签、文件夹和窗口设置" aria-label="本地书签和窗口设置" aria-expanded="false">🔖</button></nav>
      <section id="menu" hidden><span id="folderTitle"></span><label><span>书签文件夹</span><select id="folders" aria-label="书签文件夹"></select></label><div id="list"></div><div id="size"><label for="width">窗口宽度</label><input id="width" type="number" min="120" max="3840" step="1"><button id="resize">应用</button></div><button id="normal">恢复普通浏览器窗口</button></section><div id="notice" role="status" hidden></div>`;
    document.documentElement.append(host);
    sheet = document.createElement("style");
    sheet.setAttribute("data-gbf-clean-ui", "");
    (document.head || document.documentElement).append(sheet);
    shadow.getElementById("back").addEventListener("click", () => action({ type: "gbf-clean:bar-history", direction: "back" }));
    shadow.getElementById("forward").addEventListener("click", () => action({ type: "gbf-clean:bar-history", direction: "forward" }));
    shadow.getElementById("more").addEventListener("click", () => {
      notice("");
      const menu = shadow.getElementById("menu");
      menu.hidden = !menu.hidden;
      shadow.getElementById("more").setAttribute("aria-expanded", String(!menu.hidden));
    });
    shadow.getElementById("folders").addEventListener("change", event => { folderId = event.target.value; draw(); });
    shadow.getElementById("resize").addEventListener("click", async () => {
      const width = Number(shadow.getElementById("width").value);
      const reply = await action({ type: "gbf-clean:bar-resize", width });
      if (reply) { shadow.getElementById("width").value = reply.width; notice(reply.width > width + 2 ? `Iron 实际窗口宽度为 ${reply.width} px。` : ""); }
    });
    shadow.getElementById("normal").addEventListener("click", async () => {
      if (await action({ type: "gbf-clean:bar-normal" })) close();
    });
    shadow.addEventListener("keydown", event => {
      if (event.key === "Escape") { shadow.getElementById("menu").hidden = true; shadow.getElementById("more").setAttribute("aria-expanded", "false"); notice(""); }
      event.stopPropagation();
    });
    for (const name of ["click", "pointerdown", "pointerup", "mousedown", "mouseup"]) shadow.addEventListener(name, event => event.stopPropagation());
    alignPage();
    observer = new MutationObserver(records => {
      if (records.some(record => !record.target.closest?.("[data-gbf-clean-ui]"))) scheduleAlignment();
    });
    observer.observe(document.documentElement, { childList:true, subtree:true });
    window.addEventListener("resize", scheduleAlignment);
    chrome.runtime.onMessage.addListener(messageListener);
  }
  // Install the controller before the async request so simultaneous navigation
  // and manual injection cannot mount two bars. Inactive pages mount no DOM.
  globalThis.__gbfBookmarkBar = { refresh, close };
  refresh();
})();
