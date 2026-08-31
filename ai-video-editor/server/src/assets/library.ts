import { v4 as uuid } from "uuid";
import type { AssetEntry, Project } from "../types.js";

const EXT_KIND: Record<string, AssetEntry["kind"]> = {
  ".svg": "svg",
  ".png": "png",
  ".jpg": "photo",
  ".jpeg": "photo",
  ".webp": "photo",
  ".mp4": "video",
  ".mov": "video",
  ".mp3": "music",
  ".wav": "music",
  ".ttf": "font",
  ".otf": "font",
  ".woff": "font",
  ".woff2": "font",
};

export function inferAssetKind(fileName: string): AssetEntry["kind"] {
  const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
  if (/logo/i.test(fileName)) return "logo";
  return EXT_KIND[ext] ?? "brand";
}

export function addAsset(project: Project, relativePath: string, originalName: string, tags: string[] = []): AssetEntry {
  const entry: AssetEntry = {
    id: uuid(),
    kind: inferAssetKind(originalName),
    name: originalName,
    relativePath,
    tags,
  };
  project.assets.push(entry);
  return entry;
}

/** Used by the AI command bar / graphics planner: "add our logo" resolves
 * against this so generated graphics point at a real project file. */
export function findAssetByHint(project: Project, hint: string): AssetEntry | undefined {
  const lower = hint.toLowerCase();
  return project.assets.find((a) => a.name.toLowerCase().includes(lower) || a.kind === lower || a.tags.some((t) => t.toLowerCase() === lower));
}
