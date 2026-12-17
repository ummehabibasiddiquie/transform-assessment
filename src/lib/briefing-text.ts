export function sameBriefing(briefing: string, material: string) {
  const left = briefing.trim();
  const right = material.trim();
  return Boolean(left && right && left === right);
}

export function taskOnlyMaterial(briefing: string, material: string) {
  const text = material.trim();
  if (!text) return "";
  if (sameBriefing(briefing, text)) return "";
  return material;
}
