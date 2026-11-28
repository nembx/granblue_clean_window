const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const chromium = process.env.GBF_HEADLESS_SHELL;
for (const [width, leftSpace, rightSpace, scrollbar] of [[500, 0, 0, 0], [320, 0, 0, 0], [350, 10, 20, 0], [335, 0, 0, 15]]) {
  test(`Mobage renders balanced gutters at ${width}px`, { skip: !chromium }, () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gbf-render-'));
    const page = path.join(directory, 'layout.html');
    const scripts = pathToFileURL(path.resolve(__dirname, '../extension')).href;
    try {
      fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>
        body { margin: 0 } main { position: absolute; inset: 0; display: flex }
        aside, nav { width: 64px; height: 100% } section { width: calc(100% - 64px); overflow: hidden auto }
        #mobage-game-container, #wrapper { position: relative } #wrapper { width: 320px; height: 1200px }
        #chat-open { position: fixed; left: 64px; margin-left: 280px }
        section { scrollbar-gutter: stable } ::-webkit-scrollbar { width: ${scrollbar}px }
      </style><main><aside><nav></nav></aside><section><div id="mobage-game-container"><div id="wrapper"></div>
      <div id="general-chat"><button id="chat-open" class="chat-mask"></button></div></div></section></main>
      <pre id="result"></pre><script src="${scripts}/shared.js"></script><script>
        const settings = { ...GBFClean.defaults, leftSpace: ${leftSpace}, rightSpace: ${rightSpace}, layoutRevision: 3 };
        let receive;
        window.chrome = { storage: { local: { get: async () => settings }, onChanged: { addListener() {} } },
          runtime: { onMessage: { addListener(listener) { receive = listener } } } };
      </script><script src="${scripts}/content.js"></script><script>
        async function measure(patch) {
          Object.assign(settings, patch);
          const status = await new Promise(resolve => receive({ type: 'gbf-clean:status' }, {}, resolve));
          const game = document.querySelector('#wrapper').getBoundingClientRect();
          return [game.left, innerWidth - game.right, game.width,
            document.querySelector('#chat-open').getBoundingClientRect().left - game.left, status.scrollbarWidth];
        }
        (async () => { document.querySelector('#result').textContent = JSON.stringify([
          await measure({}), await measure({ hideSidebars: false, leftSpace: 0, rightSpace: 0 }),
          await measure({ hideSidebars: true, enabled: false })]); })();
      </script>`);
      const html = execFileSync(chromium, ['--no-sandbox', '--single-process', '--disable-gpu',
        `--user-data-dir=${directory}`, `--window-size=${width},800`, '--dump-dom', pathToFileURL(page).href],
      { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] });
      const [hidden, shown, disabled] = JSON.parse(html.match(/<pre id="result">([^<]+)<\/pre>/)[1]);
      const extra = (width - scrollbar - 320 - leftSpace - rightSpace) / 2;
      assert.deepEqual(hidden, [extra + leftSpace, extra + rightSpace + scrollbar, 320, 280, scrollbar]);
      for (const native of [shown, disabled]) assert.deepEqual(native.slice(0, 4), [64, width - 384, 320, 280]);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
