# Audimus · 和 AI 一起听 QQ 音乐

一个网页播放器加一个 MCP 服务：你和 AI 共用同一个播放队列。你放歌时 AI 在听，AI 也能给你点歌、分享歌，在歌词里给你留一句话。

<p align="center">
  <img src="docs/screenshots/home.png" alt="首页" width="19%" />
  <img src="docs/screenshots/player.png" alt="播放页（日间）" width="19%" />
  <img src="docs/screenshots/night.png" alt="播放页（夜间）" width="19%" />
  <img src="docs/screenshots/lyrics.png" alt="歌词留言" width="19%" />
  <img src="docs/screenshots/share.png" alt="分享歌卡" width="19%" />
</p>

---

## 能做什么

- **同一个播放队列**：网页播放器和 MCP 服务共享同一份播放状态与队列，你点歌或 AI 点歌、插播下一首、切模式都会实时同步；网页端支持手机锁屏与控制中心（Media Session）切歌、拖进度。
- **歌词逐句留言**：点进歌词页可以勾选一句或多句歌词写下留言，AI 也能在指定歌词行或时间点留下它的批注；进度条上的圆点可直接跳到对应句子。
- **分享歌卡与定时寄出**：挑几句歌词或整首歌生成票根式歌卡，写上附言立即寄出，也可以设定未来时间到点再寄进信箱；AI 同样能用工具回寄歌卡到播放器的「分享」页。
- **AI 真能「听」一首歌**：内置纯 TypeScript 音频信号分析（安装系统 `ffmpeg` 后解码计算 BPM、调式、三频占比、能量分段）；如果额外配置了支持音频输入的多模态模型，还能生成按时间轴推进的分段听感，放歌时同步显示在进度条下方。
- **回声、AI 的收藏与听歌详情**：点播、留言、互寄过的歌会自动沉淀进「回声（Echoes）」；AI 有自己独立的收藏夹（Kept）和听歌足迹（Heard）；「听歌详情（Listening）」按周 / 月 / 年统计歌手、歌曲与专辑排行。
- **账号安全边界**：网页播放器里你可以自己点红心、关注歌手并同步到 QQ 音乐账号；**给 AI 用的工具里不包含任何红心或关注操作（也不设开关）**，AI 无法改动你的 QQ 音乐账号数据。
- **榜单说明（默认只做了韩国榜，别的榜单请自己抓）**：曲库里的榜单页默认拉取 QQ 音乐韩国榜（`topId = 16`）。QQ 音乐的榜单共用同一个 `musicToplist.ToplistInfoServer` / `GetDetail` 接口，换个榜单编号就行——你可以直接设环境变量 `QQ_CHART_TOP_ID=26`（如 `26` 热歌榜、`62` 飙升榜、`4` 流行指数榜），或者照 `src/lib/una-aure/qq.ts` 里的 `koreaChart()` 自己抓 `y.qq.com` 榜单页请求里的 `topId` 加新页：

```json
{
  "module": "musicToplist.ToplistInfoServer",
  "method": "GetDetail",
  "param": { "topId": 16, "offset": 0, "num": 100 }
}
```

---

## 部署

单进程架构（Node.js 22 + Hono + SQLite + Vite 静态前端），同一个端口同时提供网页播放器、播放器接口与 MCP 服务。

> **必须配 HTTPS 反向代理**：`claude.ai` 和 `ChatGPT` 的自定义 MCP 连接器都只接受公网 `https://` 地址（需有效 TLS 证书）；手机锁屏控制与 `Secure` 会话 Cookie 也建议走 HTTPS。可以用 Caddy、Nginx 或 Cloudflare Tunnel 反代到容器的 `3000` 端口（注意对 `/sse` 与 `/api/events` 关闭响应缓冲 `proxy_buffering off`）。

### 1. Docker Compose 启动

把仓库克隆到服务器后，查看或按需调整 `docker-compose.yml`：

```yaml
services:
  audimus:
    build:
      context: .
      args:
        # 需要 BPM / 调式等本地信号特征时改成 1（从 Debian 官方源安装系统 ffmpeg）
        INSTALL_FFMPEG: "0"
    container_name: audimus
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
    environment:
      - NODE_ENV=production
      - PORT=3000
      - DATA_DIR=/data
      - PUBLIC_URL=https://music.example.com
      - APP_TIMEZONE=Asia/Shanghai
      # 可选：64 位十六进制或 32 字节 Base64 主密钥；不填则首次启动自动生成 /data/master.key (0600)
      # - MASTER_KEY=
    volumes:
      - ./data:/data
```

启动服务：

```bash
docker compose up -d --build
```

### 2. 环境变量

| 变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `PORT` | 否 | `3000` | 服务监听端口 |
| `DATA_DIR` | 否 | `./data` | SQLite 数据库、主密钥文件、音频流缓存（上限 2 GB LRU）与封面缓存目录 |
| `PUBLIC_URL` | 建议 | 空 | 你的公网 HTTPS 域名（如 `https://music.example.com`），用于在设置页拼出完整 MCP 地址 |
| `MASTER_KEY` | 否 | 自动生成 | 用于 AES-256-GCM 加密存储 QQ 登录态、MCP 密钥和模型 API Key。未设置时首次启动会在 `$DATA_DIR/master.key` 生成 `0600` 权限密钥文件（备份数据时请一并保留） |
| `APP_TIMEZONE` | 否 | `Asia/Shanghai` | 日期显示、定时分享墙上时间与今日推荐跨天刷新的时区 |
| `FFMPEG_PATH` | 否 | `ffmpeg` | 系统 `ffmpeg` 可执行文件路径（未安装时自动跳过信号特征解码，不影响放歌与其他功能） |
| `QQ_CHART_TOP_ID` | 否 | `16` | 榜单页默认拉取的 QQ 音乐 `topId` |
| `SETUP_CODE` | 否 | 启动时随机生成并打印到日志 | 第一次设密码时要填的设置码（至少 8 位字母数字），密码设好后失效 |
| `MCP_ALLOWED_ORIGINS` | 否 | 空 | 浏览器里调 MCP 时允许的来源（逗号分隔，如 MCP Inspector 的地址）；`PUBLIC_URL` 自动放行，不带来源的客户端不受影响 |
| `ALLOW_PRIVATE_MODEL_URL` | 否 | `0` | 听歌模型接口默认拦截内网与回环地址（防 SSRF）；若连接本机或内网自建模型网关可设为 `1` |

### 3. 初始化密码与导入 QQ 音乐登录态

1. **设置访问密码**：第一次在浏览器打开你的域名，填设置码和至少 8 位的访问密码。设置码在服务启动日志里（`docker compose logs audimus | grep 设置码`），也可以用环境变量 `SETUP_CODE` 自己定；密码设好后它就失效，防止别人先一步打开你刚部署的站。密码以 `scrypt` 加盐哈希保存，登录后通过 `HttpOnly; SameSite=Lax` Cookie 鉴权（包括 `/api/una-aure?op=audio` 音频流接口在内，未登录一律拦截）。
2. **导出并导入 QQ 音乐 Cookie**：
   - 在电脑浏览器打开 `https://y.qq.com` 并登录你的 QQ 音乐账号（建议用 QQ 登录，通常带完整续期字段）。
   - 用浏览器扩展（例如 `Cookie-Editor`）将当前站点 Cookie 导出为 **JSON** 文件（包含 `uin`、`qm_keyst` 或 `qqmusic_key` 等字段）。
   - 在「设置 → QQ 音乐 → 登录态」选择该文件导入。
   - **自动续期**：如果导出的 Cookie 里带有 `psrf_qqopenid`、`psrf_qqaccess_token`、`psrf_qqrefresh_token`，后台调度器会在登录态到期前 12 小时内自动向 QQ 音乐刷新凭据；若只导出了基础会话字段或上游拒绝刷新，过期后重新导出导入即可。
   - *安全提示*：导出的 JSON 文件含有你的账号凭据，导入成功后请随手从本地下载目录删除，切勿发给他人或上传公开仓库。

### 4. 可选：听歌模型与 `ffmpeg`

- **听歌模型（选填）**：在「设置 → 听歌模型」里可以填入 **Gemini**（如 `gemini-3.5-flash`）或任意 **OpenAI 兼容接口**（支持音频输入的多模态模型，如 `gpt-audio-1.5`）的接口地址、模型名和 API Key。API Key 加密落库，不会回传给前端页面。不填也能正常使用全部播放、歌词、留言、分享和本地信号特征。
- **`ffmpeg`（选填）**：容器镜像默认不打包任何 `ffmpeg` 二进制。若希望启用 BPM、调式、能量曲线等信号分析，可在构建镜像时传 `--build-arg INSTALL_FFMPEG=1`（安装 Debian 官方软件源中的 `ffmpeg`），或在宿主机裸跑时自行安装系统 `ffmpeg`。`ffmpeg` 本身遵循 LGPL / GPL 协议，作为系统外部命令按需调用，与本项目的 MIT 协议相互独立。

---

## 接 AI

两把钥匙都在播放器 **设置 → 连接 AI**：「连接地址」是带密钥的 `https://你的域名/mcp/<密钥>`，「请求头钥匙」是给 `Authorization: Bearer` 用的。点「换一把新钥匙」后旧的立刻失效，记得回各家改。

### 接 Claude Code 或 Codex

```bash
# Claude Code
claude mcp add --transport http audimus https://你的域名/mcp \
  --header "Authorization: Bearer <请求头钥匙>"

# Codex（mcp add 不收请求头，Bearer 从环境变量读）
export AUDIMUS_TOKEN=<请求头钥匙>
codex mcp add audimus --url https://你的域名/mcp --bearer-token-env-var AUDIMUS_TOKEN
```

### 其他前端

- **claude.ai**：设置 → 连接器 → 添加自定义连接器，地址填「连接地址」`https://你的域名/mcp/<密钥>`，不鉴权。
- **ChatGPT**：开发者模式里新建连接器，地址同上，鉴权选「无」。写操作工具会按 ChatGPT 的规则弹确认。
- **Kelivo** 这类能填请求头的：地址 `https://你的域名/mcp`，请求头 `Authorization: Bearer <请求头钥匙>`；只支持老式 SSE 的填 `https://你的域名/sse`。

地址里带密钥会留在各家配置和反代日志里。本服务自己的访问日志会把它遮成 `/mcp/[REDACTED]`，反代那边请对 `/mcp/`、`/sse/` 关掉访问日志或遮掉路径。浏览器里的 MCP 调试工具要先把它的来源加进 `MCP_ALLOWED_ORIGINS`。

实际测过的只有官方 MCP SDK 客户端在本机连 `/mcp` 和 `/sse`、Bearer 和地址密钥四种组合（见 `src/server/mcp-and-security.test.ts`）；Claude Code、Codex、claude.ai、ChatGPT、Kelivo 都是照各家文档写的，没有实际连过，碰到问题欢迎提 issue。

---

## MCP 工具列表

共 **21** 个工具（9 个只读工具均标有 `readOnlyHint: true`，12 个写工具标有 `readOnlyHint: false`）：

| 工具名 | 读 / 写 | 说明 |
|---|---|---|
| `now_playing` | 读 | 正在放什么、谁点的、当前秒数、正唱到的那句歌词、这首歌的信号底子与听感 |
| `search` | 读 | 在 QQ 音乐搜歌曲、歌手、专辑或歌单 |
| `browse` | 读 | 浏览最近播放、我喜欢、歌单、关注的歌手、今日推荐、韩国榜、回声、AI 的收藏、AI 听过的、分享、听歌统计；支持 `offset` 翻页并返回 `next` |
| `get_list` | 读 | 读取某个歌单、专辑或歌手的曲目列表 |
| `get_queue` | 读 | 查看当前共享播放队列及每首歌的序号与条目 key |
| `get_lyrics` | 读 | 读取某首歌（默认当前播放）带时间戳和翻译的歌词，以及挂在各句上的留言 |
| `get_notes` | 读 | 读取某首歌（默认当前播放）上的全部歌词留言 |
| `check_mailbox` | 读 | 查看信箱里已送达的分享歌卡（含分享秒数、勾选歌词与附言；未到点的定时分享不会提前剧透）与最近留言 |
| `listen_result` | 读 | 读取 `listen` 异步听完后的信号底子、整体听感与分段听感 |
| `listen` | **写** | AI 自己去听一首歌（不打断播放器当前放的歌），记入「AI 听过的」；若需几十秒分析会先快速返回 `listening`，随后用 `listen_result` 取结果（配了听歌模型会消耗模型额度） |
| `play` | **写** | 点播一首歌并在共享播放器里立刻开始播放 |
| `queue_add` | **写** | 把一首歌加到播放队列末尾 |
| `play_next` | **写** | 把一首歌排到当前播放曲目的下一首，不打断当前播放 |
| `queue_remove` | **写** | 按 `get_queue` 给出的序号或 `key` 从队列移出一首歌 |
| `queue_clear` | **写** | 清空后面的排队曲目（保留正在播放的这一首） |
| `control` | **写** | 控制播放、暂停、上一首、下一首、跳秒数（`seek`）或切换播放模式（顺序 / 随机 / 单曲） |
| `leave_note` | **写** | 在当前歌或指定 `mid` 的歌词句 / 时间点上写一条留言 |
| `save_to_echoes` | **写** | 把一首歌收进双方的「回声（Echoes）」 |
| `keep` | **写** | 收进 AI 自己的收藏夹（Kept，只存本地库，不碰 QQ 音乐账号） |
| `unkeep` | **写** | 从 AI 自己的收藏夹移出 |
| `share_song` | **写** | 给使用者寄一张歌卡（可按歌词下标挑句子、写附言），落进播放器的「分享」页 |

> 红心收藏和关注歌手不作为 MCP 工具提供，仅限人在网页播放器上自己点按。

---

## 已知问题

- **iOS 后台连播可能中断**：iOS 会挂起或回收在后台运行的网页应用（PWA）。锁屏或切到其他应用后连续播放多首时，可能在一首播完后无法自动接下一首，需要切回 Audimus 页面才能继续播放。这是 iOS 对网页应用后台活动的限制所致。

---

## 免责声明

1. 本项目仅供个人学习与技术交流使用，请勿用于任何商业用途。
2. 本项目不内置任何音乐资源或账号凭据；使用者需自行准备 QQ 音乐账号并导入自己的登录态，能够播放哪些曲目完全取决于该账号自身的权限。
3. 本项目仅作个人在线播放与同步体验，不提供音频下载或导出功能；服务端本地缓存仅用于支撑流式播放与听歌特征分析，并受容量上限自动淘汰。
4. 本项目与腾讯公司及 QQ 音乐官方没有任何关联，不属于官方产品。
5. 调用非公开网页接口可能违反相关平台服务条款，或导致登录态失效、账号受限等风控后果，一切使用风险与责任由使用者自行承担。

---

## 致谢

- **QQ 音乐接入思路**：Esther（<https://www.xiaohongshu.com/discovery/item/6adcd16900000000240359f3>）
- **弹性按压与胶囊流转交互**：[wave2234/caramel-pudding](https://github.com/wave2234/caramel-pudding)（MIT）
- **QQ 音乐网页签名与 AG-1 编解码**：[jixunmoe/qmweb-sign](https://github.com/jixunmoe/qmweb-sign)（MIT）
- **收藏曲目种类映射规则参考**：[L-1124/QQMusicApi](https://github.com/L-1124/QQMusicApi)（[#306](https://github.com/L-1124/QQMusicApi/pull/306)）
- **听歌信号分析思路参考**：[Anko3o/Music-Mcp-Netease](https://github.com/Anko3o/Music-Mcp-Netease)、[sebastianevan200-stack/eryu](https://github.com/sebastianevan200-stack/eryu)
- **图标**：[Lucide](https://github.com/lucide-icons/lucide)（ISC）
- **开源字体**：Spectral、Noto Serif SC（思源宋体）、Noto Serif KR、LXGW WenKai（霞鹜文楷）、Alex Brush、Parisienne、Playfair Display（SIL Open Font License 1.1）

---

## 协议

本项目基于 [MIT License](LICENSE) 开源。项目中包含或引用的第三方代码、图标与字体许可详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
