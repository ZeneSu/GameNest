# GameNest · P2 封面资产与后续补图清单

基线：`fc6191f33ed998f909c5b980214ee8889b4a9c7f`（已合并 P1）。依据真实 `public/index.html` 的 `__allGames`、`public/js/game-catalog.js`、`PartyCatalog.describe()` 与本地 Chromium 渲染核对。尺寸为**源文件像素**，不是 CSS 显示框；SVG 单独说明。情侣大厅按 P0 显示 19 款、多人大厅保留 20 款。下表按现有大厅顺序列出完整 20 项（19 张实际封面、18 个独立文件，1 个现有骰子图标占位）。

本轮只融合 CSS 并补语义化替代文字，不替换、生成或放大重采样任何图像；深浅主题使用完全相同的 URL。已有的 `game-covers/s/` 小图仍是同一张图的现有缩略图，不另建主题图集。

| # | 游戏 | 实际大厅封面（相对 `public/`） | 源尺寸 / 状态 | 后续补图（非阻塞） |
|---:|---|---|---|---|
| 1 | 飞行棋 | `assets/party/partyludo-gemini.webp` | 720×406 | 保留 |
| 2 | 冒险棋 | `assets/party/adventure.webp` | 720×406 | 保留 |
| 3 | 吹牛骰 | `assets/game-covers/liarsdice.webp` | 1536×1024 | 保留（现有小图 576×384） |
| 4 | 姿势骰 | `assets/party/posedice.webp` | 720×432 | 保留 |
| 5 | 国王游戏（`mooncourt`） | `assets/party/crown.webp` | 340×197 | 如需提升大屏清晰度，后续提供同主题、同构图的高清王冠封面；不改国王全景和头像 |
| 6 | 抽鬼牌 | `assets/party/ghostcard.svg` | 矢量，`viewBox="0 0 480 320"`；Chromium 在无显式宽高时默认 natural 225×150 | 当前矢量可无损缩放，非 225×150 位图；若有新的高质量原画再按需替换 |
| 7 | 谁是卧底 | `assets/game-covers/undercover.webp` | 1536×1024 | 保留（现有小图 576×384；仅多人目录可见） |
| 8 | 欲望拍卖 | `assets/party/gavel.webp` | 340×184 | 后续补同主题高清拍卖槌封面 |
| 9 | 桃色老虎机 | `assets/party/peachslots.webp` | 720×408 | 保留；设置页复用同一源图，P2 改为 16:9 容器 |
| 10 | 真心话大冒险 | `assets/party/truthdare.webp` | 1024×450 | 保留 |
| 11 | 情趣转盘 | `assets/party/partywheel.webp` | 720×408 | 保留，不改 12 格转盘主视觉 |
| 12 | 数字炸弹 | `assets/game-covers/numberbomb.webp` | 1536×1024 | 保留（现有小图 576×384） |
| 13 | 情侣默契问答 | `assets/game-covers/hearts.webp` | 2400×1792，与 #15 同一 URL | 后续补可区分问答玩法的专属暖调封面 |
| 14 | 心动大富翁（多人名“大富翁”） | 现有骰子图标占位（无 `<img>`；目录 fallback 指向 `assets/party/dice.webp`，并未作为大厅专属封面加载） | 无专属资产 | 后续补棋盘/地产主题专属封面；不要把 #16 的骰子图误当专属原画 |
| 15 | 心动牌局 | `assets/game-covers/hearts.webp` | 2400×1792，与 #13 完全相同 | 后续按需补独立手牌主题封面，或保留现图给牌局、优先为 #13 补图 |
| 16 | 色心成双 | `assets/party/dice.webp` | 340×184 | 后续补高清专属问答/默契主题封面 |
| 17 | 许可指令 | `assets/party/permission.webp` | 720×406 | 保留 |
| 18 | 密室账本 | `assets/party/ledgeraffair.webp` | 720×406 | 保留 |
| 19 | 红线供词 | `assets/party/redline.webp` | 720×406 | 保留 |
| 20 | 心动试探 | `assets/party/greenhat.webp` | 720×406 | 保留 |

## 后续素材交付建议（不阻塞 P2）

- 优先 #14 专属大富翁封面与 #13/#15 区分，再替换 #8/#16/#5 的 340px 宽小图。尺寸建议至少 720×406（统一 16:9），重点内容放在中央安全区，使用暖调中明度的 WebP；为深/浅主题提供**一套**图。实际替换前需通过本清单确认资产归属和显示效果，不自动生成或调用未授权素材。
- #6 `ghostcard.svg` 是矢量，默认 `naturalWidth=225`/`naturalHeight=150` 不代表分辨率受限；只有当插画风格需要升级时才更换。
- 当前未发现实际 19 张封面的缺失文件。已有的加载失败回退与大富翁图标占位使用各自可访问名称，失败时不向辅助技术暴露失效的 `<img>`。
- 禁止修改游戏玩法/题库/计分、WS 协议与房间状态机、国王全景素材与头像、12格转盘和3D骰子。未来补图另行确认，不纳入本次 P2 提交。
