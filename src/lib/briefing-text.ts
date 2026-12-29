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

export function briefingWorthShowing(text: string) {
  const value = text.trim();
  if (!value) return false;
  return !/^(Complete|Answer the questions for) .+\. Save as you go\. Answer keys are not shown\.$/i.test(
    value,
  );
}

/** Upload tasks are answered with the file, so drop sentences that ask for a typed answer. */
export function uploadTaskInstructions(instructions: string) {
  return instructions
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/answer box|type your answer|write your answer/i.test(sentence))
    .join(" ")
    .trim();
}
