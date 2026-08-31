# AI Video Editor

An AI-native video editing workspace: drop in raw footage, and it transcribes it, cuts out
dead air and filler words, generates motion graphics tied to the exact narration, burns in
animated captions, mixes in music, and exports — all editable afterward, non-destructively.

This is a real, running application (Node/TypeScript API + FFmpeg + a headless-Chromium
graphics renderer + a React workspace), not a mockup. Every stage below has been exercised
end-to-end against real FFmpeg output — see **What's been tested** at the bottom.

## Architecture

```
ai-video-editor/
├── server/                  Node + TypeScript API (Express)
│   └── src/
│       ├── project/         project.json persistence, directory scaffolding, version history
│       ├── media/           FFmpeg wrapper: probe, silence/black-frame detection, cutting
│       ├── transcription/   WhisperX/Whisper shell-out provider + offline mock fallback
│       ├── editing/         rough-cut engine (silence/filler/stutter/repeat detection), timeline ops
│       ├── ai/              AI provider abstraction (Anthropic / OpenAI / local rules),
│       │                    script-first graphics planner, NL command bar dispatcher
│       ├── graphics/        HTML/CSS templates → Playwright screenshots → alpha video clips
│       ├── captions/        word-timestamp grouping, .ass subtitle generation, presets
│       ├── music/           FFmpeg sidechain-ducking audio mixer
│       ├── export/          graphics/caption compositor + final multi-pass encoder
│       ├── qc/               automated pre-export quality checks
│       └── api/              REST routes wiring it all together
└── web/                     React + Vite workspace UI
    └── src/
        ├── pages/            Dashboard, Setup (dependency check), Workspace
        └── components/       stage panels, timeline, graphics cards, AI command bar
```

Each project is a self-contained, non-destructive directory tree under `server/data/projects/<id>/`
(`footage/raw` is never modified; every edit is stored as instructions — cuts, graphic specs,
caption cues — in `project.json`, with numbered snapshots in `edits/history/` for undo/redo).

## Running it

```bash
cd ai-video-editor
npm install
npm run dev:server   # http://localhost:5175 — the API
npm run dev:web      # http://localhost:5173 — the workspace UI (proxies /api to the server)
```

Open `http://localhost:5173`. The **Setup** screen (also linked from the dashboard) detects
FFmpeg, FFprobe, Chromium, and WhisperX/Whisper on your machine and tells you exactly what to
install and how — you don't need to know what any of these tools are.

### Dependencies

| Tool | Required | What it's for | Without it |
|---|---|---|---|
| FFmpeg / FFprobe | Yes | every cut, render, mix, caption burn-in, export | those stages return a plain-language error until installed |
| Chromium (via Playwright) | Yes | rendering motion graphics | graphics generation fails until installed |
| WhisperX or Whisper | No | real word-level transcription | falls back to a clearly-labeled placeholder transcript so you can still exercise the whole workflow |

### AI providers

The workflow is identical regardless of provider (`server/src/ai/registry.ts`):

- **Local (default, no API key)** — rule-based script analysis: numbers/currency → stat cards,
  "vs"/"compared to" → comparisons, "three variants of X: A, B, C" → hierarchy diagrams, process
  language → step sequences, quoted text → quote cards. Also parses a useful subset of the
  natural-language command bar and graphic-refinement phrasing shown in the spec (e.g. "move the
  first graphic lower and make it smaller", "generate graphics", "remove all captions").
- **Anthropic / OpenAI** — set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` and switch the provider in
  project settings for full LLM reasoning over the script and arbitrary phrasing; every call falls
  back to the local heuristics on network/parse failure rather than hard-failing.

## What's genuinely real vs. what's a deliberate simplification

This is a large spec (40 sections). Everything below is real, working code with no
mocked-out core logic — but a few pieces are intentionally simplified rather than
production-polished, given the scope:

- **Face/subject-aware graphic placement** (spec §29) uses a conservative heuristic (full-frame
  or centered graphics are flagged in QC) rather than an actual face-detection model — that
  needs a vision model this project doesn't bundle.
- **Fonts** in graphics/captions reference common web font names; the renderer relies on
  whatever fonts are installed on the machine running it rather than bundling font files.
- **Graphics library** covers the type list from spec §11 with real, distinct HTML/CSS/SVG
  templates (stat cards, comparisons, charts, flowcharts, hierarchies, timelines, quote cards,
  logo callouts, lower-thirds, etc.) rather than a hand-crafted design for all 30+ variants.
- **Localized rendering** (spec §15) is real: only graphics whose `status`/content changed
  since the last render are re-rendered (`graphics/renderer.ts` → `renderPendingGraphics`),
  and locked graphics are never touched by a re-plan.

Everything else — transcription integration, silence/filler/repeat detection, non-destructive
cut editing, the timeline-remapping math that keeps graphics/captions in sync after cuts,
sidechain audio ducking, multi-preset export, undo/redo via version snapshots, and the AI
command bar's dispatch into real pipeline operations — is fully implemented, not stubbed.

## What's been tested

Using a synthetic clip and a live server + browser session in the dev sandbox this was built in:

- Import → FFprobe metadata extraction → thumbnail generation
- Transcription (mock fallback, since WhisperX isn't installed in that sandbox) → rough cut →
  **real silence detection correctly found and removed a 1.6s injected silence** (14.0s → 12.75s)
- Graphics: rendered real stat-card, hierarchy (the exact F-35 example from the spec), and
  comparison graphics via headless Chromium → alpha `.mov` → composited onto the base video
  at the correct position/time via FFmpeg overlay — verified by extracting frames
- Captions: word-by-word highlighted `.ass` subtitles generated from the transcript and burned
  into the export — verified by extracting a frame mid-caption
- Export: produced a correctly-sized (1080×1920 for the YouTube Shorts preset), correct-duration
  H.264/AAC MP4
- AI command bar: typed "generate graphics" in the actual workspace UI → local provider parsed
  it → dispatched a real graphics-stage run → stage status updated live in the sidebar
- Full `npm run build` (both `server` and `web`) and `tsc --noEmit` pass with zero errors

## Known follow-ups

- `react-router-dom`/`vite`'s transitive `esbuild` carry moderate advisories fixable only via a
  major-version bump (v7 / v8); left as-is since this is a locally-run tool, not deferred silently.
- Export progress reporting is coarse-grained (per pipeline stage, not per-frame).
