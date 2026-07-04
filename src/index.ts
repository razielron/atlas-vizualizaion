/**
 * Atlas public API.
 *
 * Atlas maintains a persistent, layered visual model of a codebase and renders
 * every change as a visual diff on that model.
 */
export * from "./model/types.js";
export * from "./model/change.js";
export { loadModel, saveModel, modelExists, modelPath, artifactsDir, atlasDir } from "./model/store.js";
export { scanRepo, attachDesigns } from "./pipeline/scan.js";
export { buildRecap, type RecapResult, type RecapOptions } from "./pipeline/recap.js";
export { buildBeforeModel } from "./pipeline/before.js";
export { collectDiff, isGitRepo, currentRevision, resolveRef, WORKTREE } from "./diff/git.js";
export { makeIntentMatcher, type IntentSpec } from "./diff/intent.js";
export { CATALOG, REGISTRY, detectDesigns, diffDesign } from "./registry/index.js";
export { renderRecapArtifact, renderModelArtifact, type ArtifactOptions } from "./render/artifact.js";

export const ATLAS_VERSION = "0.1.0";
