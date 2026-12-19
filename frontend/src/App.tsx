import { useEffect, useState } from "react";
import { api, ApiError, demoOnly, sp } from "./api";
import type { J, Space } from "./api";
import { Notice } from "./ui";
import { ExecutorChip } from "./executor";
import { Icon, type IconName } from "./icons";
import Crypto from "./pages/Crypto";
import Home from "./pages/Home";
import Log from "./pages/Log";
import Portfolio from "./pages/Portfolio";
import Profile from "./pages/Profile";
import Review from "./pages/Review";

const TABS = [
  { id: "inicio", label: "Inicio", ico: "home", title: "Inicio" },
  { id: "revision", label: "Revisión", ico: "review", title: "Revisión semanal" },
  { id: "cartera", label: "Cartera", ico: "wallet", title: "Cartera" },
  { id: "cripto", label: "Cripto", ico: "crypto", title: "Cripto (ejecutor)" },
  { id: "bitacora", label: "Bitácora", ico: "log", title: "Bitácora de decisiones" },
  { id: "perfil", label: "Perfil", ico: "user", title: "Perfil y política" },
] as const satisfies readonly { id: string; label: string; ico: IconName; title: string }[];
type Tab = (typeof TABS)[number]["id"];

function readTab(): Tab {
  const h = window.location.hash.replace("#/", "");
  return (TABS.find((t) => t.id === h)?.id ?? "inicio") as Tab;
}

export default function App() {
  const [tab, setTab] = useState<Tab>(readTab());
  const [space, setSpace] = useState<Space>(() => (localStorage.getItem("tb.space") === "own" ? "own" : "demo"));
  const [onlyDemo, setOnlyDemo] = useState(false);
  useEffect(() => { void demoOnly().then((d) => { if (d) { setOnlyDemo(true); setSpace("demo"); } }); }, []);
  const [version, setVersion] = useState(0); // fuerza recarga tras acciones que cambian datos

  useEffect(() => {
    const on = () => { setTab(readTab()); setFlash(null); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  useEffect(() => {
    const t = TABS.find((x) => x.id === tab)!;
    document.title = `${t.title} · ${space === "demo" ? "Demo" : "Datos propios"} · TradingBot`;
  }, [tab, space]);

  const pick = (s: Space) => {
    localStorage.setItem("tb.space", s);
    setSpace(s);
  };
  // Estado del ejecutor (se refresca cada 4 s). En Demo el "freno" es solo visual; en Datos propios se pide al ejecutor real.
  const [ex, setEx] = useState<J | null>(null);
  const [demoKilled, setDemoKilled] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => api(`${sp(space)}/executor`).then((d) => { if (live) setEx(d); }).catch(() => { if (live) setEx(null); });
    void load();
    const t = setInterval(() => void load(), 4000);
    return () => { live = false; clearInterval(t); };
  }, [space]);
  const killed = space === "demo" ? demoKilled : Boolean(ex?.killed);
  const toggleKill = () => {
    if (space === "demo") { setDemoKilled((k) => !k); return; }
    void api(`${sp(space)}/executor/control`, { json: { killed: !killed } })
      .then(() => setFlash(!killed ? "Pausa de compras solicitada. El ejecutor la aplica en unos segundos (las salidas siguen activas)." : "Reanudación solicitada."))
      .catch((e) => setFlash(e instanceof ApiError ? e.message : "No se pudo enviar la petición al ejecutor."));
  };
  const [flash, setFlash] = useState<string | null>(null);
  const refresh = (msg?: string) => { setFlash(msg ?? null); setVersion((v) => v + 1); };
  const key = `${space}-${version}`;

  return (
    <div className="shell">
      <a className="skip" href="#contenido">Saltar al contenido</a>
      <header className="topbar">
        <span className="brand"><img src="/mentor.webp" alt="" width="32" height="32" /> TradingBot · copiloto de inversión</span>
        {ex?.connected && <span className="topact">
          <ExecutorChip ex={ex} killed={killed} />
          <button className="btn stop sm" aria-pressed={killed} onClick={toggleKill}>
            <span aria-hidden="true">⏻</span> {killed ? "Reanudar" : "Detener todo"}
          </button>
        </span>}
        {onlyDemo ? <span className="badge">Demo pública · datos ficticios</span> : <fieldset className="spaces">
          <legend>Espacio de datos</legend>
          {(["demo", "own"] as Space[]).map((s) => (
            <label key={s}>
              <input type="radio" name="space" value={s} checked={space === s} onChange={() => pick(s)} />
              <span>{s === "demo" ? "Demo" : "Datos propios"}</span>
            </label>
          ))}
        </fieldset>}
      </header>
      <div className={`origin ${space}`} role="note">
        {space === "demo"
          ? "Demo: cifras 100 % ficticias. Nada de lo que veas aquí es dinero real y puedes reiniciarlo sin afectar tus datos."
          : "Datos propios: viven solo en este dispositivo (base local fuera de Git). Acciones y ETF: tú los ejecutas en tu plataforma. Cripto: solo si conectas el ejecutor (empieza en simulación)."}
      </div>
      <nav className="nav" aria-label="Principal">
        <div className="sbrand"><img src="/mentor.webp" alt="" width="44" height="44" /><span><b>TradingBot</b><small>copiloto de inversión</small></span></div>
        <ul>
          {TABS.map((t) => (
            <li key={t.id}>
              <a href={`#/${t.id}`} aria-current={tab === t.id ? "page" : undefined}>
                <Icon name={t.ico} className="ico" />
                {t.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="sfoot"><img src="/pareja.webp" alt="" width="160" height="160" className="couple" /><b>Mitch y Gaby</b><small>{space === "demo" ? "Espacio demo · datos ficticios" : "Datos propios · solo en este dispositivo"}</small></div>
      </nav>
      <main id="contenido" tabIndex={-1}>
        {flash && <Notice kind="ok">{flash}</Notice>}
        {tab === "inicio" && <Home key={key} space={space} ex={ex} killed={killed} onKill={toggleKill} />}
        {tab === "cripto" && <Crypto key={key} space={space} ex={ex} killed={killed} onKill={toggleKill} />}
        {tab === "revision" && <Review key={key} space={space} onChange={refresh} />}
        {tab === "cartera" && <Portfolio key={key} space={space} onChange={refresh} />}
        {tab === "bitacora" && <Log key={key} space={space} />}
        {tab === "perfil" && <Profile key={key} space={space} onChange={refresh} />}
      </main>
    </div>
  );
}
