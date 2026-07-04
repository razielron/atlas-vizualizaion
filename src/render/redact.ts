/**
 * Secret redaction (grounding non-negotiable, spec §7).
 *
 * Diffs can contain keys and tokens. The artifact never transcribes raw diff
 * content, but any free text that *could* have picked up a literal secret
 * (evidence strings, narrative) is passed through here as defense in depth.
 */
const PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\b(?:sk|pk|rk)-[A-Za-z0-9]{16,}\b/g, label: "API_KEY" },
  { re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, label: "GITHUB_TOKEN" },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, label: "AWS_KEY" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, label: "SLACK_TOKEN" },
  { re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, label: "JWT" },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, label: "PRIVATE_KEY" },
  {
    re: /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*["']?[^\s"']{6,}["']?/gi,
    label: "SECRET",
  },
];

export function redact(text: string): string {
  let out = text;
  for (const { re, label } of PATTERNS) out = out.replace(re, `‹redacted:${label}›`);
  return out;
}

export function containsSecret(text: string): boolean {
  return PATTERNS.some(({ re }) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}
