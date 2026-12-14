from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import re
import secrets
import time
from urllib.parse import parse_qs, urlsplit

from fastapi import HTTPException, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.datastructures import Headers, MutableHeaders

from media import IMAGE_TYPES, MAX_SOURCE_BYTES


SESSION_COOKIE = "prompt_library_session"
SESSION_AGE = 12 * 60 * 60
FORM_MAX_BYTES = 8 * 1024
PUBLIC_ASSETS = {
    "/assets/signin.css",
    "/assets/signin.js",
    "/assets/library-mark.svg",
    "/assets/library-icon-32.png",
    "/assets/library-icon-180.png",
    "/assets/library-icon-192.png",
    "/assets/library-icon-512.png",
    "/assets/library-empty.svg",
    "/assets/library.webmanifest",
}


def is_public_asset(path: str) -> bool:
    # Vite emits hashed JS/CSS under /assets; they contain no private data.
    return path in PUBLIC_ASSETS or path.startswith("/assets/")


class LibrarySession:
    def __init__(self, user: str, password: str, base_path: str):
        if bool(user) != bool(password):
            raise RuntimeError("PROMPT_LIBRARY_USER and PROMPT_LIBRARY_PASSWORD must be set together")
        if ":" in user:
            raise RuntimeError("PROMPT_LIBRARY_USER cannot contain a colon")
        if not re.fullmatch(r"(?:/[A-Za-z0-9_-]+)*/?", base_path):
            raise RuntimeError("PROMPT_LIBRARY_BASE_PATH must be an absolute application path")
        self.required = bool(user)
        self.user = user.encode()
        self.password = password.encode()
        self.base_path = base_path.rstrip("/") + "/"
        self.signing_key = (
            hashlib.pbkdf2_hmac(
                "sha256", self.user + b"\x00" + self.password,
                b"prompt-library-session-v1:" + self.base_path.encode(), 200_000,
            )
            if self.required else b""
        )

    def matches(self, user: bytes, password: bytes) -> bool:
        user_matches = hmac.compare_digest(user, self.user)
        password_matches = hmac.compare_digest(password, self.password)
        return user_matches and password_matches

    def basic(self, authorization: str) -> bool:
        scheme, _, encoded = authorization.partition(" ")
        if scheme.lower() != "basic":
            return False
        try:
            credentials = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError):
            return False
        user, separator, password = credentials.partition(b":")
        return bool(separator) and self.matches(user, password)

    def signature(self, payload: str) -> str:
        return hmac.new(self.signing_key, payload.encode("ascii"), "sha256").hexdigest()

    def session_token(self, headers: Headers) -> str | None:
        for cookie in headers.get("cookie", "").split(";"):
            name, _, token = cookie.strip().partition("=")
            if name != SESSION_COOKIE or len(token) > 160:
                continue
            payload, separator, signature = token.partition(".")
            expires, dash, nonce = payload.partition("-")
            if not separator or not dash or not nonce or not (
                len(expires) <= 12 and expires.isascii() and expires.isdecimal()
                and payload.isascii() and signature.isascii()
            ):
                continue
            now = int(time.time())
            if now < int(expires) <= now + SESSION_AGE and hmac.compare_digest(signature, self.signature(payload)):
                return token
        return None

    def has_session(self, headers: Headers) -> bool:
        return self.session_token(headers) is not None

    def redirect(self, suffix: str = "") -> RedirectResponse:
        return RedirectResponse(self.base_path + suffix, status_code=303)

    def cookie(self, response: Response, request: Request, *, create: bool):
        # Non-loopback deployments always set Secure, even if TLS terminates at Caddy.
        options = {
            "path": self.base_path,
            "httponly": True,
            "samesite": "lax",
            "secure": is_secure(request.scope, request.headers),
        }
        if create:
            payload = f"{int(time.time()) + SESSION_AGE}-{secrets.token_urlsafe(18)}"
            response.set_cookie(
                SESSION_COOKIE, f"{payload}.{self.signature(payload)}", max_age=SESSION_AGE, **options,
            )
        else:
            response.delete_cookie(SESSION_COOKIE, **options)

    async def signin(self, request: Request) -> RedirectResponse:
        if not self.required:
            return self.redirect()
        failure = self.redirect("signin?error=1")
        content_type = request.headers.get("content-type", "").partition(";")[0].strip().casefold()
        if content_type != "application/x-www-form-urlencoded":
            return failure
        body = bytearray()
        async for chunk in request.stream():
            if len(chunk) + len(body) > FORM_MAX_BYTES:
                return failure
            body.extend(chunk)
        try:
            fields = parse_qs(body.decode("utf-8"), keep_blank_values=True, errors="strict", max_num_fields=4)
        except (UnicodeError, ValueError):
            return failure
        username = fields.get("username", [])
        password = fields.get("password", [])
        if len(username) != 1 or len(password) != 1 or not self.matches(username[0].encode(), password[0].encode()):
            return failure
        response = self.redirect()
        self.cookie(response, request, create=True)
        return response


def request_uses_https(scope: dict, headers: Headers) -> bool:
    return scope["scheme"] == "https" or headers.get("x-forwarded-proto", "").casefold() == "https"


def is_secure(scope: dict, headers: Headers) -> bool:
    if request_uses_https(scope, headers):
        return True
    try:
        host = urlsplit("//" + headers.get("host", "")).hostname
    except ValueError:
        return True
    return host not in {"localhost", "127.0.0.1", "::1"}


def same_origin(scope: dict, headers: Headers, *, form: bool) -> bool:
    fetch_site = headers.get("sec-fetch-site", "")
    if fetch_site in {"cross-site", "same-site"}:
        return False
    origin = headers.get("origin")
    referrer = headers.get("referer") if form and origin is None else None
    if origin is None and referrer is None:
        return True
    try:
        source = urlsplit(referrer if origin is None else origin)
    except ValueError:
        return False
    return (
        source.scheme == ("https" if request_uses_https(scope, headers) else "http")
        and source.netloc.casefold() == headers.get("host", "").casefold()
        and (referrer is not None or not (source.path or source.query or source.fragment))
    )


class LibraryAccess:
    def __init__(self, app, session: LibrarySession, max_json: int, max_upload: int):
        self.app = app
        self.session = session
        self.max_json = max_json
        self.max_upload = max_upload

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope["path"]
        method = scope["method"]
        headers = Headers(scope=scope)
        form = path in {"/signin", "/signout"}

        async def private_send(message):
            if message["type"] == "http.response.start" and not is_public_asset(path):
                response_headers = MutableHeaders(scope=message)
                response_headers["Cache-Control"] = "no-store"
                response_headers["Referrer-Policy"] = "same-origin"
            await send(message)

        safe_method = method in {"GET", "HEAD"}
        public = path == "/healthz" or form or (safe_method and is_public_asset(path))
        token = self.session.session_token(headers) if self.session.required and not public else None
        if self.session.required and not public and token is None:
            html = "text/html" in headers.get("accept", "").casefold()
            navigate = headers.get("sec-fetch-mode") == "navigate"
            browser = bool(
                navigate or headers.get("sec-fetch-dest") or headers.get("sec-fetch-site")
                or "mozilla/" in headers.get("user-agent", "").casefold()
            )
            machine_authorized = not browser and self.session.basic(headers.get("authorization", ""))
            if not machine_authorized:
                if path == "/" and safe_method and (html or navigate):
                    response = self.session.redirect("signin")
                else:
                    challenge = {} if browser or html else {
                        "WWW-Authenticate": 'Basic realm="Prompt Library", charset="UTF-8"',
                    }
                    response = JSONResponse({"detail": "请登录提示词库。"}, status_code=401, headers=challenge)
                await response(scope, receive, private_send)
                return
        if not public:
            scope.setdefault("state", {})["prepared_owner"] = (
                hashlib.sha256(token.encode("ascii")).hexdigest() if token is not None else "account"
            )

        if method in {"POST", "PUT", "DELETE"} and (form or path.startswith("/api/")):
            if not same_origin(scope, headers, form=form):
                response = JSONResponse({"detail": "不接受跨站写入请求。"}, status_code=403)
                await response(scope, receive, private_send)
                return

        if method in {"POST", "PUT"} and path.startswith("/api/"):
            content_type = headers.get("content-type", "").partition(";")[0].strip().casefold()
            image_request = method == "POST" and path == "/api/images/prepare"
            accepted = IMAGE_TYPES if image_request else {"application/json"}
            if content_type not in accepted:
                detail = "请选择 PNG、JPEG、WebP 或 GIF 图片。" if image_request else "请求须使用 application/json。"
                response = JSONResponse({"detail": detail}, status_code=415)
                await response(scope, receive, private_send)
                return
            is_entry = path == "/api/entries" or (
                method == "PUT" and path.startswith("/api/entries/") and path.count("/") == 3
            )
            limit = MAX_SOURCE_BYTES if image_request else self.max_upload if is_entry else self.max_json
            length = headers.get("content-length", "").lstrip("0")
            if length.isascii() and length.isdecimal() and (
                len(length) > len(str(limit)) or int(length) > limit
            ):
                response = JSONResponse({"detail": "请求体超出大小限制。"}, status_code=413)
                await response(scope, receive, private_send)
                return

            received_bytes = 0

            async def limited_receive():
                nonlocal received_bytes
                message = await receive()
                received_bytes += len(message.get("body", b""))
                if received_bytes > limit:
                    raise HTTPException(413, "请求体超出大小限制。")
                return message

            await self.app(scope, limited_receive, private_send)
            return
        await self.app(scope, receive, private_send)
