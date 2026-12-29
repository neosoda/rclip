import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import "./style.css";
import { cleanTerminal, formatElapsed, type IndexProgress } from "./progress";
import { defaultThreshold, filterMatches, type SearchKind } from "./relevance";
import { translateQueries } from "./translation";

type Match = { filepath: string; score: number };
type Report = { copied: number; skipped: number; errors: string[] };
type Preferences = { folder: string; executable: string; limit: number; theme: "dark" | "light"; skipIndex: boolean; translateFrench: boolean };
const defaults: Preferences = { folder: "", executable: "", limit: 100, theme: "dark", skipIndex: false, translateFrench: true };
function initial(): Preferences {
  try {
    const p = JSON.parse(localStorage.getItem("neoclip.preferences") || "{}");
    return { ...defaults, folder: typeof p.folder === "string" ? p.folder : "", executable: typeof p.executable === "string" ? p.executable : "", limit: [25, 50, 100, 250, 500, 1000].includes(p.limit) ? p.limit : 100, theme: p.theme === "light" ? "light" : "dark", skipIndex: p.skipIndex === true, translateFrench: p.translateFrench !== false };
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
  const [candidates, setResults] = useState<Match[]>([]);
  const [searchKind, setSearchKind] = useState<SearchKind>("text");
  const [threshold, setThreshold] = useState<number | null>(null);
  const [lastQuery, setLastQuery] = useState("");
  const [translationInfo, setTranslationInfo] = useState<{query: string; negative: string; warning?: string} | null>(null);
  const translating = useRef<AbortController | null>(null);
  const results = filterMatches(candidates, threshold);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState("Choisissez un dossier pour commencer.");
  const [engine, setEngine] = useState("");
  const [error, setError] = useState("");
  const [log, setLog] = useState("");
  const [stage, setStage] = useState("");
  const [progress, setProgress] = useState<IndexProgress | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const started = useRef(0);
  const terminalTail = useRef("");
  const [lastSignal, setLastSignal] = useState(0);
  const [operation, setOperation] = useState<"running" | "done" | "cancelled" | "failed" | null>(null);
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
    const subscriptions = [
      listen<string>("engine-stage", e => {
        if (!running.current) return;
        setStage(e.payload);
        setLastSignal(Date.now());
      }),
      listen<{stage?: string; scanned?: number; total?: number | null; unchanged?: number; updated?: number; skipped?: number; rate?: number; eta?: number | null}>("engine-native", e => {
        if (!running.current) return;
        const p = e.payload;
        setLastSignal(Date.now());
        if (p.stage) setStage(p.stage);
        if (typeof p.scanned === "number") setProgress({
          scanned: p.scanned, total: p.total ?? undefined,
          unchanged: p.unchanged, updated: p.updated, skipped: p.skipped,
          rate: typeof p.rate === "number" ? p.rate.toFixed(1) + " images/s" : undefined,
          eta: typeof p.eta === "number" ? formatElapsed(p.eta) : undefined
        });
      }),
      listen<string>("engine-progress", e => {
        if (!running.current) return;
        terminalTail.current = (terminalTail.current + e.payload).slice(-16000);
        const clean = cleanTerminal(terminalTail.current);
        setLog(clean.slice(-8000));
        setLastSignal(Date.now());
      }),
    ];
    return () => { for (const subscription of subscriptions) void subscription.then(unlisten => unlisten()); };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setPreview(null); setSettings(false); }
      if ((e.ctrlKey || e.metaKey) && e.key === "f") { e.preventDefault(); searchInput.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!busy) return;
    const tick = () => setElapsed(Math.floor((Date.now() - started.current) / 1000));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);
  const update = <K extends keyof Preferences>(key: K, value: Preferences[K]) => setPrefs(p => ({ ...p, [key]: value }));

  async function pickFolder() {
    try {
      const p = await open({ directory: true, multiple: false, title: "Dossier d’images" });
      if (typeof p === "string" && p !== prefs.folder) {
        update("folder", p); setResults([]); setSelected(new Set()); setPreview(null); setSearched(false);
        setOperation(null); setTranslationInfo(null); setError(""); setStatus("Dossier sélectionné. Lancez une recherche ou une indexation.");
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
    started.current = Date.now(); terminalTail.current = ""; setLastSignal(Date.now());
    setBusy(true); setError(""); setLog(""); setPreview(null); setStage("preparing"); setProgress(null); setElapsed(0); setOperation("running");
    setStatus(indexOnly ? "Actualisation de l’index…" : "Recherche en cours…");
    if (!indexOnly) setTranslationInfo(null);
    try {
      let effective = {query, negative};
      if (!indexOnly && prefs.translateFrench && (query.trim() || negative.trim())) {
        const controller = new AbortController();
        translating.current = controller;
        setStage("translating"); setStatus("Traduction locale français → anglais…");
        try {
          effective = await translateQueries(query, negative, controller.signal);
          if (effective.query.trim() !== query.trim() || effective.negative.trim() !== negative.trim()) setTranslationInfo(effective);
        } catch (e) {
          if (controller.signal.aborted) throw new Error("Opération annulée.");
          setTranslationInfo({...effective, warning: "Traduction locale indisponible : la requête originale a été utilisée. " + errorText(e)});
        } finally { translating.current = null; }
        if (controller.signal.aborted) throw new Error("Opération annulée.");
        setStage("preparing"); setStatus("Recherche en cours…"); setLastSignal(Date.now());
      }
      const data = await invoke<Match[]>("run_engine", { request: { folder: prefs.folder, executable: prefs.executable, query: effective.query, reference, negative: effective.negative, limit: prefs.limit, skipIndex: prefs.skipIndex, indexOnly } });
      if (!indexOnly) {
        const text = query.trim();
        const kind: SearchKind = negative.trim() || (text && reference) || /^\d*\.?\d+:/.test(text) ? "combined" : reference ? "image" : "text";
        setSearchKind(kind);
        setThreshold(defaultThreshold(kind));
        setLastQuery(text || filename(reference));
        setResults(data); setSelected(new Set()); setSearched(true); setGeneration(n => n + 1);
      }
      setOperation("done");
      setStatus(indexOnly ? "Index actualisé." : "Recherche terminée · résultats filtrés par pertinence");
    } catch (e) {
      const message = errorText(e);
      if (message === "Opération annulée.") { setStatus(message); setOperation("cancelled"); }
      else { setError(cleanTerminal(message)); setStatus("L’opération a échoué."); setOperation("failed"); }
    } finally { setElapsed(Math.floor((Date.now() - started.current) / 1000)); running.current = false; setBusy(false); }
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
    <header className="header"><div className="brand"><div className="logo" aria-hidden="true">⌕</div><div><h1>RclipGUI<span>.</span></h1><p>Recherche visuelle locale</p></div></div><div className="header-actions"><span className="privacy"><span className="dot"/> Traitement local</span><button className="quiet" onClick={() => update("theme", prefs.theme === "dark" ? "light" : "dark")} title="Changer de thème" aria-label="Changer de thème">{prefs.theme === "dark" ? "☀" : "☾"}</button><button className="quiet" onClick={() => setSettings(s => !s)}>⚙ Paramètres</button></div></header>
    <main>
      <section className="controls">
        <div className="folder-row"><div className="folder-info"><span className="eyebrow">DOSSIER DE RECHERCHE</span><span className="folder-path" title={prefs.folder}>{prefs.folder || "Aucun dossier sélectionné"}</span></div><button disabled={locked} onClick={pickFolder}>Parcourir</button><button disabled={locked || !prefs.folder} onClick={() => void run(true)}>↻ Indexer</button></div>
        {!engine && <div className="notice">Moteur rclip non détecté. Relancez le pack portable RclipGUI ou indiquez son chemin dans <button className="text-button" onClick={() => setSettings(true)}>les paramètres</button>.</div>}
        {settings && <div className="settings"><div className="settings-title"><strong>Paramètres</strong><button className="quiet" onClick={() => setSettings(false)}>Fermer</button></div><label>Exécutable rclip</label><div className="inline"><input aria-label="Chemin de rclip" readOnly value={prefs.executable || engine} placeholder="Détection automatique via PATH"/><button disabled={locked} onClick={pickEngine}>Choisir</button><button disabled={locked} onClick={() => update("executable", "")}>Auto</button></div><p className="muted">Moteur et modèle inclus dans le pack Windows. Un autre exécutable peut être sélectionné si nécessaire.</p><div className="inline"><label className="checkbox"><input type="checkbox" checked={prefs.skipIndex} disabled={locked} onChange={e => update("skipIndex", e.target.checked)}/> Ne pas actualiser l’index à chaque recherche</label></div><p className="muted">À activer seulement si les images n’ont pas changé.</p></div>}
        <form className="search" onSubmit={e => { e.preventDefault(); void run(); }}>
          <label className="eyebrow" htmlFor="query">QUE RECHERCHEZ-VOUS ?</label><div className="search-row"><span className="search-icon" aria-hidden="true">⌕</span><input id="query" ref={searchInput} value={query} onChange={e => setQuery(e.target.value)} placeholder={prefs.translateFrench ? "Ex. un vélo rouge dans une forêt" : "Ex. a red bicycle in a forest"} disabled={locked}/><button type="button" className="secondary" disabled={locked} onClick={pickReference}>+ Image</button><button className="primary" type="submit" disabled={locked || !prefs.folder || (!query.trim() && !reference)}>Rechercher</button></div>
          {reference && <div className="reference"><span title={reference}>Image de référence : {filename(reference)}</span><button type="button" disabled={locked} className="text-button" onClick={() => setReference("")}>Retirer</button></div>}
          <div className="options"><label className="checkbox"><input type="checkbox" checked={prefs.translateFrench} disabled={locked} onChange={e => update("translateFrench", e.target.checked)}/> Traduire du français vers l’anglais (local)</label><button type="button" className="text-button" onClick={() => setAdvanced(v => !v)}>{advanced ? "▾" : "▸"} Options de recherche</button><label>Maximum <select value={prefs.limit} disabled={locked} onChange={e => update("limit", Number(e.target.value))}>{[25,50,100,250,500,1000].map(n => <option key={n}>{n}</option>)}</select></label></div>
          {advanced && <label className="negative">Exclure visuellement <input value={negative} onChange={e => setNegative(e.target.value)} placeholder={prefs.translateFrench ? "Ex. personnes, voitures" : "Ex. people, cars"} disabled={locked}/></label>}
        <p className="muted">{prefs.translateFrench ? "Saisissez vos recherches en français. Aucune requête n’est envoyée sur Internet. Désactivez la traduction pour rechercher directement en anglais." : "Recherche directe : la requête est envoyée au modèle visuel sans traduction."}</p>
        </form>
      </section>
      <div className="status" role="status"><div className="status-left">{busy && <span className="spinner"/>}<span>{exporting ? "Export en cours…" : status}</span></div>{busy && <button onClick={() => { if (translating.current) translating.current.abort(); else void invoke("cancel_engine").catch(e => setError(errorText(e))); setStatus("Annulation en cours…"); }}>Annuler</button>}</div>
      {operation && <section className="index-panel" aria-label="Suivi de l’opération">
        <div className="index-heading"><strong>{operation === "done" ? "Opération terminée" : operation === "cancelled" ? "Opération annulée" : operation === "failed" ? "Opération interrompue" : ({translating:"Traduction locale français → anglais",preparing:"Préparation du moteur et du modèle","starting-engine":"Démarrage du moteur","opening-folder":"Ouverture du dossier","opening-database":"Ouverture de la base d’index","loading-model-files":"Vérification et préparation des modèles","reading-index":"Lecture de l’index existant","loading-visual-model":"Chargement du modèle visuel",indexing:"Parcours et indexation des images",finalizing:"Enregistrement final de l’index","index-finished":"Indexation terminée",searching:"Recherche des correspondances"} as Record<string,string>)[stage] || "Démarrage…"}</strong><span>{formatElapsed(elapsed)} écoulé</span></div>
        {progress && <><div className="index-count"><span>{progress.scanned.toLocaleString("fr-FR")}{progress.total !== undefined ? " / " + progress.total.toLocaleString("fr-FR") : ""} images parcourues</span>{progress.total !== undefined && progress.total > 0 && <strong>{Math.min(100, Math.floor(progress.scanned / progress.total * 100))} % du parcours</strong>}</div>
          {progress.total !== undefined && progress.total > 0 ? <progress max={progress.total} value={Math.min(progress.scanned, progress.total)} aria-label="Progression du parcours des images"/> : busy && <progress aria-label="Parcours en cours"/>}
          <div className="index-metrics"><span>Déjà à jour : {progress.unchanged?.toLocaleString("fr-FR") ?? "—"}</span><span>Ajoutées / actualisées : {progress.updated?.toLocaleString("fr-FR") ?? "—"}</span><span>Ignorées : {progress.skipped?.toLocaleString("fr-FR") ?? "—"}</span></div>
          <div className="index-metrics">{progress.rate && <span>Vitesse : {progress.rate}</span>}{busy && stage === "indexing" && progress.eta && progress.scanned < (progress.total ?? Infinity) && <span>Temps restant (parcours) : {progress.eta}</span>}</div></>}
        {!progress && busy && <><progress aria-label="Opération en cours"/><p className="muted">{stage === "indexing" ? "En attente des premiers compteurs du moteur. Le total est calculé par rclip." : "En cours… aucun pourcentage fiable disponible."}</p></>}
        {busy && stage === "indexing" && progress && <p className="muted">Le parcours et les calculs IA se chevauchent. L’index est prêt uniquement après confirmation du moteur.</p>}
        {busy && lastSignal > 0 && Date.now() - lastSignal > 30000 && <p className="notice">Aucun signal du moteur depuis {formatElapsed(Math.floor((Date.now() - lastSignal) / 1000))}. Le moteur peut attendre un fichier, un accès réseau ou une base verrouillée. Vous pouvez annuler.</p>}
        {log && <details className="logs" open={busy ? true : undefined}><summary>Journal du moteur</summary><pre>{log}</pre></details>}
      </section>}
      {translationInfo && <div className="notice" role="status">{translationInfo.warning ? translationInfo.warning : <>Requête utilisée : <strong>{translationInfo.query || "Image seule"}</strong>{translationInfo.negative && <> · Exclusion : <strong>{translationInfo.negative}</strong></>}</>}</div>}
      {error && <div className="error" role="alert"><div>{error}</div><button className="quiet" onClick={() => setError("")}>Fermer</button></div>}
      <section className="results">
        {searched && <div className="relevance-panel">
          <div className="relevance-heading"><div><strong>Filtre de pertinence</strong><p>{results.length} / {candidates.length} correspondances affichées pour « {lastQuery} »</p></div><div className="result-actions"><button disabled={locked} onClick={() => { setThreshold(defaultThreshold(searchKind)); setSelected(new Set()); setPreview(null); }}>Réglage conseillé</button><button disabled={locked || threshold === null} onClick={() => { setThreshold(null); setSelected(new Set()); setPreview(null); }}>Tout afficher</button></div></div>
          <div className="relevance-controls"><label htmlFor="threshold">Score minimum</label><input id="threshold" type="range" min={searchKind === "combined" ? -2 : 0} max={searchKind === "combined" ? 2 : 1} step="0.01" value={threshold ?? (searchKind === "combined" ? -2 : 0)} disabled={locked} onChange={e => { setThreshold(Number(e.target.value)); setSelected(new Set()); setPreview(null); }}/><strong>{threshold === null ? "Désactivé" : threshold.toFixed(2)}</strong></div>
          <p className="muted">Meilleur score : {candidates.length ? candidates[0].score.toFixed(3) : "—"}. Le seuil est indicatif, pas une probabilité. {searchKind === "combined" ? "Les scores des requêtes combinées varient selon les termes ; le filtre est désactivé par défaut." : "Augmentez le seuil pour réduire les faux positifs, ou baissez-le si des images pertinentes manquent."} Aucun nouveau calcul nécessaire.</p>
        </div>}
        <div className="results-header"><div><h2>Résultats</h2><p>{selected.size ? selected.size + " sélectionné(s)" : results.length ? "Sélectionnez des images pour les exporter." : "Les meilleures correspondances apparaîtront ici."}</p></div>{results.length > 0 && <div className="result-actions"><button disabled={locked} onClick={() => setSelected(selected.size === results.length ? new Set() : new Set(results.map(r => r.filepath)))}>{selected.size === results.length ? "Tout désélectionner" : "Tout sélectionner"}</button><button disabled={locked || !selected.size} onClick={() => void copyPaths([...selected])}>Copier chemins</button><button disabled={locked || !selected.size} onClick={() => void exportFiles([...selected])}>Exporter</button></div>}</div>
        {results.length ? <div className="gallery" key={generation}>{results.map(r => <article key={r.filepath} className={"tile" + (selected.has(r.filepath) ? " selected" : "")}><button className="image-button" disabled={locked} onClick={() => setPreview(r)} aria-label={"Aperçu de " + filename(r.filepath)}><Thumbnail path={r.filepath}/></button><div className="tile-meta"><label className="tile-select"><input type="checkbox" checked={selected.has(r.filepath)} disabled={locked} onChange={() => toggle(r.filepath)} aria-label={"Sélectionner " + filename(r.filepath)}/><span title={r.filepath}>{filename(r.filepath)}</span></label><span className="score" title="Score brut de similarité, comparable uniquement pour cette recherche">{r.score.toFixed(3)}</span></div></article>)}</div> : <div className="empty"><div className="empty-icon" aria-hidden="true">▧</div><h3>{searched ? (candidates.length ? "Aucune correspondance au-dessus du seuil" : "Aucune image trouvée") : "Vos images, sans les chercher une par une."}</h3><p>{searched ? (candidates.length ? "Essayez une description anglaise ou baissez le seuil si nécessaire." : "Vérifiez le dossier ou actualisez l’index.") : "Décrivez une scène, un objet ou une ambiance. RclipGUI retrouve les images correspondantes sans déplacer vos fichiers."}</p></div>}
      </section>
    </main>
    <footer><span>RclipGUI · rclip / OpenCLIP</span><span>Aucune importation · Aucun compte</span></footer>
    {preview && <div className="overlay" onClick={() => setPreview(null)}><section className="preview" role="dialog" aria-modal="true" aria-label="Aperçu de l’image" onClick={e => e.stopPropagation()}><div className="preview-header"><div><strong>{filename(preview.filepath)}</strong><p title={preview.filepath}>{preview.filepath}</p></div><button autoFocus onClick={() => setPreview(null)} aria-label="Fermer l’aperçu">✕</button></div><Thumbnail path={preview.filepath} large/><div className="preview-actions"><button onClick={() => void act(preview.filepath, false)}>Ouvrir</button><button onClick={() => void act(preview.filepath, true)}>Dans l’explorateur</button><button onClick={() => void copyPaths([preview.filepath])}>Copier le chemin</button><button disabled={exporting} onClick={() => void exportFiles([preview.filepath])}>Exporter</button><button className="primary" disabled={locked} onClick={() => { setReference(preview.filepath); setPreview(null); }}>Images similaires</button></div></section></div>}
  </div>;
}
createRoot(document.getElementById("root")!).render(<App/>);
