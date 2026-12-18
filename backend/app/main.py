"""API local de TradingBot M1. Todo el acceso a datos pasa por /api/{space}/… y se aplica en el servidor."""
import contextlib
import json
import logging
import sqlite3
import time
from collections.abc import Iterator
from contextlib import asynccontextmanager
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from . import csvimport, db, ledger, reviews, seed, simulation
from .executor_view import executor_view, request_kill
from .exposure import issuer_exposure
from .money import D, s
from .security import Guard, new_token, public_demo

log = logging.getLogger("tradingbot")
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
SPACE = Literal["demo", "own"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class DecisionIn(Model):
    kind: Literal["simulate", "choose", "pending", "discard"]
    reason: str = Field("", max_length=500)
    supersedes_id: int | None = None


class ExecutionIn(Model):
    executed_on: str = Field(max_length=10)
    reason: str = Field(max_length=500)
    amount: str = Field(max_length=20)


class AnswerIn(Model):
    key: Literal["commitments"]
    low: str | None = Field(None, max_length=20)
    high: str | None = Field(None, max_length=20)
    unknown: bool = False


class CashIn(Model):
    owner: str = Field("Hogar", max_length=60)
    account: str = Field(max_length=60)
    platform: str = Field("Entrada manual", max_length=60)
    amount: str = Field(max_length=20)
    date: str = Field(max_length=10)


class PositionIn(Model):
    owner: str = Field("Hogar", max_length=60)
    account: str = Field(max_length=60)
    platform: str = Field("Entrada manual", max_length=60)
    symbol: str = Field(min_length=1, max_length=20)
    market: str = Field(min_length=1, max_length=20)
    name: str = Field(max_length=80)
    kind: Literal["stock", "etf", "crypto"]
    quantity: str = Field(max_length=24)
    cost: str | None = Field(None, max_length=20)
    price: str = Field(max_length=20)
    price_date: str = Field(max_length=10)
    date: str = Field(max_length=10)


class PriceIn(Model):
    instrument_id: int
    price: str = Field(max_length=20)
    price_date: str = Field(max_length=10)


class CommitmentIn(Model):
    label: str = Field(min_length=1, max_length=80)
    amount: str = Field(max_length=20)
    due_date: str | None = Field(None, max_length=10)
    kind: Literal["reserve", "expense"] = "expense"


class IdeaIn(Model):
    symbol: str = Field(max_length=20)
    market: str = Field(max_length=20)
    mandate: Literal["long_term", "tactical"] = "long_term"
    target_amount: str = Field(max_length=20)
    thesis: str = Field(max_length=400)
    review_event: str = Field(max_length=200)


class Limits(Model):
    issuer_cap_pct: Annotated[Decimal, Field(gt=0, le=1)] = Decimal("0.25")
    min_action_cad: Annotated[Decimal, Field(ge=0, le=1_000_000)] = Decimal(100)
    max_action_fraction: Annotated[Decimal, Field(gt=0, le=1)] = Decimal("0.5")
    est_cost_bps: Annotated[Decimal, Field(ge=0, le=1000)] = Decimal(50)
    tactical_budget_cad: Annotated[Decimal, Field(ge=0, le=1_000_000)] = Decimal(0)


class KillIn(Model):
    killed: StrictBool


class PolicyIn(Model):
    limits: Limits
    scope: str = Field(max_length=120)
    proposed_by: str = Field(min_length=1, max_length=60)


class ConfirmIn(Model):
    confirmed_by: str = Field(min_length=1, max_length=60)


class ProfileIn(Model):
    data: dict[str, Any]
    saved_by: str = Field("usuario", max_length=60)


class ImportConfirmIn(Model):
    preview_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    resolutions: dict[str, Literal["add", "skip"]] = {}


class ResetIn(Model):
    confirm: str


def conn_for(space: str) -> Iterator[sqlite3.Connection]:
    if space not in db.SPACES or (space != "demo" and public_demo()):
        raise HTTPException(404, "Ámbito no encontrado")
    # Demo: las peticiones se serializan con el reinicio (que borra la base y su WAL) para no leer un archivo a medio borrar.
    with db.DEMO_LOCK if space == "demo" else contextlib.nullcontext():
        c = db.connect(space)
        try:
            if space == "demo":
                with db.INIT_LOCK:
                    if not c.execute("SELECT 1 FROM settings WHERE key='seeded'").fetchone():
                        seed.seed_demo(c)
            yield c
        finally:
            c.close()


Conn = Annotated[sqlite3.Connection, Depends(conn_for)]


def _wrap(fn):
    try:
        return fn()
    except reviews.Conflict as e:
        raise HTTPException(409, str(e)) from e
    except csvimport.Stale as e:
        raise HTTPException(409, str(e)) from e
    except (reviews.ReviewError, csvimport.ImportError_, ledger.LedgerError, ValueError) as e:
        raise HTTPException(422, str(e)) from e
    except sqlite3.IntegrityError as e:
        raise HTTPException(409, "Conflicto de datos (duplicado o restricción).") from e


def create_app(static: bool = True) -> FastAPI:
    token = new_token()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        db.data_dir()  # falla pronto si el directorio de datos está dentro del repo
        yield

    app = FastAPI(title="TradingBot M1", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.add_middleware(Guard, token=token)

    @app.exception_handler(Exception)
    async def _err(_: Request, exc: Exception) -> JSONResponse:
        log.error("error no controlado: %s", type(exc).__name__)  # sin mensaje: podría incluir datos
        return JSONResponse({"detail": "Error interno. Revisa el log local."}, status_code=500)

    @app.middleware("http")
    async def _timing(request: Request, call_next):
        t0 = time.perf_counter()
        resp = await call_next(request)
        log.info("%s %s %s %.0fms", request.method, request.url.path, resp.status_code, (time.perf_counter() - t0) * 1000)
        return resp

    @app.get("/api/health")
    def health() -> dict:
        return {"ok": True}

    @app.get("/api/session")
    def session() -> dict:
        out = {}
        for sp in (("demo",) if public_demo() else db.SPACES):
            c = db.connect(sp) if sp == "own" or db.db_path(sp).exists() else None
            out[sp] = reviews.today_for(c, sp) if c else None
            if c:
                c.close()
        return {"csrf": token, "today": out, "timezone": "America/Toronto", "currency": "CAD", "demo_only": public_demo(),
                "storage": ("Demo pública con datos ficticios. No ingreses datos reales." if public_demo()
                            else "Los datos viven solo en este dispositivo (SQLite local, fuera de Git).")}

    # --- revisión ---------------------------------------------------------------------------------------------
    @app.post("/api/{space}/reviews/open")
    def open_review(space: SPACE, c: Conn) -> dict:
        return _wrap(lambda: {**reviews.open_or_resume(c, space), "decisions": _decs(c, space)})

    def _decs(c: sqlite3.Connection, space: str) -> list:
        r = c.execute("SELECT id FROM reviews WHERE week_key=? AND status='current'", (reviews.week_key(reviews.today_for(c, space)),)).fetchone()
        return reviews.decisions_of(c, r["id"]) if r else []

    @app.get("/api/{space}/reviews")
    def list_reviews(space: SPACE, c: Conn) -> dict:
        today = reviews.today_for(c, space)
        return {"reviews": reviews.log(c), "today": today, "week_key": reviews.week_key(today)}

    @app.get("/api/{space}/reviews/{rid}")
    def get_review(space: SPACE, rid: int, c: Conn) -> dict:
        rv = _wrap(lambda: reviews.get_review(c, rid))
        return {**rv, "decisions": reviews.decisions_of(c, rid)}

    @app.post("/api/{space}/reviews/{rid}/redo")
    def redo(space: SPACE, rid: int, c: Conn) -> dict:
        return _wrap(lambda: reviews.redo(c, space, rid))

    @app.post("/api/{space}/reviews/{rid}/decisions")
    def decide(space: SPACE, rid: int, body: DecisionIn, c: Conn) -> dict:
        return _wrap(lambda: reviews.record_decision(c, rid, body.kind, body.reason, body.supersedes_id))

    @app.post("/api/{space}/decisions/{did}/execution")
    def execution(space: SPACE, did: int, body: ExecutionIn, c: Conn) -> dict:
        return _wrap(lambda: reviews.record_execution(c, did, body.executed_on, body.reason, body.amount))

    @app.post("/api/{space}/answers")
    def answer(space: SPACE, body: AnswerIn, c: Conn) -> dict:
        def run():
            if not body.unknown:
                lo, hi = D(body.low or "0"), D(body.high or "0")
                if lo < 0 or hi < lo:
                    raise ValueError("rango inválido")
            c.execute("INSERT INTO answers(key,low,high,unknown,created_at) VALUES(?,?,?,?,?)",
                      (body.key, None if body.unknown else s(D(body.low or "0")), None if body.unknown else s(D(body.high or "0")),
                       1 if body.unknown else 0, db.now_utc()))
            return {"ok": True}
        return _wrap(run)

    # --- cartera ----------------------------------------------------------------------------------------------
    @app.get("/api/{space}/portfolio")
    def portfolio(space: SPACE, c: Conn) -> dict:
        today = reviews.today_for(c, space)
        g = reviews.gather(c, today)
        snap = g["snapshot"]
        first = c.execute("SELECT * FROM snapshots ORDER BY snapshot_date, id LIMIT 1").fetchone()
        perf = None
        if first and first["snapshot_date"] < today:
            fl = ledger.external_flows(c, first["snapshot_date"], today)
            v0, v1 = D(first["total"]), D(snap["total"])
            pct = None if snap["flags"]["partial"] else ledger.modified_dietz(v0, v1, fl["items"], first["snapshot_date"], today)
            perf = {"since": first["snapshot_date"], "start_value": s(v0), "end_value": s(v1), "contributions": s(fl["contributions"]),
                    "withdrawals": s(fl["withdrawals"]), "result": s(ledger.result_cad(v0, v1, fl["contributions"], fl["withdrawals"])),
                    "result_pct": None if pct is None else f"{pct * 100:.2f}", "unreconciled_transfers": fl["unreconciled"],
                    "coverage": "parcial: faltan valuaciones" if snap["flags"]["partial"] else "completa"}
        txs = [dict(r) for r in c.execute(
            "SELECT t.id,t.kind,t.trade_date,t.settle_date,t.amount,t.quantity,t.source,t.external_id,t.note,a.name AS account,i.symbol,i.market "
            "FROM transactions t JOIN accounts a ON a.id=t.account_id LEFT JOIN instruments i ON i.id=t.instrument_id ORDER BY t.trade_date DESC,t.id DESC LIMIT 60")]
        origin = {r["source"]: r["n"] for r in c.execute("SELECT source, COUNT(*) n FROM transactions GROUP BY source")}
        accts = [dict(r) for r in c.execute("SELECT * FROM accounts ORDER BY id")]
        cash = ledger.cash_by_account(c, today)
        for a in accts:
            cc = cash.get(a["id"], ledger.Cash())
            a["cash_settled"], a["cash_pending"] = s(cc.settled), s(cc.pending)
        instruments = [dict(r) for r in c.execute("SELECT id,symbol,market,currency,name,kind FROM instruments ORDER BY id")]
        return {"as_of": today, "snapshot": snap, "exposure": issuer_exposure(c, snap), "performance": perf, "transactions": txs,
                "origin": origin, "accounts": accts, "instruments": instruments, "committed": {"source": g["committed"]["source"]},
                "commitments": [dict(r) for r in c.execute("SELECT * FROM commitments WHERE status='active' ORDER BY id")],
                "unreconciled_transfers": g["flows"]["unreconciled"]}

    @app.get("/api/{space}/history")
    def history(space: SPACE, c: Conn) -> dict:
        rows = c.execute("SELECT snapshot_date, total FROM snapshots ORDER BY snapshot_date, id").fetchall()
        seen: dict[str, str] = {}
        for r in rows:  # un punto por fecha (el último)
            seen[r["snapshot_date"]] = r["total"]
        return {"points": [{"date": d, "total": t} for d, t in seen.items()]}

    @app.get("/api/{space}/executor")
    def executor(space: SPACE, c: Conn) -> dict:  # noqa: ARG001
        return executor_view(space)

    @app.post("/api/{space}/executor/control")
    def executor_control(space: SPACE, body: KillIn) -> dict:
        if space == "demo":
            raise HTTPException(409, "En la demo el freno es solo visual: no hay ejecutor conectado.")
        try:
            request_kill(body.killed)
        except FileNotFoundError as e:
            raise HTTPException(409, "El ejecutor no está conectado (no hay estado publicado).") from e
        return {"ok": True, "requested": "pausar compras" if body.killed else "reanudar compras"}

    @app.post("/api/{space}/manual/cash")
    def manual_cash(space: SPACE, body: CashIn, c: Conn) -> dict:
        def run():
            c.execute("BEGIN IMMEDIATE")
            try:
                aid = _account(c, body.owner, body.platform, body.account)
                ledger.add_tx(c, account_id=aid, kind="opening", trade_date=body.date, amount=D(body.amount), source="manual", note="Efectivo manual")
                db.audit(c, "manual.cash")
                c.execute("COMMIT")
            except Exception:
                c.execute("ROLLBACK")
                raise
            return {"ok": True}
        return _wrap(run)

    def _account(c: sqlite3.Connection, owner: str, platform: str, name: str) -> int:
        r = c.execute("SELECT id FROM accounts WHERE owner=? AND platform=? AND name=?", (owner, platform, name)).fetchone()
        if r:
            return int(r["id"])
        return int(c.execute("INSERT INTO accounts(name,platform,owner,type) VALUES(?,?,?,'no_registrada')", (name, platform, owner)).lastrowid or 0)

    @app.post("/api/{space}/manual/position")
    def manual_position(space: SPACE, body: PositionIn, c: Conn) -> dict:
        def run():
            q = D(body.quantity)
            if q <= 0 or D(body.price) <= 0:
                raise ValueError("cantidad y precio deben ser positivos")
            ledger.iso(body.price_date)
            c.execute("BEGIN IMMEDIATE")
            try:
                aid = _account(c, body.owner, body.platform, body.account)
                iid = seed._instrument(c, body.symbol.upper(), body.market, body.name, body.kind, mandate="tactical" if body.kind == "crypto" else "long_term")
                c.execute("INSERT OR REPLACE INTO prices(instrument_id,price,price_date,queried_at,source) VALUES(?,?,?,?,'manual')",
                          (iid, str(D(body.price)), body.price_date, db.now_utc()))
                known = body.cost not in (None, "")
                ledger.add_tx(c, account_id=aid, kind="opening", trade_date=body.date, amount="0", instrument_id=iid, quantity=q,
                              cost=D(body.cost) if known else None, cost_known=known, source="manual", note="Posición manual")
                db.audit(c, "manual.position")
                c.execute("COMMIT")
            except Exception:
                c.execute("ROLLBACK")
                raise
            return {"ok": True, "cost_known": known}
        return _wrap(run)

    @app.post("/api/{space}/manual/price")
    def manual_price(space: SPACE, body: PriceIn, c: Conn) -> dict:
        def run():
            if D(body.price) <= 0:
                raise ValueError("precio inválido")
            ledger.iso(body.price_date)
            if not c.execute("SELECT 1 FROM instruments WHERE id=?", (body.instrument_id,)).fetchone():
                raise ValueError("instrumento desconocido")
            c.execute("INSERT OR REPLACE INTO prices(instrument_id,price,price_date,queried_at,source) VALUES(?,?,?,?,'manual')",
                      (body.instrument_id, str(D(body.price)), body.price_date, db.now_utc()))
            return {"ok": True}
        return _wrap(run)

    # --- importación ------------------------------------------------------------------------------------------
    @app.post("/api/{space}/import/preview")
    async def import_preview(space: SPACE, request: Request, c: Conn, name: str = "archivo.csv", coverage: Literal["unknown", "partial", "complete"] = "unknown") -> dict:
        if not request.headers.get("content-type", "").startswith("text/csv"):
            raise HTTPException(415, "Content-Type debe ser text/csv")
        raw = await request.body()
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as e:
            raise HTTPException(422, "El archivo debe ser UTF-8.") from e
        return _wrap(lambda: csvimport.preview(c, text, name, reviews.today_for(c, space), coverage))

    @app.post("/api/{space}/import/confirm")
    def import_confirm(space: SPACE, body: ImportConfirmIn, c: Conn) -> dict:
        return _wrap(lambda: csvimport.confirm(c, body.preview_id, body.resolutions))

    @app.get("/api/{space}/export/transactions.csv")
    def export(space: SPACE, c: Conn) -> PlainTextResponse:
        return PlainTextResponse(csvimport.export_csv(c), media_type="text/csv; charset=utf-8",
                                 headers={"Content-Disposition": f'attachment; filename="{space}-movimientos.csv"'})

    # --- perfil, política, compromisos, ideas ----------------------------------------------------------------
    @app.get("/api/{space}/profile")
    def get_profile(space: SPACE, c: Conn) -> dict:
        r = c.execute("SELECT * FROM profile_versions ORDER BY id DESC LIMIT 1").fetchone()
        hist = [dict(x) for x in c.execute("SELECT id,saved_by,created_at FROM profile_versions ORDER BY id DESC LIMIT 10")]
        return {"profile": json.loads(r["data_json"]) if r else None, "history": hist}

    @app.put("/api/{space}/profile")
    def put_profile(space: SPACE, body: ProfileIn, c: Conn) -> dict:
        raw = json.dumps(body.data)
        if len(raw) > 20_000:
            raise HTTPException(413, "Perfil demasiado grande")
        c.execute("INSERT INTO profile_versions(data_json,saved_by,created_at) VALUES(?,?,?)", (raw, body.saved_by, db.now_utc()))
        return {"ok": True}

    @app.get("/api/{space}/policy")
    def get_policy(space: SPACE, c: Conn) -> dict:
        rows = [dict(r) | {"limits": json.loads(r["limits_json"])} for r in c.execute("SELECT * FROM policy_versions ORDER BY version DESC")]
        for r in rows:
            r.pop("limits_json")
        confirmed = next((r for r in rows if r["status"] == "confirmed"), None)
        draft = next((r for r in rows if r["status"] == "proposed" and (not confirmed or r["version"] > confirmed["version"])), None)
        return {"confirmed": confirmed, "draft": draft, "history": rows,
                "note": "En Demo las confirmaciones son ficticias. En Datos propios solo rigen los límites confirmados vigentes."}

    @app.post("/api/{space}/policy/propose")
    def propose(space: SPACE, body: PolicyIn, c: Conn) -> dict:
        def run():
            c.execute("BEGIN IMMEDIATE")
            try:
                ver = c.execute("SELECT COALESCE(MAX(version),0)+1 FROM policy_versions").fetchone()[0]
                prev = c.execute("SELECT id FROM policy_versions ORDER BY version DESC LIMIT 1").fetchone()
                lim = {k: str(v) for k, v in body.limits.model_dump().items()}
                c.execute("INSERT INTO policy_versions(version,status,limits_json,scope,proposed_by,supersedes_id,created_at) VALUES(?,?,?,?,?,?,?)",
                          (ver, "proposed", json.dumps(lim), body.scope, body.proposed_by, prev["id"] if prev else None, db.now_utc()))
                db.audit(c, "policy.propose", f"v{ver}")
                c.execute("COMMIT")
            except Exception:
                c.execute("ROLLBACK")
                raise
            return {"version": ver}
        return _wrap(run)

    @app.post("/api/{space}/policy/{version}/confirm")
    def confirm_policy(space: SPACE, version: int, body: ConfirmIn, c: Conn) -> dict:
        def run():
            r = c.execute("SELECT * FROM policy_versions WHERE version=?", (version,)).fetchone()
            if not r or r["status"] != "proposed":
                raise reviews.Conflict("Solo se confirma una versión propuesta.")
            c.execute("UPDATE policy_versions SET status='confirmed', confirmed_by=?, confirmed_at=? WHERE id=?", (body.confirmed_by, db.now_utc(), r["id"]))
            db.audit(c, "policy.confirm", f"v{version}")
            return {"ok": True}
        return _wrap(run)

    @app.post("/api/{space}/commitments")
    def add_commitment(space: SPACE, body: CommitmentIn, c: Conn) -> dict:
        def run():
            if D(body.amount) <= 0:
                raise ValueError("monto inválido")
            if body.due_date:
                ledger.iso(body.due_date)
            c.execute("INSERT INTO commitments(label,amount,due_date,kind,created_at) VALUES(?,?,?,?,?)",
                      (body.label, s(D(body.amount)), body.due_date, body.kind, db.now_utc()))
            return {"ok": True}
        return _wrap(run)

    @app.post("/api/{space}/commitments/{cid}/cancel")
    def cancel_commitment(space: SPACE, cid: int, c: Conn) -> dict:
        c.execute("UPDATE commitments SET status='cancelled' WHERE id=?", (cid,))
        return {"ok": True}

    @app.get("/api/{space}/ideas")
    def ideas(space: SPACE, c: Conn) -> dict:
        return {"ideas": [dict(r) for r in c.execute(
            "SELECT i.*, n.symbol, n.market, n.name FROM ideas i JOIN instruments n ON n.id=i.instrument_id WHERE i.status='active' ORDER BY i.id")]}

    @app.post("/api/{space}/ideas")
    def add_idea(space: SPACE, body: IdeaIn, c: Conn) -> dict:
        def run():
            inst = c.execute("SELECT id FROM instruments WHERE symbol=? AND market=? AND currency='CAD'", (body.symbol.upper(), body.market)).fetchone()
            if not inst:
                raise ValueError("El instrumento no existe: agrégalo primero en Cartera → Añadir.")
            if D(body.target_amount) <= 0:
                raise ValueError("monto inválido")
            c.execute("INSERT INTO ideas(instrument_id,mandate,target_amount,thesis,review_event,created_at) VALUES(?,?,?,?,?,?)",
                      (inst["id"], body.mandate, s(D(body.target_amount)), body.thesis, body.review_event, db.now_utc()))
            return {"ok": True}
        return _wrap(run)

    @app.get("/api/{space}/simulation")
    def sim(space: SPACE, c: Conn) -> dict:
        return simulation.report(c, reviews.today_for(c, space))

    @app.get("/api/import/template.csv")
    def template() -> PlainTextResponse:
        body = (csvimport.TEMPLATE)
        return PlainTextResponse(body, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="plantilla-sintetica.csv"'})

    # --- demo -------------------------------------------------------------------------------------------------
    @app.post("/api/demo/advance")
    def advance() -> dict:
        with db.DEMO_LOCK:
            c = db.connect("demo")
            try:
                with db.INIT_LOCK:
                    if not c.execute("SELECT 1 FROM settings WHERE key='seeded'").fetchone():
                        seed.seed_demo(c)
                return _wrap(lambda: seed.advance_demo(c))
            finally:
                c.close()

    @app.post("/api/demo/reset")
    def reset(body: ResetIn) -> dict:
        if body.confirm != "REINICIAR DEMO":
            raise HTTPException(422, "Escribe REINICIAR DEMO para confirmar.")
        seed.reset_demo()
        return {"ok": True, "scope": "Solo se reinició el ámbito Demo. Datos propios no se tocó."}

    if static and DIST.exists():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

        @app.get("/{full:path}", include_in_schema=False)
        def spa(full: str):
            if full.startswith("api/"):
                raise HTTPException(404)
            f = (DIST / full).resolve()
            if full and DIST in f.parents and f.is_file():
                return FileResponse(f)
            return FileResponse(DIST / "index.html")

    return app


app = create_app()
