"""Fronteras de confianza de la app LOCAL (sin cuentas): loopback + Host/Origin + token CSRF + límites de tamaño.

Supuesto declarado (SEC-02): un solo usuario/dispositivo de confianza, proceso ligado a 127.0.0.1. No hay autenticación;
exponerla en red o con datos reales fuera de ese supuesto exige otro diseño (identidad/autorización) y autorización explícita.
"""
import json
import os
import secrets

from starlette.types import ASGIApp, Message, Receive, Scope, Send

ALLOWED_HOSTNAMES = {"127.0.0.1", "localhost", "[::1]", "::1"}
MAX_BODY = 400_000
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


def host_name(host_header: str) -> str:
    h = host_header.strip().lower()
    if h.startswith("["):
        return h.split("]")[0] + "]"
    return h.rsplit(":", 1)[0] if ":" in h else h


def allowed_origins() -> set[str]:
    origins = set()
    for port in {os.environ.get("TRADINGBOT_PORT", "8765")} | ({"5173", "4173"} if os.environ.get("TRADINGBOT_DEV") == "1" else set()):
        for h in ("127.0.0.1", "localhost"):
            origins.add(f"http://{h}:{port}")
    return origins


def new_token() -> str:
    return secrets.token_urlsafe(32)


async def _send_json(send: Send, status: int, body: dict, extra: list[tuple[bytes, bytes]] | None = None) -> None:
    payload = json.dumps(body).encode()
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode()), *(extra or [])]})
    await send({"type": "http.response.body", "body": payload})


class Guard:
    """ASGI middleware: Host allowlist, Origin/Fetch-Metadata, CSRF token y tope de cuerpo."""

    def __init__(self, app: ASGIApp, token: str) -> None:
        self.app, self.token = app, token

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.decode().lower(): v.decode("latin-1") for k, v in scope["headers"]}
        if host_name(headers.get("host", "")) not in ALLOWED_HOSTNAMES:
            await _send_json(send, 400, {"detail": "Host no permitido"})
            return
        method, path = scope["method"], scope["path"]
        if path.startswith("/api"):
            if headers.get("sec-fetch-site") == "cross-site":
                await _send_json(send, 403, {"detail": "Origen no permitido"})
                return
            if method in UNSAFE:
                origin = headers.get("origin")
                if origin is not None and origin not in allowed_origins():
                    await _send_json(send, 403, {"detail": "Origen no permitido"})
                    return
                if not secrets.compare_digest(headers.get("x-csrf-token", ""), self.token):
                    await _send_json(send, 403, {"detail": "Token CSRF ausente o inválido"})
                    return
            cl = headers.get("content-length")
            if cl and cl.isdigit() and int(cl) > MAX_BODY:
                await _send_json(send, 413, {"detail": "Cuerpo demasiado grande"})
                return
        seen = 0
        too_big = False

        async def limited() -> Message:
            nonlocal seen, too_big
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > MAX_BODY:
                    too_big = True
                    return {"type": "http.request", "body": b"", "more_body": False}
            return msg

        started = False

        async def guarded_send(msg: Message) -> None:
            nonlocal started
            if msg["type"] == "http.response.start":
                started = True
                extra = [(b"x-content-type-options", b"nosniff"), (b"referrer-policy", b"no-referrer"),
                         (b"x-frame-options", b"DENY"), (b"cross-origin-opener-policy", b"same-origin"),
                         (b"content-security-policy", b"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; "
                                                      b"connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")]
                if path.startswith("/api"):
                    extra.append((b"cache-control", b"no-store"))
                msg = {**msg, "headers": [*msg.get("headers", []), *extra]}
            await send(msg)

        if method in UNSAFE and path.startswith("/api"):
            await self.app(scope, limited, guarded_send)
            if too_big and not started:
                await _send_json(send, 413, {"detail": "Cuerpo demasiado grande"})
            return
        await self.app(scope, receive, guarded_send)
