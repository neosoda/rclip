// Preserve rclip's multiplier syntax and never translate file paths or URLs.
export function splitTranslatable(value: string): {prefix: string; text: string; translate: boolean} {
  const match = /^((?:\d+(?:\.\d*)?|\.\d+):)(.+)$/s.exec(value.trim());
  const prefix = match?.[1] ?? "";
  const text = match?.[2] ?? value.trim();
  const path = /^(?:https?:\/\/|file:\/\/|[a-z]:[\\/]|[\\/]|\.{1,2}[\\/]|~[\\/])/i.test(text);
  return {prefix, text, translate: !!text && !path && !/https?:\/\//i.test(text)};
}
