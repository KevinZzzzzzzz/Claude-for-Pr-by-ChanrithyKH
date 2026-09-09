# Claude Copilot for Premiere Pro

A UXP panel that puts Claude in the driver's seat inside Premiere Pro: a
natural-language command box that reads your transcript, proposes concrete
timeline edits, shows you the change list, and executes them on approval —
plus transcript-based text editing, auto-cut (silence/filler/repeats),
highlight detection, captions + translation, AI dubbing, beat-synced music
markers, and auto punch-ins.

This is a real, working codebase — not a mockup — but it was built and
reviewed without a live Premiere Pro install in the loop (this environment
can't run Premiere), and Adobe's Premiere UXP scripting API (the
`premierepro` module) is young enough that method names have shifted across
recent 24.x/25.x releases. **Read "Known risk: API drift" below before you
assume something is broken.**

## What's real vs. what's scaffolded

| Feature | Status |
|---|---|
| Claude command box → structured edit plan → preview → apply | **Real.** Uses the Anthropic Messages API with a tool-use schema (`js/claude-client.js`), not prose parsing. |
| Transcription (word timestamps, sentence segments) | **Real.** OpenAI Whisper or AssemblyAI (with speaker diarization). |
| Transcript panel: search, click-to-seek, delete-to-cut | **Real.** |
| Silence / dead-air detection & removal | **Real.** Derived from word-gap timing, adjustable thresholds. |
| Filler word detection & removal | **Real.** Configurable word/phrase list, multi-word phrase matching ("you know"). |
| Repeated-sentence / retake detection | **Real.** Levenshtein similarity between consecutive segments. |
| Ripple-delete execution on the timeline | **Real**, single track (see limitation below). |
| Highlight / best-moment ranking, "find the best N seconds" | **Real.** Claude ranks transcript spans by goal (funny/emotional/informative/etc). |
| Highlight reel / Short generator (new sequence from selected ranges) | **Real**, requires sequence duplication support in your Premiere version (falls back with a clear message if not). |
| Timeline markers (highlights, beats, Claude suggestions) | **Real.** |
| SRT export / import, caption translation | **Real.** SRT round-trip always works regardless of API version. |
| Native in-app caption track creation | **Best-effort.** Attempted via the API; falls back to "export SRT → File > Import" (which Premiere handles natively) if your version doesn't expose caption scripting yet. |
| AI Dubbing (translate → TTS → place on timeline) | **Real**, with an honest limitation: sync uses TTS speed adjustment, not true time-stretch (no DSP pipeline in the UXP sandbox). Per-line drift is reported so you know what to nudge by hand. |
| VoxCPM as a dubbing voice (self-hosted, zero-shot cloning) | **Real**, but depends on you running a VoxCPM server yourself — there's no hosted API for it. See "VoxCPM (self-hosted TTS)" below. |
| Music beat detection & beat markers | **Real.** A local energy-based onset detector (Web Audio API), not a cloud service — good for "cut roughly on the beat," not broadcast tempo-tracking. |
| Auto punch-in (scale keyframes on highlighted moments) | **Real**, depends on the effects/keyframe API being available on your clip's Motion component. |
| Diagnostics tab (live API introspection, provider ping) | **Real** — your first stop if something throws. |
| Scene/shot-change detection, B-roll suggestion by visual content, AI Reframe (subject tracking), duplicate-take detection by video, media tagging (person/object/location) | **Not implemented.** These need a computer-vision pipeline this panel doesn't ship. See "Roadmap" below for how each would plug into this architecture. |
| Auto audio mixing / loudness normalization / noise reduction as one-click chains | **Not implemented.** Premiere's Essential Sound automation isn't exposed to scripting in a way this panel could confirm; roadmap item. |

Nothing above silently pretends to work — every unimplemented or best-effort
path throws a specific, readable error or shows a "skipped: <reason>" entry
in its results list instead of failing quietly.

## Known risk: API drift

Adobe's Premiere UXP scripting API (`premierepro` module) has been evolving
fast, and this codebase was written using documentation and search results
without a live Premiere session to verify exact method names against your
installed version. Every Premiere-touching call is funneled through
`js/ppro-api.js` and wrapped so a rename fails loudly with the method name,
not silently.

**If something throws "no such method" or similar:**

1. Open the **Diagnostics** tab in the panel and click **Run diagnostics**.
   It introspects your live `Project`, `Sequence`, `Track`, and `TrackItem`
   objects and lists every method Premiere actually exposes.
2. Compare that list against the call in `js/ppro-api.js` (or the relevant
   `js/features/*.js` file) that failed.
3. Rename the call to match. Every risky call is isolated to one line inside
   `safeCall(...)` / `withEditTransaction(...)`, so this is normally a
   one-line fix.
4. For authoritative current signatures, install the type definitions and
   read them directly:
   ```
   npm install -D @adobe/premierepro
   ```
   then browse `node_modules/@adobe/premierepro`, or check the official
   samples at https://github.com/AdobeDocs/uxp-premiere-pro-samples.

## Known UXP quirk: don't use native `<button>`/native form chrome for custom shapes

UXP renders native `<button>` elements with its own fixed host chrome —
no amount of `border-radius`/`background` CSS overrides it, it just renders
as a concave/notched shape regardless. Every clickable control in this panel
(tabs, chips, all `.btn` elements) is therefore a `<div role="button"
tabindex="0">` with click + keyboard (Enter/Space) handling wired up in
`js/main.js`, not a native `<button>`. If you add a new action, follow the
same pattern — a native `<button>` will silently ignore your CSS shape.
`<input>`/`<textarea>`/`<select>` don't have this problem and are styled
normally.

## VoxCPM (self-hosted TTS)

[VoxCPM](https://github.com/OpenBMB/VoxCPM) is an open-source, context-aware
TTS model with zero-shot voice cloning — useful for dubbing into languages
where OpenAI/ElevenLabs voices sound flat or aren't offered at all (e.g.
Khmer). It ships no cloud API, so this panel talks to a server *you* run:

1. Stand up a small server around VoxCPM (a FastAPI wrapper calling its
   `generate()` function is the common pattern) that accepts
   `POST /tts` with JSON `{ text, prompt_wav_path?, prompt_text?, language? }`
   and returns raw audio bytes (WAV/MP3). If your server uses a different
   route or body shape (e.g. Gradio's auto-generated `/run/predict`), edit
   `speakWithVoxCPM` in `js/tts.js` to match — one function, same pattern as
   the Premiere API adapter.
2. In **Settings**, set **TTS provider** to "VoxCPM (self-hosted)", enter the
   server's **Server URL**, and optionally a **reference voice clip**
   (path/URL) + its transcript for zero-shot cloning. Without a reference
   clip, the server's default voice is used.
3. UXP only allows network calls to domains declared in `manifest.json`.
   `http://localhost:7860` and `http://127.0.0.1:7860` (VoxCPM's typical
   Gradio port) are pre-declared; if your server runs elsewhere, add that
   origin to `requiredPermissions.network.domains` in `manifest.json` or the
   fetch will be silently blocked by UXP, not by this code.
4. VoxCPM's released checkpoint is trained mainly on Chinese and English.
   Cloning a Khmer (or other low-resource language) reference voice can
   produce good results, but pronunciation/tone accuracy isn't guaranteed —
   listen to the output before trusting it on a real edit.
5. The dubbing pipeline's speed-correction pass (see the sync limitation
   above) is a no-op for VoxCPM — there's no speed parameter in the contract
   above — so per-line drift is purely informational for this provider, not
   something a second pass will fix.
6. **Diagnostics** tab → **Ping VoxCPM** does a one-line synthesis call to
   confirm the server URL and contract are reachable before you run a full
   dubbing pass.

## Known limitation: ripple-delete and linked audio/video

`rippleDeleteRanges` (used by auto-cut, transcript delete, and the command
box) ripple-deletes on **one track** (video track 0 by default). If your
dialogue's video and audio are on separate, linked tracks, verify after a
cut that both stayed in sync — depending on your Premiere version's ripple
behavior, you may need to run the same cut on the paired audio track, or
enable "ripple all tracks" in your sequence settings before applying cuts
generated by this panel. This is called out here rather than assumed away
because it wasn't possible to verify against a live multi-track project in
this environment.

## Setup

1. **Install UXP Developer Tools** and open it (you already have this — see
   your screenshot of "Adobe UXP Developer Tools").
2. **Add Plugin** → point it at this folder's `manifest.json`.
3. **Load** the plugin with Premiere Pro running and a project open.
4. In the panel, go to **Settings** and add your API keys:
   - **Anthropic API key** — required for everything (command box,
     highlights, translation). Get one at https://console.anthropic.com.
   - **OpenAI API key** — required for the default transcription
     (Whisper) and default TTS (dubbing) providers.
   - **AssemblyAI API key** — optional, switches transcription to a
     provider with real speaker diarization.
   - **ElevenLabs API key** — optional, alternate dubbing voice provider.
5. Keys are stored in this plugin's sandboxed `localStorage` only (see
   `js/settings.js`) — never synced or sent anywhere except the provider
   they belong to.

## Using it

1. **Transcript tab** → "Choose audio file…" and pick an exported/rendered
   audio or video file for your active sequence (automatic in-panel export
   is not wired up yet — see the note on the Transcript tab and the
   Roadmap below). This transcribes it and populates every other tab.
2. **Command tab** → type what you want ("remove all pauses longer than 0.7
   seconds", "find the best 30 seconds for a TikTok", "remove filler
   words and repeated takes"), hit **Ask Claude**, review the proposed
   change list, uncheck anything you don't want, **Apply selected**.
3. Or use the dedicated tabs (**Auto-Cut**, **Highlights**, **Captions**,
   **Dubbing**, **Music Sync**, **Punch-In**) for single-purpose workflows
   with their own detect → review → apply steps.
4. Something not working? **Diagnostics** tab first.

## Architecture

```
manifest.json          UXP plugin manifest (panel entrypoint, permissions, network domains)
index.html / css/      Panel UI — plain HTML/CSS/ES modules, no build step
js/
  ppro-api.js           Every Premiere Pro API call, funneled through one adapter (see "API drift" above)
  claude-client.js       Anthropic Messages API — chat + structured tool-use (edit plans, highlight ranking, translation)
  transcription.js       OpenAI Whisper / AssemblyAI providers, normalized to {words, segments}
  tts.js                 OpenAI TTS / ElevenLabs / self-hosted VoxCPM providers for dubbing
  settings.js             API keys & thresholds (localStorage)
  state.js                 Tiny pub-sub store shared by the UI
  diagnostics.js            Live API introspection + provider connectivity checks
  utils.js                   SRT parse/build, timecodes, string similarity, file save
  features/
    autocut.js        Silence/filler/repeat detection + ripple-delete execution
    highlights.js       Highlight ranking, reel/short building, marker placement
    captions.js           SRT round-trip, native caption track (best-effort), translation
    dubbing.js               Translate → TTS → import → place on timeline
    musicsync.js               Local energy-based beat detection
    punchin.js                   Motion > Scale keyframes on highlighted ranges
  main.js               Wires the UI to all of the above
```

Every AI-driven feature (command box, highlights, translation) uses
Anthropic's **tool use** (structured JSON output against an explicit schema),
not "ask for JSON in a text prompt and hope" — see `EDIT_PLAN_TOOL` and
`HIGHLIGHT_TOOL` in `js/claude-client.js`.

## Roadmap (needs a pipeline this panel doesn't ship)

- **Automatic sequence audio export** — `exportSequenceAudio()` in
  `js/ppro-api.js` is stubbed for this; needs a confirmed Media Encoder
  preset path/export API for your Premiere version. Wire it up once
  Diagnostics confirms the right call, then the manual file-picker step in
  Transcript/Music Sync becomes optional instead of required.
- **Computer-vision features** (scene/shot detection, AI Reframe with
  subject tracking, B-roll suggestion by visual content, video-based
  duplicate-take/best-take selection, person/object/location media
  tagging) — the cleanest integration point is `js/ppro-api.js`
  frame-export (once confirmed) feeding into Claude's vision input via
  `js/claude-client.js`, one thumbnail at a time.
- **True audio time-stretch for dubbing sync** — would need either a WASM
  DSP library bundled into the panel, or shelling out to a local
  ffmpeg/rubberband binary via UXP's process-launch permission.
- **One-click platform workflows** (YouTube Auto Edit, Podcast Auto Edit,
  TikTok/Reels Auto Edit) — these are compositions of the primitives
  already implemented (auto-cut + highlights + captions + reframe); once
  reframe exists, add a "workflow" tab that chains the existing feature
  calls with per-platform defaults.

## Packaging

```
npm run package
```

Zips the plugin into `dist/claude-premiere-copilot.zip` (requires `zip` on
PATH). Not needed for local development — UXP Developer Tools loads
directly from this folder's `manifest.json`.
