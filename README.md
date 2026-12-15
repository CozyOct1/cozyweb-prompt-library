# CozyWeb 私人提示词库

面向个人的自托管提示词库。集中管理 Prompt、Skill 和 MCP 安装提示词，用标签和搜索找到条目，填好变量后直接复制。

前端为 **HeroUI v3 + React 19 + Tailwind CSS v4（Vite）** 单页应用，后端为 FastAPI + SQLite。界面支持明暗主题、键盘快捷键、桌面/移动双栏布局，以及草稿恢复和编辑冲突处理。

[访问站点](https://prompts.cozyweb.cloud/) · [图像处理服务](image-worker/README.md)

## 架构

```mermaid
flowchart LR
  B[浏览器<br/>HeroUI v3 SPA] --> A[FastAPI app.py]
  A --> D[(SQLite 索引与缩略图)]
  A --> M[(原图目录)]
  A --> W[内网 image-worker<br/>校验 / 压缩 / 缩略图]
```

## 目录

- [快速开始](#快速开始)
- [使用说明](#使用说明)
  - [条目与快捷键](#条目与快捷键)
  - [示例图片](#示例图片)
- [部署与维护](#部署与维护)
  - [腾讯云服务器部署](#腾讯云服务器部署)
  - [备份与恢复](#备份与恢复)
- [项目结构](#项目结构)

## 快速开始

需要 Python 3.12、Node.js 20+ 与 npm。前端构建产物输出到 `web/`，后端直接托管该目录。

```bash
cd frontend
npm ci
npm run build
cd ..
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8787
```

打开 [本机提示词库](http://127.0.0.1:8787/)。首次打开是空库，新建记录后立即写入 `.data/library.sqlite3`。可运行 `curl -fsS http://127.0.0.1:8787/healthz` 检查服务。

前端开发时可用 Vite 热更新，`VITE_API_TARGET` 指向正在运行的后端。

```bash
cd frontend
npm run dev
# 默认代理到 http://127.0.0.1:8787；可用 VITE_API_TARGET 覆盖
```

## 使用说明

### 条目与快捷键

存储和复制 Prompt、Skill、MCP。三个入口共享自定义标签。Prompt 保存正文，标记为文生图的条目可以带示例图片。Skill 和 MCP 保存安装提示词。

输入 `{{主题}}` 或 `{{ audience }}` 可建立变量。打开条目可填值、预览并复制结果，保存的正文保持原始内容。

可在「管理」里查看回收站、批量重命名或合并标签。回收站保留条目的最新内容，直到手动永久删除。

条目可置顶或创建副本。列表按最近更新排序时优先显示置顶条目，也可单独筛选置顶。副本复用原条目的示例图片。搜索可匹配图片模型名称。可用 `⌘/Ctrl+K` 跳到搜索，按 Enter 打开第一条结果，或在编辑时用 `⌘/Ctrl+S` 保存。

### 示例图片

如需上传示例图片，在另一个终端进入仓库根目录并启动图像服务。

```bash
PYTHONPATH=./image-worker .venv/bin/python -m uvicorn worker:app --host 127.0.0.1 --port 8790
```

为提示词库设置图像服务地址，再启动或重启应用。

```bash
PROMPT_LIBRARY_IMAGE_SERVICE_URL=http://127.0.0.1:8790 \
  .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8787
```

文生图 Prompt 可以添加最多 8 张示例图片。为每张图直接填写生成模型名称。已有旧图片显示为「未标注模型」，编辑条目可补上标签。已有图片可在编辑器中查看压缩前后的画质和体积，选择压缩图后保存才会更新条目。保存替换或移除后，系统立即清理已无条目引用的大图和缩略图。

图库和编辑区先加载缩略图，点开缩略图可查看大图。上传文件通过二进制发给提示词库后端，由 [内网图像服务](image-worker/README.md) 校验、压缩和生成缩略图。处理结果暂存 30 分钟供预览和保存。

示例图片支持 JPEG、PNG、WebP 和 GIF，单张可上传 20 MiB、2400 万像素，保存大图上限 5 MiB。静图长边上限为 2560 像素，合适的小图直接采用，其他静图优先尝试高质量 WebP。大图按 SHA-256 去重后存到本地磁盘，总量上限 5 GiB。SQLite 保存条目当前内容、图片索引和缩略图。正文等文本总量上限 8 MiB。大图由多个条目共用时，在最后一处引用被移除后回收。回收站中的条目也计入容量。磁盘可用空间不足以预留 2 GiB 时暂停写入图片。

## 部署与维护

本机开发绑定回环地址。需要登录时，将 `PROMPT_LIBRARY_USER` 和 `PROMPT_LIBRARY_PASSWORD` 一起设置，页面与业务 API 使用同一个账号密码。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PROMPT_LIBRARY_USER` / `PROMPT_LIBRARY_PASSWORD` | 未设置 | 同时设置后启用登录验证 |
| `PROMPT_LIBRARY_PORT` | `8787` | Compose 发布到宿主机回环的端口 |
| `PROMPT_LIBRARY_BASE_PATH` | `/` | 应用挂载路径 |
| `PROMPT_LIBRARY_DB` | `.data/library.sqlite3` | 本地运行时的 SQLite 数据库路径 |
| `PROMPT_LIBRARY_DATA_DIR` | `./data` | Compose 数据目录挂载 |
| `PROMPT_LIBRARY_MEDIA_DIR` | `./media` | Compose 原图目录挂载 |
| `PROMPT_LIBRARY_IMAGE_SERVICE_URL` | 空 | 内网图像服务地址，留空则不上传示例图片 |
| `IMAGE_SERVICE_KEY` | 空 | 调用图像服务的共享密钥 |
| `PIP_INDEX_URL` | 空 | 构建时 PyPI 镜像地址 |

### 腾讯云服务器部署

需要 Docker 和 Docker Compose V2。部署文件可放在 `/opt/homelab/compose/prompt-library/`，数据库目录使用 `/opt/homelab/data/prompt-library/`，原图目录使用 `/var/lib/prompt-library-media/`。把 `.env.example` 复制成 `.env` 后，设置登录账号 `PROMPT_LIBRARY_USER` 和随机强密码 `PROMPT_LIBRARY_PASSWORD`。

先启动 [内网图像服务](image-worker/README.md)。提示词库 Compose 会加入 `cozyweb_image_internal` 网络，默认从仓库内的 `image-worker/.env` 读取内部密钥。图像服务若沿用现有服务器目录，可通过 `PROMPT_LIBRARY_IMAGE_ENV_FILE=/opt/homelab/compose/fastapi/image-worker/.env` 指定密钥文件。

```bash
sudo install -d -m 0750 -o 10001 -g 10001 /opt/homelab/data/prompt-library
sudo install -d -m 0700 -o 10001 -g 10001 /var/lib/prompt-library-media
cp .env.example .env
chmod 600 .env
# 编辑 .env，确认账号并填写密码
docker compose up -d --build --wait
curl --fail http://127.0.0.1:8787/healthz
```

国内服务器访问 PyPI 不稳定时，可在 `.env` 设置镜像后重建，镜像地址也作为构建参数传给容器：

```bash
PIP_INDEX_URL=https://mirrors.cloud.tencent.com/pypi/simple
```

升级前先保留旧版完整 SQLite 快照，配置 `PROMPT_LIBRARY_MEDIA_DIR` 指向原图目录。首次启动校验并写入原图文件，随后更新数据库索引并压缩旧库。升级时，服务为每个条目保留当前内容，并清理旧记录及只被旧记录引用的图片。从服务快照恢复时需要同时还原数据库和对应的原图目录。

默认只向宿主机回环发布 8787。用 Caddy 提供 HTTPS 时，将现有 Caddy 容器加入 Compose 创建的 `prompt_library_edge` 网络，并按 [Caddy 示例](Caddyfile.example) 反代。容器内的应用验证账号密码。域名和端口按服务器实际配置选择。

Caddy 在 `prompts.cozyweb.cloud` 根路径代理到 `prompt-library:8080`，`PROMPT_LIBRARY_BASE_PATH` 设为 `/`。Caddy 的 Compose 把 `prompt_library_edge` 声明为外部网络。旧 `www` 站点的 `/prompts` 和 `/prompts/*` 永久跳转到新域名，会去掉 `/prompts` 前缀并保留查询参数。其他 `www` 路径继续跳转到博客主域名。

### 备份与恢复

服务器每日快照包含 SQLite 索引和该时点引用的全部原图。容器以数据库属主身份读取 WAL 数据库，宿主机校验后发布到 `/var/lib/prompt-library-backup/`，仅 root 可访问。保留最近 14 份快照。备份中的相同原图共用一份数据，与线上原图使用独立文件。删除的图片随引用它的快照过期后释放备份空间。

#### 安装定时任务

把 `backup.py` 和 `ops/` 随应用代码放到 `/opt/homelab/compose/prompt-library/`，在使用 systemd 的 Docker 主机上执行。首次手动启动服务可确认数据库访问和文件权限。定时器每天北京时间 02:15 开始，允许最多 5 分钟随机延迟。

```bash
cd /opt/homelab/compose/prompt-library
sudo install -m 0644 ops/prompt-library-backup.service ops/prompt-library-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start prompt-library-backup.service
sudo journalctl -u prompt-library-backup.service -n 20 --no-pager
sudo systemctl enable --now prompt-library-backup.timer
systemctl list-timers prompt-library-backup.timer
```

原图和本机快照都位于 `/opt/homelab` 之外。周度 GitHub 加密归档只会捕获该服务的 SQLite 索引。在另一台机器上保留完整副本时，可将校验通过的快照目录加密后复制到其他设备。开发环境可用 `python3 backup.py create --source .data/library.sqlite3 --output .backup`，由数据库属主运行。

#### 恢复快照

恢复前先校验快照。以下示例保留替换前的数据库及媒体目录供回滚，同时支持旧版独立 SQLite 快照。将 `snapshot` 改为实际路径。恢复中途失败时，保持服务停止，检查后继续恢复或回滚。

```bash
cd /opt/homelab/compose/prompt-library
snapshot=/var/lib/prompt-library-backup/prompt-library-YYYYMMDDTHHMMSSffffffZ
sudo bash -s -- "$snapshot" <<'RESTORE'
set -euo pipefail
snapshot=$1
data=/opt/homelab/data/prompt-library
media=/var/lib/prompt-library-media
python3 backup.py verify "$snapshot"
rollback=$(mktemp -d /var/lib/prompt-library-restore.XXXXXXXX)
printf '旧库和原图保留目录：%s\n' "$rollback"
install -d -m 0700 -o 10001 -g 10001 "$rollback/new-media"
if [ -d "$snapshot" ]; then
  cp -a "$snapshot/library.sqlite3.images/." "$rollback/new-media/"
  chown -R 10001:10001 "$rollback/new-media"
  snapshot="$snapshot/library.sqlite3"
fi
install -m 0600 -o 10001 -g 10001 "$snapshot" "$rollback/replacement.sqlite3"
systemctl stop prompt-library-backup.timer prompt-library-backup.service
docker compose stop prompt-library
for name in library.sqlite3 library.sqlite3-wal library.sqlite3-shm; do
  if [ -e "$data/$name" ]; then
    mv -- "$data/$name" "$rollback/$name"
  fi
done
mv -- "$media" "$rollback/old-media"
mv -- "$rollback/new-media" "$media"
mv -- "$rollback/replacement.sqlite3" "$data/library.sqlite3"
docker compose up -d --force-recreate --wait prompt-library
curl --fail --silent --show-error http://127.0.0.1:8787/healthz
systemctl start prompt-library-backup.timer
RESTORE
```

启动后登录页面，核对条目和图片。若需回滚，停止定时备份和应用，将当前数据库、WAL、SHM 及原图目录移到另一私有目录，再将旧文件和 `old-media` 按原路径移回，重新创建容器并启动定时备份。

## 项目结构

后端采用 FastAPI 和 SQLite；前端采用 HeroUI v3、React 19、Tailwind CSS v4 和 Vite，构建产物输出到 `web/`。

| 路径 | 用途 |
| --- | --- |
| `app.py`、`auth.py`、`media.py` | 应用、账号验证与图库 |
| `frontend/` | HeroUI v3 + React 前端源码（Vite） |
| `web/` | 前端构建产物，由 `npm run build` 生成 |
| [`image-worker/`](image-worker/README.md) | 处理上传图片的内网服务 |
| `backup.py`、`ops/` | 数据库与原图快照及定时任务 |

修改前端后运行 `cd frontend && npm run build`，`web/` 会自动更新。不要直接编辑 `web/` 中的哈希化资源。

检索、编辑及变量填充流程参考 [AI Gist](https://www.getaigist.com/)，界面和业务代码为本项目实现。
