"""
HTTP API server (aiohttp). Serves the frontend static files and exposes
a minimal REST API for the visual editor.

Authentication
--------------
Read-only endpoints (signals, layout GET, gpio GET) are open — the dashboard
needs to work without any login.

Write endpoints (layout PUT, reset_trip, set_odometer, gpio PUT) require a
Bearer token in the Authorization header:

    Authorization: Bearer <token>

The token is generated once on startup and stored in data/auth_token.txt.
It is injected into the served index.html — but only for requests coming
from the Pi itself (loopback). The kiosk touchscreen talks to the backend
over 127.0.0.1, so it gets the real token automatically with no login step,
exactly as before. Any other device on the same network (the server binds
0.0.0.0, so the dashboard is reachable from the whole LAN/hotspot) gets an
empty token instead — it can still view read-only data (signals, layout),
but can no longer silently obtain write access just by loading the page.
Without this, anyone on the same WiFi could read the token out of the page
source and reconfigure the dashboard, flip on fake sensor data, or change
the odometer without ever touching the physical touchscreen.

Routes
------
  GET  /                        → frontend/index.html  (token injected)
  GET  /api/signals             → current signal snapshot  (open)
  GET  /api/layouts             → list layout names         (open)
  GET  /api/layout/:name        → layout JSON               (open)
  PUT  /api/layout/:name        → save layout JSON          (auth required)
  POST /api/reset_trip          → reset trip counter        (auth required)
  POST /api/set_odometer        → set odometer value        (auth required)
  GET  /api/gpio_inputs         → GPIO input config         (open)
  PUT  /api/gpio_inputs         → save GPIO input config    (auth required)
  GET  /api/widgets             → list custom widget files  (open)
  PUT  /api/widgets/:name       → save a custom widget .js  (auth required)
  DELETE /api/widgets/:name     → delete a custom widget    (auth required)
  GET  /user-widgets/:name.js   → a custom widget file      (open)

Custom widgets are JavaScript files that run inside the dashboard page, with
the same access as the page itself (including the write token on the kiosk).
Only the Pi's own touchscreen holds that token, so only someone at the Pi can
add one. Treat them like installing software: only add code you trust.
"""
import json
import logging
import re
import secrets
import uuid
from pathlib import Path

from aiohttp import web

log = logging.getLogger("http_api")

_SAFE_NAME    = re.compile(r'^[\w\-]{1,64}$')
_SAFE_ASSET   = re.compile(r'^[\w\-. ]{1,128}$')
_TOKEN_MARKER = b'__PIDASH_TOKEN__'   # placeholder replaced in index.html at serve time

_ASSET_MAX_BYTES = 10 * 1024 * 1024  # 10 MB
_WIDGET_MAX_BYTES = 200 * 1024       # custom widget source files are small

# Magic-byte signatures, checked against the actual uploaded bytes rather
# than trusting the client-declared Content-Type (which is trivially
# spoofable — a malicious upload could claim to be a PNG while actually
# being anything). SVG is deliberately not supported: it's a text/XML format
# that can embed <script>, and this app has no safe way to sanitize it
# server-side, so allowing it would be a stored-XSS vector on a page that
# also holds the write-auth token.
_IMAGE_SIGNATURES = {
    'image/png':  (b'\x89PNG\r\n\x1a\n',),
    'image/jpeg': (b'\xff\xd8\xff',),
    'image/gif':  (b'GIF87a', b'GIF89a'),
    'image/webp': (b'RIFF',),  # also needs 'WEBP' at offset 8, checked below
}
_EXT_FOR_TYPE = {
    'image/jpeg': '.jpg', 'image/png': '.png',
    'image/webp': '.webp', 'image/gif': '.gif',
}


def _sniff_image_type(data: bytes) -> str | None:
    """Identify the real image type from file content, or None if it isn't
    one of the types we accept."""
    for mime, sigs in _IMAGE_SIGNATURES.items():
        for sig in sigs:
            if data.startswith(sig):
                if mime == 'image/webp' and data[8:12] != b'WEBP':
                    continue
                return mime
    return None


# ── Token management ──────────────────────────────────────────────────────────

def _load_or_create_token(project_root: Path) -> str:
    token_file = project_root / "data" / "auth_token.txt"
    token_file.parent.mkdir(parents=True, exist_ok=True)
    if token_file.exists():
        token = token_file.read_text().strip()
        if token:
            return token
    token = secrets.token_urlsafe(32)
    token_file.write_text(token)
    log.info("Generated new API auth token (stored in data/auth_token.txt)")
    return token


def _check_auth(request: web.Request) -> bool:
    """Return True if the request carries the correct bearer token."""
    expected = request.app["auth_token"]
    header   = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        return secrets.compare_digest(header[7:], expected)
    # Also accept token as a query param for WebSocket compatibility
    return secrets.compare_digest(request.rel_url.query.get("token", ""), expected)


def _require_auth(request: web.Request) -> None:
    if not _check_auth(request):
        raise web.HTTPUnauthorized(reason="Invalid or missing auth token")


# ── Crash-safe writes ────────────────────────────────────────────────────────
# The Pi's power is ignition-switched — there's no guaranteed graceful
# shutdown. A plain write_text()/write_bytes() can leave a truncated, corrupt
# file if power cuts mid-write; on the next boot that corrupt file gets read
# right back. Write to a temp file and rename instead — rename is atomic on
# POSIX filesystems, so a reader only ever sees the old complete file or the
# new complete file, never a partial one. Mirrors the pattern already used in
# backend/processors/odometer.py.

def _atomic_write_text(path: Path, text: str) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text)
    tmp.replace(path)


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


# ── App factory ───────────────────────────────────────────────────────────────

def create_app(bus, project_root: Path, odometer=None, gpio_source=None,
               sources=None) -> web.Application:
    token = _load_or_create_token(project_root)

    app = web.Application()
    app["bus"]          = bus
    app["root"]         = project_root
    app["odometer"]     = odometer
    app["gpio_source"]  = gpio_source
    app["auth_token"]   = token
    app["sources"]      = {s.name: s for s in (sources or [])}

    # Open (read-only)
    app.router.add_get("/api/signals",        _get_signals)
    app.router.add_get("/api/layouts",        _get_layouts)
    app.router.add_get("/api/layout/{name}",  _get_layout)
    app.router.add_get("/api/gpio_inputs",    _get_gpio_inputs)
    app.router.add_get("/api/simulate",       _get_simulate)
    app.router.add_get("/api/assets",         _get_assets)
    app.router.add_get("/api/widgets",        _get_widgets)

    # Auth-required (writes)
    app.router.add_put   ("/api/layout/{name}",    _put_layout)
    app.router.add_delete("/api/layout/{name}",    _delete_layout)
    app.router.add_post  ("/api/reset_trip",        _reset_trip)
    app.router.add_post  ("/api/set_odometer",      _set_odometer)
    app.router.add_put   ("/api/gpio_inputs",       _put_gpio_inputs)
    app.router.add_post  ("/api/simulate",          _post_simulate)
    app.router.add_post  ("/api/assets",            _post_assets)
    app.router.add_delete("/api/assets/{name}",     _delete_asset)
    app.router.add_put   ("/api/widgets/{name}",    _put_widget)
    app.router.add_delete("/api/widgets/{name}",    _delete_widget)

    # Serve uploaded gauge face images (must come before the root static handler)
    assets_dir = project_root / "data" / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    app.router.add_static("/assets", assets_dir, show_index=False)

    # Custom widget source files (configs/widgets/*.js)
    widgets_dir = project_root / "configs" / "widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    app.router.add_static("/user-widgets", widgets_dir, show_index=False)

    # Serve index.html with token injected, then static files
    frontend = project_root / "frontend"
    app.router.add_get("/", lambda r: _serve_index(r, frontend))
    app.router.add_static("/", frontend, show_index=False)

    return app


# ── Index with token injection ────────────────────────────────────────────────

_LOOPBACK = {"127.0.0.1", "::1"}


async def _serve_index(request: web.Request, frontend: Path) -> web.Response:
    """Serve index.html with the auth token injected — only for the Pi's own
    kiosk browser (loopback). A remote device on the same network gets an
    empty token, so it can view read-only data but can't obtain write access
    just by loading the page. See module docstring."""
    html = (frontend / "index.html").read_bytes()
    if request.remote in _LOOPBACK:
        token = request.app["auth_token"].encode()
    else:
        token = b""
        log.info("Served dashboard to non-local client %s without write token", request.remote)
    html = html.replace(_TOKEN_MARKER, token)
    return web.Response(body=html, content_type="text/html")


# ── Read-only endpoints ───────────────────────────────────────────────────────

async def _get_signals(request: web.Request) -> web.Response:
    snapshot = request.app["bus"].snapshot()
    return web.json_response({k: v["value"] for k, v in snapshot.items()})


async def _get_layouts(request: web.Request) -> web.Response:
    layouts_dir = request.app["root"] / "configs" / "layouts"
    names = [p.stem for p in sorted(layouts_dir.glob("*.json"))]
    return web.json_response(names)


async def _get_layout(request: web.Request) -> web.Response:
    name = request.match_info["name"]
    if not _SAFE_NAME.match(name):
        raise web.HTTPBadRequest(reason="Invalid layout name")
    path = request.app["root"] / "configs" / "layouts" / f"{name}.json"
    if not path.exists():
        raise web.HTTPNotFound()
    return web.Response(text=path.read_text(), content_type="application/json")


async def _get_gpio_inputs(request: web.Request) -> web.Response:
    from backend.sources.gpio_inputs import load_gpio_config
    src    = request.app["gpio_source"]
    inputs = src._inputs if src is not None else load_gpio_config()
    return web.json_response({"inputs": inputs})


# ── Auth-required endpoints ───────────────────────────────────────────────────

async def _delete_layout(request: web.Request) -> web.Response:
    _require_auth(request)
    name = request.match_info["name"]
    if not _SAFE_NAME.match(name):
        raise web.HTTPBadRequest(reason="Invalid layout name")
    path = request.app["root"] / "configs" / "layouts" / f"{name}.json"
    if not path.exists():
        raise web.HTTPNotFound()
    path.unlink()
    log.info("Layout deleted: %s", name)
    return web.json_response({"status": "ok"})


async def _put_layout(request: web.Request) -> web.Response:
    _require_auth(request)
    name = request.match_info["name"]
    if not _SAFE_NAME.match(name):
        raise web.HTTPBadRequest(reason="Invalid layout name")
    try:
        data = await request.json()
    except Exception:
        raise web.HTTPBadRequest(reason="Invalid JSON")
    path = request.app["root"] / "configs" / "layouts" / f"{name}.json"
    _atomic_write_text(path, json.dumps(data, indent=2))
    log.info("Layout saved: %s", path)
    return web.Response(text="ok")


async def _reset_trip(request: web.Request) -> web.Response:
    _require_auth(request)
    odo = request.app["odometer"]
    if odo is None:
        raise web.HTTPServiceUnavailable(reason="Odometer not running")
    odo.reset_trip()
    return web.json_response({"status": "ok"})


async def _set_odometer(request: web.Request) -> web.Response:
    _require_auth(request)
    odo = request.app["odometer"]
    if odo is None:
        raise web.HTTPServiceUnavailable(reason="Odometer not running")
    try:
        body     = await request.json()
        value_km = float(body["value_km"])
    except Exception:
        raise web.HTTPBadRequest(reason="Expected JSON {value_km: number}")
    odo.set_odometer(value_km)
    return web.json_response({"status": "ok"})


async def _put_gpio_inputs(request: web.Request) -> web.Response:
    _require_auth(request)
    from backend.sources.gpio_inputs import save_gpio_config
    try:
        body   = await request.json()
        inputs = body["inputs"]
        if not isinstance(inputs, list):
            raise ValueError
    except Exception:
        raise web.HTTPBadRequest(reason="Expected JSON {inputs: [...]}")
    save_gpio_config(inputs)
    src = request.app["gpio_source"]
    if src is not None:
        src.update_inputs(inputs)
    log.info("GPIO inputs saved (%d channels)", len(inputs))
    return web.json_response({"status": "ok", "count": len(inputs)})


# ── Server entry point ────────────────────────────────────────────────────────

async def _get_simulate(request: web.Request) -> web.Response:
    """Return simulation state for all sources.
    Values: true | false | "always"
    "always" means the source is permanently simulated (e.g. mock_vehicle)
    and cannot be toggled.
    """
    from backend.sources.mock_vehicle import MockVehicleSource
    sources = request.app["sources"]
    result  = {}
    for name, src in sources.items():
        if isinstance(src, MockVehicleSource):
            result[name] = "always"
        else:
            result[name] = src.is_simulating()
    return web.json_response(result)


async def _post_simulate(request: web.Request) -> web.Response:
    """Toggle simulation mode for ALL sources at once.

    Partial simulation (some sources live, some simulated) is not permitted —
    mixing real and fake data on the same dashboard is a safety risk.

    Body: {"enabled": true|false}
    """
    _require_auth(request)
    try:
        body    = await request.json()
        enabled = bool(body["enabled"])
    except Exception:
        raise web.HTTPBadRequest(reason='Expected {"enabled": true|false}')

    sources = request.app["sources"]
    for src in sources.values():
        src.set_simulating(enabled)

    log.info("Simulation %s for all sources", "ON" if enabled else "OFF")
    return web.json_response({
        "status":  "ok",
        "enabled": enabled,
        "sources": list(sources.keys()),
    })


async def _get_assets(request: web.Request) -> web.Response:
    assets_dir = request.app["root"] / "data" / "assets"
    if not assets_dir.exists():
        return web.json_response([])
    files = sorted(
        (f for f in assets_dir.iterdir() if f.is_file()),
        key=lambda p: p.stat().st_mtime, reverse=True,
    )
    return web.json_response([
        {"name": f.name, "url": f"/assets/{f.name}", "size": f.stat().st_size}
        for f in files
    ])


async def _post_assets(request: web.Request) -> web.Response:
    _require_auth(request)
    assets_dir = request.app["root"] / "data" / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)

    reader = await request.multipart()
    field  = await reader.next()
    if field is None or field.name != "file":
        raise web.HTTPBadRequest(reason="Expected multipart field 'file'")

    data = bytearray()
    while True:
        chunk = await field.read_chunk(8192)
        if not chunk:
            break
        data.extend(chunk)
        if len(data) > _ASSET_MAX_BYTES:
            raise web.HTTPRequestEntityTooLarge(
                max_size=_ASSET_MAX_BYTES, actual_size=len(data))

    # Trust the actual file bytes, not the client-declared Content-Type —
    # that header is just a string the uploader sends and can claim anything.
    real_type = _sniff_image_type(bytes(data))
    if real_type is None:
        raise web.HTTPBadRequest(
            reason="File isn't a recognized image (PNG/JPEG/GIF/WEBP). "
                   "SVG uploads aren't accepted.")

    # Build a safe filename: short UUID prefix + sanitised original name
    ext  = _EXT_FOR_TYPE[real_type]
    orig = re.sub(r"[^\w\-.]", "_", field.filename or "image")[:48]
    if not orig.lower().endswith(ext):
        orig = orig + ext
    name = f"{uuid.uuid4().hex[:8]}_{orig}"
    path = assets_dir / name

    _atomic_write_bytes(path, bytes(data))
    log.info("Asset uploaded: %s (%d bytes, sniffed type %s)", name, len(data), real_type)
    return web.json_response({"url": f"/assets/{name}", "name": name})


async def _delete_asset(request: web.Request) -> web.Response:
    _require_auth(request)
    name = request.match_info["name"]
    if not _SAFE_ASSET.match(name):
        raise web.HTTPBadRequest(reason="Invalid asset name")
    path = request.app["root"] / "data" / "assets" / name
    if not path.is_file():
        raise web.HTTPNotFound()
    path.unlink()
    log.info("Asset deleted: %s", name)
    return web.json_response({"status": "ok"})


async def _get_widgets(request: web.Request) -> web.Response:
    widgets_dir = request.app["root"] / "configs" / "widgets"
    if not widgets_dir.exists():
        return web.json_response([])
    files = sorted(f for f in widgets_dir.glob("*.js") if f.is_file())
    return web.json_response([
        {"name": f.stem, "url": f"/user-widgets/{f.name}",
         "size": f.stat().st_size, "mtime": int(f.stat().st_mtime)}
        for f in files
    ])


async def _put_widget(request: web.Request) -> web.Response:
    _require_auth(request)
    name = request.match_info["name"]
    if not _SAFE_NAME.match(name):
        raise web.HTTPBadRequest(reason="Invalid widget name")
    body = await request.read()
    if len(body) > _WIDGET_MAX_BYTES:
        raise web.HTTPRequestEntityTooLarge(max_size=_WIDGET_MAX_BYTES, actual_size=len(body))
    try:
        text = body.decode("utf-8")
    except UnicodeDecodeError:
        raise web.HTTPBadRequest(reason="Widget file must be UTF-8 text")
    if not text.strip():
        raise web.HTTPBadRequest(reason="Widget file is empty")
    widgets_dir = request.app["root"] / "configs" / "widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    _atomic_write_text(widgets_dir / f"{name}.js", text)
    log.info("Custom widget saved: %s (%d bytes)", name, len(body))
    return web.json_response({"name": name, "url": f"/user-widgets/{name}.js"})


async def _delete_widget(request: web.Request) -> web.Response:
    _require_auth(request)
    name = request.match_info["name"]
    if not _SAFE_NAME.match(name):
        raise web.HTTPBadRequest(reason="Invalid widget name")
    path = request.app["root"] / "configs" / "widgets" / f"{name}.js"
    if not path.is_file():
        raise web.HTTPNotFound()
    path.unlink()
    log.info("Custom widget deleted: %s", name)
    return web.json_response({"status": "ok"})


async def run_server(bus, project_root: Path, host: str, port: int,
                     odometer=None, gpio_source=None, sources=None) -> None:
    app = create_app(bus, project_root, odometer=odometer,
                     gpio_source=gpio_source, sources=sources)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, host, port)
    await site.start()
    log.info("HTTP API on http://%s:%d", host, port)
    import asyncio
    await asyncio.Future()
