/**
 * Thin client for the Anthropic Messages API, called directly from the UXP
 * panel's network sandbox (see requiredPermissions.network.domains in
 * manifest.json — api.anthropic.com must stay listed there).
 */

import { getSettings } from './settings.js';

const API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

async function callClaude({ system, messages, tools, toolChoice, maxTokens = 4096 }) {
  const { anthropicApiKey, claudeModel } = getSettings();
  if (!anthropicApiKey) {
    throw new Error('No Anthropic API key set. Add one in the Settings tab.');
  }

  const body = {
    model: claudeModel,
    max_tokens: maxTokens,
    system,
    messages,
  };
  if (tools) body.tools = tools;
  if (toolChoice) body.tool_choice = toolChoice;

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': anthropicApiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Claude API error ${res.status}: ${text || res.statusText}`);
  }
  return res.json();
}

/** Free-form chat reply (no tool use) — used for "what do you think" style questions. */
export async function askClaude(prompt, { system, history = [] } = {}) {
  const messages = [...history, { role: 'user', content: prompt }];
  const response = await callClaude({ system, messages });
  const textBlock = response.content.find((b) => b.type === 'text');
  return textBlock ? textBlock.text : '';
}

/**
 * The edit-plan tool schema. Every "AI command" feature (command box, auto
 * cut, highlight reel, short generator, filler cleanup review) asks Claude
 * to return one of these instead of prose, so the UI can render a diff/
 * preview and the executor can turn it directly into Premiere API calls.
 */
export const EDIT_PLAN_TOOL = {
  name: 'propose_edit_plan',
  description:
    'Propose a concrete, orderable set of timeline edits derived from the transcript and the user\'s instruction. Only reference ranges that exist in the transcript provided.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'One or two sentences describing the overall plan, shown to the user before they approve it.' },
      operations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: ['cut_range', 'add_marker', 'reorder', 'caption_edit', 'note'],
            },
            startSeconds: { type: 'number' },
            endSeconds: { type: 'number' },
            reason: { type: 'string', description: 'Why this operation is being proposed, shown next to it in the change list.' },
            transcriptExcerpt: { type: 'string', description: 'The exact transcript text this operation covers, for the preview list.' },
            markerName: { type: 'string' },
            markerColor: { type: 'string' },
            newOrder: {
              type: 'array',
              items: { type: 'number' },
              description: 'For type=reorder: the new order of segment indices referenced from the transcript.',
            },
          },
          required: ['type'],
        },
      },
    },
    required: ['summary', 'operations'],
  },
};

const EDIT_PLAN_SYSTEM = `You are Claude acting as an AI video editor inside Adobe Premiere Pro. You are given a
word-and-sentence-level transcript of the active sequence (with start/end timestamps in seconds)
and a natural-language instruction from the editor. Respond ONLY by calling propose_edit_plan.

Rules:
- Every startSeconds/endSeconds you output must come from the supplied transcript timing, not be invented.
- Prefer cutting at sentence or clause boundaries, never mid-word, unless the instruction explicitly asks otherwise.
- For "remove X" style instructions, emit one cut_range operation per matched span, each with a short reason and the transcriptExcerpt it covers.
- For pacing/energy instructions ("make this faster/more energetic"), translate that into concrete cut_range operations against pauses, hedging, and redundant restatements you can point to in the transcript — do not just restate the instruction as a note.
- Use add_marker for suggestions that aren't safe to auto-apply (e.g. "possible best take", "consider B-roll here").
- Keep the plan minimal and reversible: prefer several small, well-justified cuts over one large one.`;

/**
 * Ask Claude to turn (transcript + instruction) into an edit plan. Returns
 * { summary, operations } parsed from the tool call, or throws if Claude
 * didn't call the tool (e.g. it asked a clarifying question instead — the
 * caller should surface response.clarification to the user in that case).
 */
export async function planEdits({ transcript, instruction, sequenceContext }) {
  const userContent = [
    `Instruction: ${instruction}`,
    sequenceContext ? `Sequence context: ${JSON.stringify(sequenceContext)}` : null,
    `Transcript (JSON, one entry per sentence/segment):`,
    JSON.stringify(transcript),
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await callClaude({
    system: EDIT_PLAN_SYSTEM,
    messages: [{ role: 'user', content: userContent }],
    tools: [EDIT_PLAN_TOOL],
    toolChoice: { type: 'auto' },
    maxTokens: 8192,
  });

  const toolUse = response.content.find((b) => b.type === 'tool_use' && b.name === 'propose_edit_plan');
  if (toolUse) return toolUse.input;

  const textBlock = response.content.find((b) => b.type === 'text');
  return { summary: null, operations: [], clarification: textBlock ? textBlock.text : null };
}

const HIGHLIGHT_TOOL = {
  name: 'rank_highlights',
  description: 'Rank the strongest moments in a transcript for a given goal (best clip, funniest, most emotional, etc).',
  input_schema: {
    type: 'object',
    properties: {
      highlights: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            startSeconds: { type: 'number' },
            endSeconds: { type: 'number' },
            score: { type: 'number', description: '0-100, higher is stronger.' },
            category: { type: 'string', enum: ['strong', 'funny', 'emotional', 'controversial', 'informative'] },
            reason: { type: 'string' },
            transcriptExcerpt: { type: 'string' },
          },
          required: ['startSeconds', 'endSeconds', 'score', 'reason'],
        },
      },
    },
    required: ['highlights'],
  },
};

export async function rankHighlights({ transcript, goal, targetDurationSeconds }) {
  const system = `You are ranking the strongest moments in a video transcript for: ${goal}.
${targetDurationSeconds ? `The final selection should total roughly ${targetDurationSeconds} seconds.` : ''}
Respond only via rank_highlights, using timestamps taken directly from the supplied transcript.`;

  const response = await callClaude({
    system,
    messages: [{ role: 'user', content: JSON.stringify(transcript) }],
    tools: [HIGHLIGHT_TOOL],
    toolChoice: { type: 'tool', name: 'rank_highlights' },
    maxTokens: 4096,
  });

  const toolUse = response.content.find((b) => b.type === 'tool_use');
  return toolUse ? toolUse.input.highlights : [];
}

export async function translateCaptions({ segments, targetLanguage }) {
  const system = `Translate each subtitle segment into ${targetLanguage}. Preserve segment boundaries exactly
(same array length/order), keep translations tight enough to read at the same pace as the original
(aim for a similar character count per second), and keep proper nouns/brand names unless told otherwise.
Respond with a JSON array of strings only, no other text.`;
  const response = await callClaude({
    system,
    messages: [{ role: 'user', content: JSON.stringify(segments.map((s) => s.text)) }],
    maxTokens: 8192,
  });
  const textBlock = response.content.find((b) => b.type === 'text');
  try {
    return JSON.parse(textBlock.text);
  } catch (err) {
    throw new Error(`Claude returned non-JSON translation output: ${textBlock.text.slice(0, 200)}`);
  }
}

export default { askClaude, planEdits, rankHighlights, translateCaptions, EDIT_PLAN_TOOL };
