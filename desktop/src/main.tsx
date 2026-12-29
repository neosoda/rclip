import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import "./style.css";

type Match = { filepath: string; score: number };
type Report = { copied: number; skipped: number; errors: string[] };
type Preferences = { folder: string; executable: string; limit: number; theme: "dark" | "light"; skipIndex: boolean };
const defaults: Preferences = { folder: "", executable: "", limit: 100, theme: "dark", skipIndex: false };
function initial(): Preferences {
  try {
    const p = JSON.parse(localStorage.getItem("neoclip.preferences") || "{}");
    return { ...defaults, folder: typeof p.folder === "string" ? p.folder : "", executable: typeof p.executable === "string" ? p.executable : "", limit: [25, 50, 100, 250, 500, 1000].includes(p.limit) ? p.limit : 100, theme: p.theme === "light" ? "light" : "dark", skipIndex: p.skipIndex === true };
  } catch { return defaults; }
}
const filename = (p: string) => p.split(/[\\/]/).pop() || p;
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

function Thumbnail({ path, large = false }: { path: string; large?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setSrc(""); setFailed(false);
    const load = () => invoke<string>("thumbnail", { path, size: large ? 1200 : 360 })
      .then(s => { if (active) setSrc(s); }).catch(() => { if (active) setFailed(true); });
    const node = ref.current;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { observer.disconnect(); void load(); }
    }, { rootMargin: "100px" });
    if (node) observer.observe(node);
    return () => { active = false; observer.disconnect(); };
  }, [path, large]);
  return <div ref={ref} className={large ? "thumbnail large" : "thumbnail"}>
    {src ? <img src={src} alt={filename(path)} draggable={false}/> : <span className="placeholder">{failed ? "Aperçu indisponible" : "Chargement…"}</span>}
  </div>;
}

function App() {
  const [prefs, setPrefs] = useState(initial);
  const [query, setQuery] = useState("");
  const [reference, setReference] = useState("");
  const [negative, setNegative] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [settings, setSettings] = useState(false);
  const [results, setResults] = useState<Match[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState("Choisissez un dossier pour commencer.");
  const [engine, setEngine] = useState("");
  const [error, setError] = useState("");
  const [log, setLog] = useState("");
  const [searched, setSearched] = useState(false);
  const [generation, setGeneration] = useState(0);
  const running = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    localStorage.setItem("neoclip.preferences", JSON.stringify(prefs));
  }, [prefs]);
  useEffect(() => {
    let active = true;
    invoke<string>("locate_engine", { executable: prefs.executable }).then(p => { if (active) setEngine(p); }).catch(() => { if (active) setEngine(""); });
    return () => { active = false; };
  }, [prefs.executable]);
  useEffect(() => {
    const subscription = listen<string>("engine-progress", e => setLog(old => (old + e.payload).slice(-6000)));
    return () => { void subscription.then(unlisten => unlisten()); };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setPreview(null); setSettings(false); }
      if ((e.ctrlKey || e.metaKey) && e.key === "f") { e.preventDefault(); searchInput.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const update = <K extends keyof Preferences>(key: K, value: Preferences[K]) => setPrefs(p => ({ ...p, [key]: value }));

  async function pickFolder() {
    try {
      const p = await open({ directory: true, multiple: false, title: "Dossier d’images" });
      if (typeof p === "string" && p !== prefs.folder) {
        update("folder", p); setResults([]); setSelected(new Set()); setPreview(null); setSearched(false);
        setError(""); setStatus("Dossier sélectionné. Lancez une recherche ou une indexation.");
      }
    } catch (e) { setError(errorText(e)); }
  }
  async function pickEngine() {
    try {
      const p = await open({ multiple: false, title: "Sélectionner le binaire rclip", filters: [{ name: "Application Windows", extensions: ["exe"] }] });
      if (typeof p === "string") update("executable", p);
    } catch (e) { setError(errorText(e)); }
  }
  async function pickReference() {
    try {
      const p = await open({ multiple: false, title: "Image de référence", filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp", "bmp", "gif", "tiff", "tif", "heic", "dng", "arw", "cr2", "nef"] }] });
      if (typeof p === "string") setReference(p);
    } catch (e) { setError(errorText(e)); }
  }
  async function run(indexOnly = false) {
    if (running.current || exporting) return;
    if (!prefs.folder) { setError("Sélectionnez d’abord un dossier."); return; }
    if (!indexOnly && !query.trim() && !reference) { setError("Saisissez une description ou une image de référence."); return; }
    running.current = true;
    setBusy(true); setError(""); setLog(""); setPreview(null);
    setStatus(indexOnly ? "Actualisation de l’index…" : "Recherche en cours…");
    try {
      const data = await invoke<Match[]>("run_engine", { request: { folder: prefs.folder, executable: prefs.executable, query, reference, negative, limit: prefs.limit, skipIndex: prefs.skipIndex, indexOnly } });
      if (!indexOnly) { setResults(data); setSelected(new Set()); setSearched(true); setGeneration(n => n + 1); }
      setStatus(indexOnly ? "Index actualisé." : data.length + " résultat" + (data.length !== 1 ? "s" : "") + " · classés par pertinence");
    } catch (e) {
      const message = errorText(e);
      if (message === "Opération annulée.") setStatus(message);
      else { setError(message); setStatus("L’opération a échoué."); }
    } finally { running.current = false; setBusy(false); }
  }
  function toggle(path: string) {
    setSelected(old => {
      const next = new Set(old);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  }
  async function act(path: string, reveal: boolean) {
    try { await invoke("open_result", { path, reveal }); } catch (e) { setError(errorText(e)); }
  }
  async function copyPaths(paths: string[]) {
    try { await writeText(paths.join("\n")); setStatus("Chemin(s) copié(s)."); } catch (e) { setError(errorText(e)); }
  }
  async function exportFiles(paths: string[]) {
    if (busy || exporting || !paths.length) return;
    setExporting(true); setError("");
    try {
      const destination = await open({ directory: true, multiple: false, title: "Exporter les images vers…" });
      if (typeof destination !== "string") return;
      const r = await invoke<Report>("export_results", { paths, destination });
      setStatus(r.copied + " fichier(s) copié(s), " + r.skipped + " ignoré(s) (nom déjà présent).");
      if (r.errors.length) setError(r.errors.join("\n"));
    } catch (e) { setError(errorText(e)); }
    finally { setExporting(false); }
  }
  const locked = busy || exporting;
  return <div className="app">
    <header className="header"><div className="brand"><div className="logo" aria-hidden="true">⌕</div><div><h1>NeoClip<span>.</span></h1><p>Recherche visuelle locale</p></div></div><div className="header-actions"><span className="privacy"><span className="dot"/> Traitement local</span><button className="quiet" onClick={() => update("theme", prefs.theme === "dark" ? "light" : "dark")} title="Changer de thème" aria-label="Changer de thème">{prefs.theme === "dark" ? "☀" : "☾"}</button><button className="quiet" onClick={() => setSettings(s => !s)}>⚙ Paramètres</button></div></header>
    <main>
      <section className="controls">
        <div className="folder-row"><div className="folder-info"><span className="eyebrow">DOSSIER DE RECHERCHE</span><span className="folder-path" title={prefs.folder}>{prefs.folder || "Aucun dossier sélectionné"}</span></div><button disabled={locked} onClick={pickFolder}>Parcourir</button><button disabled={locked || !prefs.folder} onClick={() => void run(true)}>↻ Indexer</button></div>
        {!engine && <div className="notice">Moteur rclip non détecté. Réinstallez NeoClip ou indiquez son chemin dans <button className="text-button" onClick={() => setSettings(true)}>les paramètres</button>.</div>}
        {settings && <div className="settings"><div className="settings-title"><strong>Paramètres</strong><button className="quiet" onClick={() => setSettings(false)}>Fermer</button></div><label>Exécutable rclip</label><div className="inline"><input aria-label="Chemin de rclip" readOnly value={prefs.executable || engine} placeholder="Détection automatique via PATH"/><button disabled={locked} onClick={pickEngine}>Choisir</button><button disabled={locked} onClick={() => update("executable", "")}>Auto</button></div><p className="muted">Moteur et modèle inclus dans le pack Windows. Un autre exécutable peut être sélectionné si nécessaire.</p><div className="inline"><label className="checkbox"><input type="checkbox" checked={prefs.skipIndex} disabled={locked} onChange={e => update("skipIndex", e.target.checked)}/> Ne pas actualiser l’index à chaque recherche</label></div><p className="muted">À activer seulement si les images n’ont pas changé.</p></div>}
        <form className="search" onSubmit={e => { e.preventDefault(); void run(); }}>
          <label className="eyebrow" htmlFor="query">QUE RECHERCHEZ-VOUS ?</label><div className="search-row"><span className="search-icon" aria-hidden="true">⌕</span><input id="query" ref={searchInput} value={query} onChange={e => setQuery(e.target.value)} placeholder="Ex. abandoned house in a forest" disabled={locked}/><button type="button" className="secondary" disabled={locked} onClick={pickReference}>+ Image</button><button className="primary" type="submit" disabled={locked || !prefs.folder || (!query.trim() && !reference)}>Rechercher</button></div>
          {reference && <div className="reference"><span title={reference}>Image de référence : {filename(reference)}</span><button type="button" disabled={locked} className="text-button" onClick={() => setReference("")}>Retirer</button></div>}
          <div className="options"><button type="button" className="text-button" onClick={() => setAdvanced(v => !v)}>{advanced ? "▾" : "▸"} Options de recherche</button><label>Résultats <select value={prefs.limit} disabled={locked} onChange={e => update("limit", Number(e.target.value))}>{[25,50,100,250,500,1000].map(n => <option key={n}>{n}</option>)}</select></label></div>
          {advanced && <label className="negative">Exclure visuellement <input value={negative} onChange={e => setNegative(e.target.value)} placeholder="Ex. people, cars" disabled={locked}/></label>}
        </form>
      </section>
      <div className="status" role="status"><div className="status-left">{busy && <span className="spinner"/>}<span>{exporting ? "Export en cours…" : status}</span></div>{busy && <button onClick={() => { void invoke("cancel_engine").catch(e => setError(errorText(e))); setStatus("Annulation en cours…"); }}>Annuler</button>}</div>
      {(busy || error) && log && <details className="logs"><summary>Journal rclip</summary><pre>{log}</pre></details>}
      {error && <div className="error" role="alert"><div>{error}</div><button className="quiet" onClick={() => setError("")}>Fermer</button></div>}
      <section className="results"><div className="results-header"><div><h2>Résultats</h2><p>{selected.size ? selected.size + " sélectionné(s)" : results.length ? "Sélectionnez des images pour les exporter." : "Les meilleures correspondances apparaîtront ici."}</p></div>{results.length > 0 && <div className="result-actions"><button disabled={locked} onClick={() => setSelected(selected.size === results.length ? new Set() : new Set(results.map(r => r.filepath)))}>{selected.size === results.length ? "Tout désélectionner" : "Tout sélectionner"}</button><button disabled={locked || !selected.size} onClick={() => void copyPaths([...selected])}>Copier chemins</button><button disabled={locked || !selected.size} onClick={() => void exportFiles([...selected])}>Exporter</button></div>}</div>
        {results.length ? <div className="gallery" key={generation}>{results.map(r => <article key={r.filepath} className={"tile" + (selected.has(r.filepath) ? " selected" : "")}><button className="image-button" disabled={locked} onClick={() => setPreview(r)} aria-label={"Aperçu de " + filename(r.filepath)}><Thumbnail path={r.filepath}/></button><div className="tile-meta"><label className="tile-select"><input type="checkbox" checked={selected.has(r.filepath)} disabled={locked} onChange={() => toggle(r.filepath)} aria-label={"Sélectionner " + filename(r.filepath)}/><span title={r.filepath}>{filename(r.filepath)}</span></label><span className="score" title="Score brut de similarité, comparable uniquement pour cette recherche">{r.score.toFixed(3)}</span></div></article>)}</div> : <div className="empty"><div className="empty-icon" aria-hidden="true">▧</div><h3>{searched ? "Aucune image trouvée" : "Vos images, sans les chercher une par une."}</h3><p>{searched ? "Vérifiez le dossier ou actualisez l’index." : "Décrivez une scène, un objet ou une ambiance. NeoClip retrouve les images correspondantes sans déplacer vos fichiers."}</p></div>}
      </section>
    </main>
    <footer><span>NeoClip · rclip / OpenCLIP</span><span>Aucune importation · Aucun compte</span></footer>
    {preview && <div className="overlay" onClick={() => setPreview(null)}><section className="preview" role="dialog" aria-modal="true" aria-label="Aperçu de l’image" onClick={e => e.stopPropagation()}><div className="preview-header"><div><strong>{filename(preview.filepath)}</strong><p title={preview.filepath}>{preview.filepath}</p></div><button autoFocus onClick={() => setPreview(null)} aria-label="Fermer l’aperçu">✕</button></div><Thumbnail path={preview.filepath} large/><div className="preview-actions"><button onClick={() => void act(preview.filepath, false)}>Ouvrir</button><button onClick={() => void act(preview.filepath, true)}>Dans l’explorateur</button><button onClick={() => void copyPaths([preview.filepath])}>Copier le chemin</button><button disabled={exporting} onClick={() => void exportFiles([preview.filepath])}>Exporter</button><button className="primary" disabled={locked} onClick={() => { setReference(preview.filepath); setPreview(null); }}>Images similaires</button></div></section></div>}
  </div>;
}
createRoot(document.getElementById("root")!).render(<App/>);
