# CozyWeb 图像处理

内部 FastAPI 服务。Pillow 负责校验、压缩并生成 WebP 缩略图。每次处理一张，单张输入上限为 20 MiB 和 2400 万像素。大图输出上限为 5 MiB，缩略图输出上限为 256 KiB。

`POST /internal/v1/images/prepare` 接收图片原始字节。请求的 `Content-Type` 使用 PNG、JPEG、WebP 或 GIF 对应的 MIME 类型。已配置密钥时，调用方通过 `X-Image-Service-Key` 提供同一个服务密钥。

响应类型为 `application/octet-stream`，内容依次为处理后的大图和 WebP 缩略图。`X-Image-Mime-Type` 提供大图类型，`X-Image-Length` 提供大图的字节数和缩略图的起点。`GET /healthz` 提供容器健康检查。

## 部署

可以在本仓库的 `image-worker/` 目录直接部署。现有服务也可沿用生产目录 `/opt/homelab/compose/fastapi/image-worker`。创建专用内网后，在目录内配置仅管理员可读的 `.env`。提示词库与图片服务从同一文件读取密钥。

```bash
docker network create --internal cozyweb_image_internal
umask 077
python3 -c 'import secrets; print("IMAGE_SERVICE_KEY=" + secrets.token_hex(32))' > .env
docker compose up -d --build --wait
```
