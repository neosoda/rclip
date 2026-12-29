import { splitTranslatable } from "./translation-query";
let worker: Worker | null = null;
let sequence = 0;
let cache = new Map<string,string>();
function destroyWorker() { worker?.terminate(); worker = null; }

async function translateBatch(texts: string[], signal: AbortSignal): Promise<string[]> {
  if (signal.aborted) throw new Error("Opération annulée.");
  const missing = [...new Set(texts.filter(text => !cache.has(text)))];
  if (missing.length) {
    const translated = await new Promise<string[]>((resolve, reject) => {
      const current = worker ??= new Worker(new URL("/translator/worker.mjs", window.location.href), {type: "module"});
      const id = ++sequence;
      let timer: number | undefined;
      const cleanup = () => {
        if (timer !== undefined) window.clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        current.removeEventListener("message", onMessage);
        current.removeEventListener("error", onError);
      };
      const fail = (message: string) => { cleanup(); destroyWorker(); reject(new Error(message)); };
      const onAbort = () => fail("Opération annulée.");
      const onError = (e: ErrorEvent) => fail(e.message || "Impossible de charger le moteur de traduction.");
      const onMessage = (e: MessageEvent<{id: number; values?: string[]; error?: string}>) => {
        if (e.data.id !== id) return;
        if (e.data.error) { fail(e.data.error); return; }
        const values = e.data.values;
        if (!Array.isArray(values) || values.length !== missing.length || values.some(v => typeof v !== "string" || !v.trim())) {
          fail("Réponse de traduction invalide."); return;
        }
        cleanup(); resolve(values);
      };
      current.addEventListener("message", onMessage);
      current.addEventListener("error", onError);
      signal.addEventListener("abort", onAbort, {once:true});
      timer = window.setTimeout(() => fail("Délai de traduction dépassé."), 120000);
      if (signal.aborted) { onAbort(); return; }
      try { current.postMessage({id, texts:missing}); } catch (e) { fail(String(e)); }
    });
    missing.forEach((text, i) => { cache.set(text, translated[i]); });
  }
  const values = texts.map(text => cache.get(text) ?? text);
  if (cache.size > 128) cache = new Map(texts.map((text,i) => [text,values[i]]));
  return values;
}

export async function translateQueries(query: string, negative: string, signal: AbortSignal): Promise<{query:string; negative:string}> {
  const parts = [query, negative].map(splitTranslatable);
  const texts = parts.filter(p => p.translate).map(p => p.text);
  const values = texts.length ? await translateBatch(texts,signal) : [];
  let i = 0;
  const [q,n] = parts.map(p => p.prefix + (p.translate ? values[i++] : p.text));
  // Translated text must remain a text query, not become a path or remote URL.
  for (const [part, result] of [[parts[0],q],[parts[1],n]] as const) {
    if (part.translate && !splitTranslatable(result).translate) throw new Error("Traduction non textuelle.");
  }
  return {query:q,negative:n};
}
