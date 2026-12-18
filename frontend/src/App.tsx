import { useEffect, useState } from "react";
import { demoOnly } from "./api";
import type { Space } from "./api";
import { Notice } from "./ui";
import Crypto from "./pages/Crypto";
import Home from "./pages/Home";
import Log from "./pages/Log";
import Portfolio from "./pages/Portfolio";
import Profile from "./pages/Profile";
import Review from "./pages/Review";

const TABS = [
  { id: "inicio", label: "Inicio", ico: "⌂", title: "Inicio" },
  { id: "revision", label: "Revisión", ico: "◎", title: "Revisión semanal" },
  { id: "cartera", label: "Cartera", ico: "▤", title: "Cartera" },
  { id: "cripto", label: "Cripto", ico: "◈", title: "Cripto (ejecutor)" },
  { id: "bitacora", label: "Bitácora", ico: "☰", title: "Bitácora de decisiones" },
  { id: "perfil", label: "Perfil", ico: "◉", title: "Perfil y política" },
] as const;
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
  // Demo: el "freno" es solo de interfaz. Con el ejecutor real, esto escribirá su kill switch.
  const [killed, setKilled] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const refresh = (msg?: string) => { setFlash(msg ?? null); setVersion((v) => v + 1); };
  const key = `${space}-${version}`;

  return (
    <div className="shell">
      <a className="skip" href="#contenido">Saltar al contenido</a>
      <header className="topbar">
        <span className="brand"><span aria-hidden="true">◉</span> TradingBot · copiloto de inversión</span>
        {space === "demo" && <span className="topact">
          <span className={`xchip ${killed ? "stop" : "sim"}`}>{killed ? <><span aria-hidden="true">■</span> Detenido</> : <><span aria-hidden="true">⚗</span> SIMULACIÓN<span className="sx"> · no mueve dinero</span></>}</span>
          <button className="btn stop sm" aria-pressed={killed} onClick={() => setKilled((k) => !k)}>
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
        <ul>
          {TABS.map((t) => (
            <li key={t.id}>
              <a href={`#/${t.id}`} aria-current={tab === t.id ? "page" : undefined}>
                <span className="ico" aria-hidden="true">{t.ico}</span>
                {t.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main id="contenido" tabIndex={-1}>
        {flash && <Notice kind="ok">{flash}</Notice>}
        {tab === "inicio" && <Home key={key} space={space} killed={killed} onKill={() => setKilled((k) => !k)} />}
        {tab === "cripto" && <Crypto key={key} space={space} killed={killed} onKill={() => setKilled((k) => !k)} />}
        {tab === "revision" && <Review key={key} space={space} onChange={refresh} />}
        {tab === "cartera" && <Portfolio key={key} space={space} onChange={refresh} />}
        {tab === "bitacora" && <Log key={key} space={space} />}
        {tab === "perfil" && <Profile key={key} space={space} onChange={refresh} />}
      </main>
    </div>
  );
}
