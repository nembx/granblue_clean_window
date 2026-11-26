/* Offline browser demo: replace extension APIs with in-memory storage. */
(() => {
  let state = { ...GBFClean.defaults };
  const storageListeners = [];
  const messageListeners = [];
  globalThis.chrome = {
    storage: {
      local: {
        async get(defaults) { return { ...defaults, ...state, layoutRevision: 3 }; },
        async set(patch) {
          const changes = {};
          for (const [key, newValue] of Object.entries(patch)) {
            changes[key] = { oldValue: state[key], newValue };
            state[key] = newValue;
          }
          storageListeners.forEach(listener => listener(changes, "local"));
        }
      },
      onChanged: { addListener(listener) { storageListeners.push(listener); } }
    },
    runtime: {
      async sendMessage(message) { return { ok: message.factor === null || message.factor === 1 }; },
      onMessage: { addListener(listener) { messageListeners.push(listener); } }
    }
  };
  document.addEventListener("DOMContentLoaded", () => {
    for (const key of ["enabled", "hideSidebars", "leftSpace", "rightSpace"]) {
      document.getElementById(key).addEventListener("change", event => chrome.storage.local.set({
        [key]: event.target.type === "checkbox" ? event.target.checked : Number(event.target.value)
      }));
    }
    document.getElementById("reset").addEventListener("click", () => {
      chrome.storage.local.set({ ...GBFClean.defaults });
      for (const [key, value] of Object.entries(GBFClean.defaults)) {
        const input = document.getElementById(key);
        if (input) { if (input.type === "checkbox") input.checked = value; else input.value = value; }
      }
    });
    document.getElementById("pick").addEventListener("click", () => messageListeners.forEach(listener => listener({ type: "gbf-clean:pick", kind: "sidebar" }, {}, () => {})));
    document.getElementById("ok").addEventListener("click", () => {
      const block = document.createElement("p");
      block.textContent = "页面内容已更新 · 插件设置继续生效";
      document.getElementById("next").append(block);
    });
  });
})();
