// Renders a GraphicSpec into a transparent-alpha video clip by driving a
// headless Chromium (via Playwright) frame-by-frame — the same architecture
// production tools like Remotion use: deterministic time control instead of
// wall-clock playback, so every frame is reproducible regardless of machine
// speed. Rendering is localized (spec section 15): only graphics whose
// content actually changed since the last render are touched.
import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";
import { runFfmpeg } from "../media/ffmpeg.js";
import { getStylePreset } from "./styles.js";
import { buildGraphicHtml } from "./templateHtml.js";
import { canvasSizeForPosition } from "./canvas.js";
import type { GraphicSpec, QualityMode } from "../types.js";

const FPS_BY_QUALITY: Record<QualityMode, number> = { fast: 8, balanced: 15, high: 24, ultra: 30 };
const CHROMIUM_PATH = process.env.PLAYWRIGHT_CHROMIUM_PATH || "/opt/pw-browsers/chromium";

let sharedBrowser: Browser | null = null;
async function getBrowser(): Promise<Browser> {
  if (sharedBrowser?.isConnected()) return sharedBrowser;
  sharedBrowser = await chromium
    .launch({ executablePath: CHROMIUM_PATH, headless: true })
    .catch(() => chromium.launch({ headless: true }));
  return sharedBrowser;
}

export async function closeBrowser(): Promise<void> {
  if (sharedBrowser) {
    await sharedBrowser.close();
    sharedBrowser = null;
  }
}

export async function renderGraphicClip(
  spec: GraphicSpec,
  projectRoot: string,
  quality: QualityMode
): Promise<{ renderPath: string }> {
  const style = getStylePreset(spec.style);
  const fps = FPS_BY_QUALITY[quality];
  const duration = Math.max(0.3, spec.end - spec.start);
  const entranceSec = 0.5;
  const size = canvasSizeForPosition(spec.position);

  const tmpDir = path.join(projectRoot, "graphics", "previews", `tmp-${spec.id}`);
  await fs.mkdir(tmpDir, { recursive: true });
  const htmlPath = path.join(tmpDir, "index.html");
  await fs.writeFile(htmlPath, buildGraphicHtml(spec, style, entranceSec), "utf-8");

  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: size });
  await page.goto(`file://${htmlPath}`);

  const frameCount = Math.max(1, Math.round(duration * fps));
  for (let i = 0; i < frameCount; i++) {
    const t = i / fps;
    await page.evaluate((tt) => (window as any).setGraphicTime(tt), t);
    const framePath = path.join(tmpDir, `frame-${String(i).padStart(5, "0")}.png`);
    await page.screenshot({ path: framePath, omitBackground: true });
  }
  await page.close();

  const outDir = path.join(projectRoot, "graphics", "generated");
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `${spec.id}.mov`);

  await runFfmpeg([
    "-y",
    "-framerate",
    String(fps),
    "-i",
    path.join(tmpDir, "frame-%05d.png"),
    "-c:v",
    "qtrle",
    outPath,
  ]);

  await fs.rm(tmpDir, { recursive: true, force: true });

  return { renderPath: path.relative(projectRoot, outPath) };
}

/** Only (re-)renders graphics that are not already generated for their
 * current contentHash — this is the "localized rendering" from spec
 * section 15: changing one graphic never touches the others. */
export async function renderPendingGraphics(
  graphics: GraphicSpec[],
  projectRoot: string,
  quality: QualityMode,
  onProgress?: (done: number, total: number) => void
): Promise<GraphicSpec[]> {
  const pending = graphics.filter((g) => g.status !== "generated");
  let done = 0;
  for (const g of pending) {
    try {
      const { renderPath } = await renderGraphicClip(g, projectRoot, quality);
      g.renderPath = renderPath;
      g.status = "generated";
    } catch (err) {
      g.status = "error";
    }
    done++;
    onProgress?.(done, pending.length);
  }
  return graphics;
}
