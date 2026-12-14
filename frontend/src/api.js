export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function appPath(path) {
  return path.startsWith("/api/") ? "." + path : path;
}

export function errorMessage(error) {
  if (error instanceof ApiError) return error.message;
  return "暂时无法连接服务器，请重试。";
}

export function responseError(status, payload) {
  if (status === 409) return "这条记录已在其他页面或设备更新。";
  if (status === 401) return "登录已失效，请刷新页面重新登录。";
  if (status === 403) return "当前请求未获授权，请刷新页面后重试。";
  if (status === 404) return "记录已不存在，请刷新列表。";
  if (status === 410) return "图片预览已过期，请重新保存。";
  if (status === 413 && typeof payload?.detail !== "string") return "上传内容超过服务器大小限制。";
  if (typeof payload?.detail === "string" && payload.detail.trim()) return payload.detail;
  if (typeof payload?.message === "string" && payload.message.trim()) return payload.message;
  if (Array.isArray(payload?.detail)) return "提交的数据格式有误，请检查已填写的字段。";
  return "服务器未能完成操作，请重试。";
}

export async function request(path, options = {}, responseType = "json") {
  const { body, ...otherOptions } = options;
  const binary = body instanceof Blob;
  const response = await fetch(appPath(path), {
    cache: "no-store",
    ...otherOptions,
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": binary ? body.type : "application/json" },
          body: binary ? body : JSON.stringify(body),
        }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new ApiError(response.status, responseError(response.status, payload));
  }
  if (response.status === 204) return undefined;
  if (responseType === "response") return response;
  return response.json();
}
