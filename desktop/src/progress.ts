export type IndexProgress = { scanned: number; total?: number; rate?: string; eta?: string; unchanged?: number; updated?: number; skipped?: number };

// Strip CSI and OSC terminal controls; retain carriage-return progress frames as lines.
export function cleanTerminal(raw: string): string {
  return raw.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[@-_]/g, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

// rclip 5.1.6 indicatif templates: "{pos} images [{elapsed}, {per_sec}]"
// and "{percent}%|{wide_bar}| {pos}/{len} [{elapsed}<{eta}, {per_sec}]".
export function parseIndexProgress(text: string): IndexProgress | null {
  let result: IndexProgress | null = null;
  for (const line of text.split("\n")) {
    const known = /(?:^|\s)(\d+)%\s*\|[^|]*\|\s*(\d+)\/(\d+)\s*\[([^\],<]+)(?:<([^\],]+))?,\s*([^\]]+)\]/.exec(line);
    if (known) {
      result = { scanned: Number(known[2]), total: Number(known[3]), eta: known[5]?.trim(), rate: known[6].trim() };
      continue;
    }
    const unknown = /(?:^|\s)(\d+)\s+images\s+\[([^\],]+),\s*([^\]]+)\]/.exec(line);
    if (unknown) result = { scanned: Number(unknown[1]), rate: unknown[3].trim() };
  }
  return result;
}

export function formatElapsed(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return pad(Math.floor(seconds / 3600)) + ":" + pad(Math.floor(seconds / 60) % 60) + ":" + pad(seconds % 60);
}
