/* Local bookmark helpers, shared by the background worker and offline tests. */
(() => {
  function webURL(value) {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch { return null; }
  }
  function tree(nodes) {
    return nodes.map(node => ({ id: node.id, title: node.title || "未命名",
      ...(node.url ? { url: webURL(node.url), unavailable: !webURL(node.url) }
        : { children: tree(node.children || []) }) }));
  }
  function find(nodes, id) {
    for (const node of nodes) {
      if (node.id === id) return node;
      const child = node.children && find(node.children, id);
      if (child) return child;
    }
    return null;
  }
  function initialFolder(nodes) {
    const roots = nodes[0]?.children || [];
    return roots.find(node => node.id === "1") || roots.find(node => node.children) || nodes[0];
  }
  const api = Object.freeze({ webURL, tree, find, initialFolder });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.GBFBookmarks = api;
})();
