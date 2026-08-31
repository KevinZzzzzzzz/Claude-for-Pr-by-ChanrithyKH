// Dependency detection for the "Setup" screen. We never assume the user is a
// programmer: every missing dependency comes back with a plain-language
// explanation and an install command they can copy-paste.
import { spawn } from "node:child_process";

export interface DependencyCheck {
  id: string;
  name: string;
  required: boolean;
  installed: boolean;
  version?: string;
  purpose: string;
  installHint: string;
}

function run(cmd: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      child.stdout?.on("data", (d) => (out += d.toString()));
      child.stderr?.on("data", (d) => (out += d.toString()));
      child.on("error", () => resolve({ ok: false, out: "" }));
      child.on("close", (code) => resolve({ ok: code === 0, out }));
    } catch {
      resolve({ ok: false, out: "" });
    }
  });
}

export async function detectDependencies(): Promise<DependencyCheck[]> {
  const checks: DependencyCheck[] = [];

  const ffmpeg = await run("ffmpeg", ["-version"]);
  checks.push({
    id: "ffmpeg",
    name: "FFmpeg",
    required: true,
    installed: ffmpeg.ok,
    version: ffmpeg.ok ? ffmpeg.out.split("\n")[0] : undefined,
    purpose: "Cuts, renders, mixes audio, burns captions, and exports every video in your project.",
    installHint:
      "macOS: brew install ffmpeg  |  Ubuntu/Debian: sudo apt install ffmpeg  |  Windows: winget install ffmpeg",
  });

  const ffprobe = await run("ffprobe", ["-version"]);
  checks.push({
    id: "ffprobe",
    name: "FFprobe",
    required: true,
    installed: ffprobe.ok,
    version: ffprobe.ok ? ffprobe.out.split("\n")[0] : undefined,
    purpose: "Reads duration, resolution, fps and audio info from imported files.",
    installHint: "Installed alongside FFmpeg (same package).",
  });

  const whisperx = await run("whisperx", ["--help"]);
  const whisper = whisperx.ok ? whisperx : await run("whisper", ["--help"]);
  checks.push({
    id: "transcription",
    name: "WhisperX (or Whisper)",
    required: false,
    installed: whisper.ok,
    purpose:
      "Transcribes your footage with word-level timestamps. Without it, the app falls back to a placeholder transcript so you can still explore the workflow.",
    installHint: "pip install whisperx  (or)  pip install openai-whisper",
  });

  const python = await run("python3", ["--version"]);
  checks.push({
    id: "python",
    name: "Python 3",
    required: false,
    installed: python.ok,
    version: python.ok ? python.out.trim() : undefined,
    purpose: "Required to run WhisperX/Whisper transcription.",
    installHint: "https://www.python.org/downloads/",
  });

  let chromiumOk = false;
  let chromiumVersion: string | undefined;
  try {
    const { chromium } = await import("playwright-core");
    const execPath = process.env.PLAYWRIGHT_CHROMIUM_PATH || "/opt/pw-browsers/chromium";
    const browser = await chromium.launch({ executablePath: execPath, headless: true }).catch(() =>
      chromium.launch({ headless: true })
    );
    chromiumVersion = browser.version();
    chromiumOk = true;
    await browser.close();
  } catch {
    chromiumOk = false;
  }
  checks.push({
    id: "chromium",
    name: "Chromium (via Playwright)",
    required: true,
    installed: chromiumOk,
    version: chromiumVersion,
    purpose: "Renders motion graphics (charts, comparisons, diagrams) as transparent video overlays.",
    installHint: "npx playwright install chromium",
  });

  return checks;
}

export function isReadyForCoreWorkflow(checks: DependencyCheck[]): boolean {
  return checks.filter((c) => c.required).every((c) => c.installed);
}

// Allow `npm run setup:check` to print a human-readable report.
if (process.argv[1] && process.argv[1].endsWith("detect.ts")) {
  detectDependencies().then((checks) => {
    for (const c of checks) {
      const mark = c.installed ? "✓" : c.required ? "✗ (required)" : "– (optional)";
      console.log(`${mark} ${c.name}${c.version ? " — " + c.version : ""}`);
      if (!c.installed) console.log(`   ${c.purpose}\n   Install: ${c.installHint}`);
    }
  });
}
