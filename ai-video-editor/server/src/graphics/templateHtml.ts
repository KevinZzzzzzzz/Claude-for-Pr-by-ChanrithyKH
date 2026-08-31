import type { GraphicSpec, StylePreset } from "../types.js";
import { canvasSizeForPosition } from "./canvas.js";

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

function sizeScale(content: Record<string, unknown>): number {
  const pct = typeof content.sizePct === "number" ? content.sizePct : 100;
  return pct / 100;
}

function bodyFor(spec: GraphicSpec): string {
  const c = spec.content ?? {};
  switch (spec.type) {
    case "stat-card":
    case "number-counter": {
      const value = String(c.value ?? "");
      const numeric = value.match(/[\d.]+/)?.[0];
      return `<div class="card stat"><div class="value" ${numeric ? `data-count-target="${numeric}"` : ""}>${esc(value)}</div><div class="label">${esc(c.label)}</div></div>`;
    }
    case "percentage": {
      const pct = parseFloat(String(c.value ?? "0")) || 0;
      return `<div class="card stat"><svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="52" class="ring-bg"/><circle cx="60" cy="60" r="52" class="ring-fg" data-ring-target="${pct}" pathLength="100"/></svg><div class="value" data-count-target="${pct}">${esc(c.value)}</div><div class="label">${esc(c.label)}</div></div>`;
    }
    case "fact-card":
      return `<div class="card fact"><div class="fact-text">${esc(c.text ?? spec.narrationRef)}</div></div>`;
    case "quote-card":
      return `<div class="card quote"><div class="quote-mark">&ldquo;</div><div class="quote-text">${esc(c.quote)}</div></div>`;
    case "label":
    case "callout":
      return `<div class="pill">${esc(c.text ?? spec.narrationRef)}</div>`;
    case "comparison":
    case "spec-comparison":
    case "before-after": {
      const left = c.left as any;
      const right = c.right as any;
      return `<div class="compare"><div class="col"><div class="col-title">${esc(left?.label ?? "A")}</div></div><div class="vs">VS</div><div class="col"><div class="col-title">${esc(right?.label ?? "B")}</div></div></div>`;
    }
    case "pros-cons": {
      const pros = (c.pros as string[]) ?? [];
      const cons = (c.cons as string[]) ?? [];
      return `<div class="compare"><div class="col pros"><div class="col-title">Pros</div>${pros.map((p) => `<div class="row">+ ${esc(p)}</div>`).join("")}</div><div class="col cons"><div class="col-title">Cons</div>${cons.map((p) => `<div class="row">- ${esc(p)}</div>`).join("")}</div></div>`;
    }
    case "bar-chart": {
      const items = (c.items as Array<{ label: string; value: number }>) ?? [{ label: "A", value: 60 }, { label: "B", value: 90 }];
      const max = Math.max(...items.map((i) => i.value), 1);
      return `<div class="chart bars">${items.map((it) => `<div class="bar-wrap"><div class="bar" style="--h:${(it.value / max) * 100}%"></div><div class="bar-label">${esc(it.label)}</div></div>`).join("")}</div>`;
    }
    case "line-chart": {
      const items = (c.items as Array<{ label: string; value: number }>) ?? [];
      const max = Math.max(...items.map((i) => i.value), 1);
      const pts = items.map((it, i) => `${(i / Math.max(items.length - 1, 1)) * 100},${100 - (it.value / max) * 100}`).join(" ");
      return `<div class="chart line"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline class="line-path" points="${pts}" /></svg></div>`;
    }
    case "pie-chart":
    case "progress": {
      const pct = parseFloat(String(c.value ?? c.percent ?? "50")) || 50;
      return `<div class="card stat"><svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="52" class="ring-bg"/><circle cx="60" cy="60" r="52" class="ring-fg" data-ring-target="${pct}" pathLength="100"/></svg><div class="value" data-count-target="${pct}">0%</div></div>`;
    }
    case "timeline": {
      const items = (c.items as string[]) ?? [String(c.label ?? spec.narrationRef)];
      return `<div class="timeline">${items.map((it) => `<div class="tl-node"><div class="tl-dot"></div><div class="tl-label">${esc(it)}</div></div>`).join("")}</div>`;
    }
    case "flowchart":
    case "process-diagram":
    case "step-sequence": {
      const steps = (c.steps as string[]) ?? [String(c.step ?? spec.narrationRef)];
      return `<div class="flow">${steps.map((s, idx) => `${idx > 0 ? '<div class="arrow">→</div>' : ""}<div class="flow-box">${esc(s)}</div>`).join("")}</div>`;
    }
    case "hierarchy":
    case "tree-diagram": {
      const items = (c.items as string[]) ?? [];
      return `<div class="tree"><div class="tree-root">${esc(c.root ?? spec.narrationRef)}</div><div class="tree-children">${items.map((it) => `<div class="tree-child">${esc(it)}</div>`).join("")}</div></div>`;
    }
    case "annotated-image":
    case "highlight-box":
      return `<div class="highlight-box"><div class="hb-label">${esc(c.label ?? spec.narrationRef)}</div></div>`;
    case "logo-reveal":
    case "logo-callout":
    case "brand-card":
    case "watermark":
      return `<div class="logo-box">${esc(c.assetHint ?? "LOGO")}</div>`;
    case "lower-third":
      return `<div class="lower-third"><div class="lt-name">${esc(c.name ?? "")}</div><div class="lt-title">${esc(c.title ?? "")}</div></div>`;
    default:
      return `<div class="card fact"><div class="fact-text">${esc(spec.narrationRef)}</div></div>`;
  }
}

const ANIM_CSS: Record<string, string> = {
  fade: "opacity:0; animation: gfxFade var(--dur) ease-out forwards;",
  slide: "opacity:0; animation: gfxSlide var(--dur) cubic-bezier(.2,.8,.2,1) forwards;",
  scale: "opacity:0; animation: gfxScale var(--dur) cubic-bezier(.34,1.56,.64,1) forwards;",
  pop: "opacity:0; animation: gfxPop var(--dur) cubic-bezier(.34,1.56,.64,1) forwards;",
  bounce: "opacity:0; animation: gfxBounce var(--dur) cubic-bezier(.68,-0.55,.27,1.55) forwards;",
  overshoot: "opacity:0; animation: gfxScale var(--dur) cubic-bezier(.34,1.56,.64,1) forwards;",
  "type-on": "opacity:1;",
  wipe: "animation: gfxWipe var(--dur) ease-out forwards;",
  "draw-on": "animation: gfxWipe var(--dur) ease-out forwards;",
  "count-up": "opacity:0; animation: gfxFade var(--dur) ease-out forwards;",
  none: "opacity:1;",
};

export function buildGraphicHtml(spec: GraphicSpec, style: StylePreset, entranceSec: number): string {
  const size = canvasSizeForPosition(spec.position);
  const scale = sizeScale(spec.content ?? {});
  const accent = (spec.content?.accentColorOverride as string) || style.accentColor;
  const entranceStyle = ANIM_CSS[spec.animation] ?? ANIM_CSS.fade;
  const bg =
    style.background === "glass"
      ? `background: color-mix(in srgb, ${style.secondaryColor} 55%, transparent); backdrop-filter: blur(${style.blur ? 14 : 0}px);`
      : style.background === "solid"
        ? `background: ${style.secondaryColor};`
        : style.background === "gradient"
          ? `background: linear-gradient(135deg, ${style.primaryColor}, ${accent});`
          : "background: transparent;";

  return `<!doctype html>
<html><head><meta charset="utf-8" />
<style>
  :root {
    --primary: ${style.primaryColor};
    --secondary: ${style.secondaryColor};
    --accent: ${accent};
    --radius: ${style.borderRadius}px;
    --dur: ${style.animationSpeed === "fast" ? "0.28s" : style.animationSpeed === "slow" ? "0.75s" : "0.45s"};
  }
  * { box-sizing: border-box; }
  html,body { margin:0; padding:0; width:${size.width}px; height:${size.height}px; background:transparent; overflow:hidden; }
  body { display:flex; align-items:center; justify-content:center; font-family:${style.font}; color:${style.primaryColor}; }
  .scene { transform: scale(${scale}); ${entranceStyle} }
  @keyframes gfxFade { from{opacity:0} to{opacity:1} }
  @keyframes gfxSlide { from{opacity:0; transform:translateY(40px) scale(${scale})} to{opacity:1; transform:translateY(0) scale(${scale})} }
  @keyframes gfxScale { from{opacity:0; transform:scale(${scale * 0.7})} to{opacity:1; transform:scale(${scale})} }
  @keyframes gfxPop { 0%{opacity:0; transform:scale(${scale * 0.5})} 70%{opacity:1; transform:scale(${scale * 1.08})} 100%{opacity:1; transform:scale(${scale})} }
  @keyframes gfxBounce { 0%{opacity:0; transform:translateY(-30px) scale(${scale})} 60%{opacity:1; transform:translateY(8px) scale(${scale})} 100%{opacity:1; transform:translateY(0) scale(${scale})} }
  @keyframes gfxWipe { from{clip-path:inset(0 100% 0 0)} to{clip-path:inset(0 0 0 0)} }
  .card, .pill, .compare, .chart, .flow, .tree, .timeline, .highlight-box, .logo-box, .lower-third {
    ${bg}
    border-radius: var(--radius);
    ${style.shadow ? "box-shadow: 0 18px 50px rgba(0,0,0,.35);" : ""}
    ${style.glow ? `outline: 1px solid color-mix(in srgb, var(--accent) 60%, transparent); box-shadow: 0 0 40px color-mix(in srgb, var(--accent) 45%, transparent);` : ""}
    padding: 28px 36px;
    color: var(--primary);
  }
  .value { font-size: 84px; font-weight: ${style.fontWeight}; color: var(--accent); line-height:1; }
  .label { font-size: 26px; opacity:.85; margin-top:8px; max-width: 520px; }
  .fact-text, .quote-text { font-size: 34px; font-weight:${style.fontWeight}; max-width: 560px; line-height:1.3; }
  .quote-mark { font-size: 64px; color: var(--accent); line-height:.6; }
  .pill { font-size: 28px; font-weight:${style.fontWeight}; border: 2px solid var(--accent); }
  .compare { display:flex; align-items:stretch; gap:20px; padding:0; background:none !important; box-shadow:none !important; }
  .col { flex:1; ${bg} border-radius: var(--radius); padding:26px; }
  .col-title { font-size:30px; font-weight:${style.fontWeight}; color:var(--accent); margin-bottom:10px; }
  .row { font-size:22px; margin-top:6px; }
  .vs { align-self:center; font-size:26px; font-weight:800; color:var(--accent); padding: 0 12px; }
  .chart.bars { display:flex; align-items:flex-end; gap:22px; height:280px; background:none !important; box-shadow:none !important; padding:0; }
  .bar-wrap { display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%; }
  .bar { width:56px; height:var(--h); background: var(--accent); border-radius: 8px 8px 0 0; }
  .bar-label { margin-top:8px; font-size:20px; }
  .chart.line { width:520px; height:220px; background:none !important; box-shadow:none !important; padding:0; }
  .line-path { fill:none; stroke:var(--accent); stroke-width:3; vector-effect:non-scaling-stroke; }
  .ring { width:140px; height:140px; }
  .ring-bg { fill:none; stroke: color-mix(in srgb, var(--primary) 20%, transparent); stroke-width:10; }
  .ring-fg { fill:none; stroke:var(--accent); stroke-width:10; stroke-dasharray:100; stroke-dashoffset:100; transform:rotate(-90deg); transform-origin:60px 60px; stroke-linecap:round; }
  .timeline { display:flex; align-items:center; gap:0; background:none !important; box-shadow:none !important; padding:0; }
  .tl-node { display:flex; flex-direction:column; align-items:center; position:relative; padding: 0 30px; }
  .tl-dot { width:18px; height:18px; border-radius:50%; background:var(--accent); }
  .tl-node:not(:last-child)::after { content:""; position:absolute; top:9px; left:50%; width:100%; height:2px; background: color-mix(in srgb, var(--primary) 30%, transparent); }
  .tl-label { margin-top:10px; font-size:20px; text-align:center; max-width:140px; }
  .flow { display:flex; align-items:center; gap:14px; background:none !important; box-shadow:none !important; padding:0; }
  .flow-box { ${bg} border-radius: var(--radius); padding:18px 24px; font-size:24px; font-weight:${style.fontWeight}; }
  .arrow { font-size:28px; color:var(--accent); }
  .tree { text-align:center; background:none !important; box-shadow:none !important; padding:0; }
  .tree-root { ${bg} border-radius: var(--radius); padding:16px 26px; font-size:28px; font-weight:${style.fontWeight}; display:inline-block; margin-bottom:22px; }
  .tree-children { display:flex; gap:16px; justify-content:center; }
  .tree-child { ${bg} border-radius: var(--radius); padding:14px 20px; font-size:22px; }
  .highlight-box { border: 3px solid var(--accent); background:transparent; }
  .hb-label { font-size:22px; color:var(--accent); }
  .logo-box { font-size:26px; font-weight:800; letter-spacing:2px; }
  .lower-third { background: linear-gradient(90deg, var(--secondary), transparent); border-radius:0; padding: 14px 28px; }
  .lt-name { font-size:28px; font-weight:800; }
  .lt-title { font-size:18px; opacity:.8; }
</style></head>
<body>
  <div class="scene" id="scene">${bodyFor(spec)}</div>
  <script>
    window.setGraphicTime = function(t) {
      var scene = document.getElementById('scene');
      scene.style.animationDelay = (-t) + 's';
      scene.style.animationPlayState = 'paused';
      document.querySelectorAll('[style*="animation"]').forEach(function(el){
        if (el !== scene) { el.style.animationDelay = (-t) + 's'; el.style.animationPlayState = 'paused'; }
      });
      var entrance = ${entranceSec};
      var p = Math.max(0, Math.min(1, t / entrance));
      document.querySelectorAll('[data-count-target]').forEach(function(el){
        var target = parseFloat(el.getAttribute('data-count-target'));
        var val = target * p;
        var original = el.getAttribute('data-orig-text') || el.textContent || '';
        if (!el.getAttribute('data-orig-text')) el.setAttribute('data-orig-text', original);
        var match = original.match(/[\\d.,]+/);
        var prefix = match ? original.slice(0, match.index) : '';
        var suffix = match ? original.slice(match.index + match[0].length) : '';
        var formatted = Number.isInteger(target) ? String(Math.round(val)) : val.toFixed(1);
        el.textContent = prefix + formatted + suffix;
      });
      document.querySelectorAll('[data-ring-target]').forEach(function(el){
        var target = parseFloat(el.getAttribute('data-ring-target'));
        el.style.strokeDashoffset = String(100 - target * p);
      });
    };
    window.setGraphicTime(0);
  </script>
</body></html>`;
}
