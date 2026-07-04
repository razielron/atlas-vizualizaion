/**
 * Intent matching (spec §4 "Intent split").
 *
 * The reviewer's sharpest fear is the *unrequested* side effect. When the user
 * tells us what they asked for — as a description and/or path globs — we can
 * split changes into "what you asked for" vs "what else got touched".
 */
export interface IntentSpec {
  /** Free-text description of what was requested (e.g. the agent's task). */
  description?: string;
  /** Path globs the request is scoped to (e.g. "src/auth/**"). */
  paths?: string[];
}

export interface IntentMatcher {
  provided: boolean;
  description?: string;
  matches(file: string): boolean;
}

const STOPWORDS = new Set([
  "the", "a", "an", "to", "for", "and", "or", "of", "in", "on", "add", "adds",
  "added", "fix", "fixes", "update", "updates", "change", "changes", "make",
  "with", "that", "this", "into", "from", "new", "support", "so", "it", "is",
]);

export function makeIntentMatcher(spec?: IntentSpec): IntentMatcher {
  const hasPaths = !!spec?.paths?.length;
  const hasDesc = !!spec?.description?.trim();
  const provided = hasPaths || hasDesc;

  const globs = (spec?.paths ?? []).map(compileGlob);
  const keywords = hasDesc ? extractKeywords(spec!.description!) : [];

  return {
    provided,
    description: spec?.description,
    matches(file: string): boolean {
      if (!provided) return true; // no spec — treat everything as "in scope"
      if (globs.some((re) => re.test(file))) return true;
      if (keywords.length) {
        const lower = file.toLowerCase();
        // Match a keyword against the path's basename/segments.
        if (keywords.some((k) => lower.includes(k))) return true;
      }
      return false;
    },
  };
}

export function extractKeywords(desc: string): string[] {
  return [
    ...new Set(
      desc
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
    ),
  ];
}

/** Compile a minimal glob (supporting `**`, `*`, `?`) to a RegExp. */
export function compileGlob(glob: string): RegExp {
  let re = "^";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += ".*";
        i++;
        if (glob[i + 1] === "/") i++;
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(c)) {
      re += "\\" + c;
    } else {
      re += c;
    }
  }
  re += "$";
  return new RegExp(re);
}
