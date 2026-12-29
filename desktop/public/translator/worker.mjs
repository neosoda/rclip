// Static module served by the application itself. No CDN or network inference.
import { env, pipeline } from "./runtime/transformers.web.min.js";
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL("./models/", self.location.href).href;
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = new URL("./runtime/", self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
let translator;
self.onmessage = async ({data}) => {
  const {id,texts} = data;
  try {
    if (!Array.isArray(texts) || texts.length > 2 || texts.some(t => typeof t !== "string" || t.length > 2048)) throw new Error("Requête de traduction invalide ou trop longue.");
    translator ??= await pipeline("translation","Xenova/opus-mt-fr-en",{device:"wasm", dtype:"q8", local_files_only:true});
    const result = await translator(texts,{max_new_tokens:96, num_beams:3});
    const values = result.map(item => item.translation_text.trim());
    self.postMessage({id,values});
  } catch (error) {
    self.postMessage({id,error: error instanceof Error ? error.message : String(error)});
  }
};
