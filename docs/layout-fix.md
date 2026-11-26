# 1.1.0 布局错乱修复记录

来源：2026-11-25 用户提供的 `gbf-layout-diagnostic.json`。

## 捕获到的错误

| 层级 | 原页面 | 1.0.0 修改后 |
| --- | --- | --- |
| 平台外层 | `display:flex; position:absolute` | `display:block; position:static` |
| 游戏顶部 | `top:0`，与左栏并排 | 游戏顶部移动到 `560px`，左栏在上方 |
| `#wrapper` | 宽 320 px，`position:relative` | 宽 500 px，`position:static` |
| 选中区域 | 完整游戏在 `#mobage-game-container` | 只选中活动正文 `#cnt-teamraid-top` |
| 侧栏 | 左侧匿名包装中的 nav、右侧 `#cnt-submenu-navi-vertical` | 未匹配；误命中游戏内 `.prt-global-menu` |

## 可运行的反馈循环

命令：`node --test --test-name-pattern='captured page' tests/content.test.cjs`。

夹具保留原始计算样式、坐标、层级和游戏相关选择器。测试通过真实内容脚本生成样式，再断言这些样式是否覆盖原始 flex、定位和宽度。

修正前输出：

```text
✖ keep native horizontal flex layout: 'block' !== 'flex'
✖ promote saved inner selection to complete game
```

先移除祖先布局覆盖后，flex 断言通过，左栏占位和根选区断言继续失败。随后修正完整根识别、左右栏选择、原始宽度，两个结构回归变绿。新增宽度放大回归要求通过浏览器缩放 API 调整，而不能向活动正文或任何祖先注入 CSS zoom 或清空定位。

## 修正

- 不再把祖先宽度、display、position、transform、overflow 统一清空。
- 活动正文选区提升到完整平台游戏容器；原始宽度取自 320 px wrapper。
- 通过游戏祖先路径上的导航包装识别整个左侧占位；明确识别右侧竖栏。
- 删除游戏内菜单选择器，避免误隐藏。
- 页面宽度使用浏览器缩放；保存原缩放并在暂停或导航时恢复。使用每标签页串行队列，避免拖动滑块时竞争。
- 固定定位的聊天按钮保留内部偏移，将横向原点对齐到游戏容器。

## 验证限制与预防

结构回归及浏览器 API mock 测试通过。环境无法启动真实浏览器，因此没有把 mock 通过表述为真实游戏渲染已验证。

原先的测试只验证了合成页面，无法覆盖平台的实际布局。保留这份真实结构夹具，并将适配范围收敛到完整游戏容器，防止再次用全局样式重置处理局部布局问题。最终视觉效果仍需在登录后的游戏页验证。
