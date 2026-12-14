-- TradingBot M1 · esquema inicial. Dinero y cantidades: TEXT con Decimal exacto.
CREATE TABLE accounts(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL, owner TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'no_registrada', UNIQUE(owner, platform, name));
CREATE TABLE instruments(
  id INTEGER PRIMARY KEY, symbol TEXT NOT NULL, market TEXT NOT NULL,
  currency TEXT NOT NULL CHECK(currency IN ('CAD','USD')), name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('stock','etf','crypto')),
  mandate TEXT NOT NULL DEFAULT 'long_term' CHECK(mandate IN ('long_term','tactical')),
  issuer TEXT, UNIQUE(symbol, market, currency));
CREATE TABLE prices(
  id INTEGER PRIMARY KEY, instrument_id INTEGER NOT NULL REFERENCES instruments(id),
  price TEXT NOT NULL, price_date TEXT NOT NULL, queried_at TEXT NOT NULL, source TEXT NOT NULL,
  UNIQUE(instrument_id, price_date));
CREATE TABLE fx_rates(  -- rate = unidades de quote por 1 base (USD/CAD 1.35 => 1 USD = 1.35 CAD)
  id INTEGER PRIMARY KEY, base TEXT NOT NULL, quote TEXT NOT NULL, rate TEXT NOT NULL,
  rate_date TEXT NOT NULL, queried_at TEXT NOT NULL, source TEXT NOT NULL, UNIQUE(base, quote, rate_date));
CREATE TABLE etf_composition(
  id INTEGER PRIMARY KEY, etf_id INTEGER NOT NULL REFERENCES instruments(id),
  issuer TEXT NOT NULL, weight TEXT NOT NULL, as_of TEXT NOT NULL, UNIQUE(etf_id, issuer, as_of));
CREATE TABLE composition_meta(  -- coverage = fracción del NAV con composición conocida (1 = completa)
  etf_id INTEGER PRIMARY KEY REFERENCES instruments(id), as_of TEXT NOT NULL, coverage TEXT NOT NULL);
CREATE TABLE import_batches(
  id INTEGER PRIMARY KEY, preview_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
  row_count INTEGER NOT NULL, source_name TEXT NOT NULL);
CREATE TABLE transactions(
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL CHECK(kind IN ('opening','contribution','withdrawal','buy','sell','dividend','fee','transfer_in','transfer_out')),
  trade_date TEXT NOT NULL, settle_date TEXT NOT NULL, statement_date TEXT,
  instrument_id INTEGER REFERENCES instruments(id),
  quantity TEXT NOT NULL DEFAULT '0', amount TEXT NOT NULL,  -- amount: efecto firmado en efectivo CAD
  cost TEXT, cost_known INTEGER NOT NULL DEFAULT 1,           -- costo base de la posición (opening/buy)
  external_id TEXT, source TEXT NOT NULL, batch_id INTEGER REFERENCES import_batches(id),
  link_id TEXT, parent_id INTEGER REFERENCES transactions(id), note TEXT, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX ux_tx_external ON transactions(account_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX ix_tx_date ON transactions(trade_date);
CREATE TABLE commitments(
  id INTEGER PRIMARY KEY, label TEXT NOT NULL, amount TEXT NOT NULL, due_date TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('reserve','expense')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled')), created_at TEXT NOT NULL);
CREATE TABLE answers(  -- respuestas a preguntas en contexto (rango o "no lo sé")
  id INTEGER PRIMARY KEY, key TEXT NOT NULL, low TEXT, high TEXT, unknown INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL);
CREATE TABLE profile_versions(
  id INTEGER PRIMARY KEY, data_json TEXT NOT NULL, saved_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE policy_versions(
  id INTEGER PRIMARY KEY, version INTEGER NOT NULL UNIQUE, status TEXT NOT NULL CHECK(status IN ('proposed','confirmed')),
  limits_json TEXT NOT NULL, scope TEXT NOT NULL, proposed_by TEXT NOT NULL,
  confirmed_by TEXT, confirmed_at TEXT, supersedes_id INTEGER REFERENCES policy_versions(id), created_at TEXT NOT NULL);
CREATE TABLE ideas(
  id INTEGER PRIMARY KEY, instrument_id INTEGER NOT NULL REFERENCES instruments(id),
  mandate TEXT NOT NULL CHECK(mandate IN ('long_term','tactical')), target_amount TEXT NOT NULL,
  thesis TEXT NOT NULL, review_event TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL);
CREATE TABLE snapshots(
  id INTEGER PRIMARY KEY, snapshot_date TEXT NOT NULL, total TEXT NOT NULL, cash_settled TEXT NOT NULL,
  committed TEXT NOT NULL, investable TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE reviews(
  id INTEGER PRIMARY KEY, week_key TEXT NOT NULL, version INTEGER NOT NULL, supersedes_id INTEGER REFERENCES reviews(id),
  review_date TEXT NOT NULL, snapshot_id INTEGER NOT NULL REFERENCES snapshots(id), inputs_hash TEXT NOT NULL,
  inputs_json TEXT NOT NULL, result_json TEXT NOT NULL, engine_version TEXT NOT NULL, policy_version INTEGER,
  status TEXT NOT NULL CHECK(status IN ('current','superseded')), created_at TEXT NOT NULL, UNIQUE(week_key, version));
CREATE UNIQUE INDEX ux_review_current ON reviews(week_key) WHERE status='current';
CREATE TABLE decisions(
  id INTEGER PRIMARY KEY, review_id INTEGER NOT NULL REFERENCES reviews(id),
  kind TEXT NOT NULL CHECK(kind IN ('simulate','choose','pending','discard')), reason TEXT NOT NULL,
  supersedes_id INTEGER REFERENCES decisions(id), created_at TEXT NOT NULL);
CREATE TABLE executions(  -- ejecutado externamente: evento aparte, sin asiento contable propio
  id INTEGER PRIMARY KEY, decision_id INTEGER NOT NULL REFERENCES decisions(id),
  executed_on TEXT NOT NULL, reason TEXT NOT NULL, instrument_id INTEGER REFERENCES instruments(id),
  amount TEXT NOT NULL, matched_txn_id INTEGER REFERENCES transactions(id), created_at TEXT NOT NULL);
CREATE TABLE sim_entries(  -- cartera simulada: nunca toca transactions
  id INTEGER PRIMARY KEY, decision_id INTEGER NOT NULL UNIQUE REFERENCES decisions(id),
  review_id INTEGER NOT NULL REFERENCES reviews(id), instrument_id INTEGER NOT NULL REFERENCES instruments(id),
  entry_date TEXT NOT NULL, amount TEXT NOT NULL, entry_price TEXT NOT NULL, est_cost TEXT NOT NULL,
  assumptions_json TEXT NOT NULL, engine_version TEXT NOT NULL, valid_until TEXT NOT NULL,
  conditions_json TEXT NOT NULL, issuer_pct_after TEXT, cap_pct TEXT, created_at TEXT NOT NULL);
CREATE TABLE import_previews(
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL, content_sha TEXT NOT NULL, ledger_stamp TEXT NOT NULL,
  source_name TEXT NOT NULL, rows_json TEXT NOT NULL, summary_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','confirmed')), result_json TEXT);
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE audit_log(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');

-- Inmutabilidad (SEC-22): el veredicto original y el historial no se reescriben.
CREATE TRIGGER trg_reviews_immutable BEFORE UPDATE ON reviews
WHEN NEW.result_json<>OLD.result_json OR NEW.inputs_json<>OLD.inputs_json OR NEW.snapshot_id<>OLD.snapshot_id
  OR NEW.review_date<>OLD.review_date OR NEW.week_key<>OLD.week_key OR NEW.version<>OLD.version
BEGIN SELECT RAISE(ABORT,'review inmutable'); END;
CREATE TRIGGER trg_reviews_nodelete BEFORE DELETE ON reviews BEGIN SELECT RAISE(ABORT,'review inmutable'); END;
CREATE TRIGGER trg_decisions_noupd BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT,'decision inmutable'); END;
CREATE TRIGGER trg_decisions_nodel BEFORE DELETE ON decisions BEGIN SELECT RAISE(ABORT,'decision inmutable'); END;
CREATE TRIGGER trg_sim_noupd BEFORE UPDATE ON sim_entries BEGIN SELECT RAISE(ABORT,'simulacion inmutable'); END;
CREATE TRIGGER trg_sim_nodel BEFORE DELETE ON sim_entries BEGIN SELECT RAISE(ABORT,'simulacion inmutable'); END;
CREATE TRIGGER trg_snap_noupd BEFORE UPDATE ON snapshots BEGIN SELECT RAISE(ABORT,'snapshot inmutable'); END;
CREATE TRIGGER trg_exec_upd BEFORE UPDATE ON executions
WHEN OLD.matched_txn_id IS NOT NULL OR NEW.amount<>OLD.amount OR NEW.executed_on<>OLD.executed_on OR NEW.reason<>OLD.reason
BEGIN SELECT RAISE(ABORT,'ejecucion inmutable'); END;
CREATE TRIGGER trg_exec_del BEFORE DELETE ON executions BEGIN SELECT RAISE(ABORT,'ejecucion inmutable'); END;
CREATE TRIGGER trg_policy_upd BEFORE UPDATE ON policy_versions
WHEN OLD.status='confirmed' OR NEW.limits_json<>OLD.limits_json OR NEW.version<>OLD.version
BEGIN SELECT RAISE(ABORT,'politica versionada: crea una version nueva'); END;
