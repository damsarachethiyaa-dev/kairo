// Gemini provider for Kairo using the official @google/genai SDK.
// Supports streaming text, thinking summaries, multi-turn tool calling (including
// chart screenshots via inlineData), mid-chat model switching, stop/abort, and briefings.
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { shapeToJsonSchema } from './kairo-tools.mjs';

const LEVEL_MAP = {
  MINIMAL: ThinkingLevel.MINIMAL,
  LOW: ThinkingLevel.LOW,
  MEDIUM: ThinkingLevel.MEDIUM,
  HIGH: ThinkingLevel.HIGH,
  XHIGH: ThinkingLevel.XHIGH,
};

function toFunctionDeclarations(toolDefs) {
  return toolDefs.map(t => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: shapeToJsonSchema(t.shape),
  }));
}

// Build prior conversation turns so Gemini has context even when switching from Claude or restarting.
function buildInitialContents(historyMessages, userText, maxTurns = 24) {
  const contents = [];
  const prior = (historyMessages || []).slice(-maxTurns);
  for (const m of prior) {
    if (!m || !m.text?.trim()) continue;
    const role = m.role === 'user' ? 'user' : 'model';
    const text = role === 'model'
      ? m.text.replace(/\n?\s*`?Follow-?ups?:[^\n]*$/i, '').trim()
      : m.text.trim();
    if (!text) continue;
    if (contents.length && contents[contents.length - 1].role === role) {
      contents[contents.length - 1].parts.push({ text });
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }
  // Gemini expects conversation history to start with a user turn.
  while (contents.length && contents[0].role !== 'user') contents.shift();
  if (contents.length && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts.push({ text: userText });
  } else {
    contents.push({ role: 'user', parts: [{ text: userText }] });
  }
  return contents;
}

function isGeminiAuthError(err) {
  const msg = String(err?.message || err || '');
  return /API_KEY|API key|UNAUTHENTICATED|PERMISSION_DENIED|401|403|key not valid|missing.*key/i.test(msg);
}

function formatGeminiError(err) {
  const raw = String(err?.message || err || 'Gemini request failed');
  try {
    const j = JSON.parse(raw);
    if (j?.error?.message) return j.error.message;
  } catch {}
  return raw.split('\n')[0].slice(0, 320);
}

export async function runGeminiChat({
  spec,
  userText,
  history,
  msg,
  toolDefs,
  systemPrompt,
  apiKey,
  abortController,
  broadcast,
  short,
  maxTurns = 30,
}) {
  if (!apiKey) {
    msg.error = 'Gemini API key is not configured yet.';
    msg.authError = true;
    msg.authProvider = 'gemini';
    return;
  }

  const ai = new GoogleGenAI({ apiKey });
  const toolMap = new Map(toolDefs.map(t => [t.name, t]));
  const functionDeclarations = toFunctionDeclarations(toolDefs);
  const contents = buildInitialContents(history, userText);
  const lastBlock = () => msg.blocks[msg.blocks.length - 1];
  const thinkingLevel = LEVEL_MAP[spec.thinkingLevel] || ThinkingLevel.HIGH;

  for (let turn = 0; turn < maxTurns; turn++) {
    if (abortController.signal.aborted) {
      msg.error = 'Stopped';
      return;
    }

    const stream = await ai.models.generateContentStream({
      model: spec.model,
      contents,
      config: {
        systemInstruction: systemPrompt,
        tools: [{ functionDeclarations }],
        thinkingConfig: { includeThoughts: true, thinkingLevel },
        abortSignal: abortController.signal,
      },
    });

    // Preserve raw model parts (including thoughtSignature) for multi-turn tool calls.
    const modelParts = [];
    const fnCalls = [];
    let thinkStart = null;
    let inText = false;

    const closeThink = () => {
      if (!thinkStart) return;
      const elapsed = Date.now() - thinkStart;
      if (lastBlock()?.type === 'thinking') lastBlock().ms = (lastBlock().ms || 0) + elapsed;
      msg.thinkMs = (msg.thinkMs || 0) + elapsed;
      thinkStart = null;
      broadcast('chat', { type: 'thinking', id: msg.id, done: true, ms: lastBlock()?.type === 'thinking' ? lastBlock().ms : msg.thinkMs });
    };

    for await (const chunk of stream) {
      if (abortController.signal.aborted) break;
      const parts = chunk.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        modelParts.push(part);

        if (part.thought && part.text) {
          if (!thinkStart) {
            thinkStart = Date.now();
            msg.blocks.push({ type: 'thinking', text: '', ms: 0 });
            broadcast('chat', { type: 'thinking', id: msg.id, start: true });
          }
          msg.thinking += part.text;
          if (lastBlock()?.type === 'thinking') lastBlock().text += part.text;
          broadcast('chat', { type: 'thinking', id: msg.id, text: part.text });
          continue;
        }

        if (part.text) {
          closeThink();
          if (!inText && msg.text && !msg.text.endsWith('\n')) {
            msg.text += '\n\n';
            broadcast('chat', { type: 'delta', id: msg.id, text: '\n\n' });
          }
          inText = true;
          msg.text += part.text;
          if (lastBlock()?.type !== 'text') msg.blocks.push({ type: 'text', text: '' });
          lastBlock().text += part.text;
          broadcast('chat', { type: 'delta', id: msg.id, text: part.text });
          continue;
        }

        if (part.functionCall) {
          closeThink();
          inText = false;
          fnCalls.push(part.functionCall);
        }
      }
    }

    closeThink();

    if (abortController.signal.aborted) {
      msg.error = 'Stopped';
      return;
    }

    if (modelParts.length) contents.push({ role: 'model', parts: modelParts });
    msg.turns = turn + 1;

    if (!fnCalls.length) return;

    // Execute every tool call and return native Gemini FunctionResponse parts.
    const responseParts = [];
    for (let i = 0; i < fnCalls.length; i++) {
      if (abortController.signal.aborted) {
        msg.error = 'Stopped';
        return;
      }
      const fc = fnCalls[i];
      const name = fc.name;
      const args = fc.args && typeof fc.args === 'object' ? fc.args : {};
      const toolId = fc.id || `g_${turn}_${i}_${Date.now().toString(36)}`;
      const tRec = { id: toolId, name, input: args, status: 'running', started: Date.now() };
      msg.tools.push(tRec);
      msg.blocks.push({ type: 'tool', id: toolId });
      broadcast('chat', { type: 'tool', id: msg.id, tool: tRec });

      const def = toolMap.get(name);
      try {
        if (!def) throw new Error(`Unknown tool: ${name}`);
        const res = await def.handler(args);
        const content = Array.isArray(res?.content) ? res.content : [{ type: 'text', text: String(res ?? '') }];
        const texts = content.filter(c => c.type === 'text').map(c => c.text);
        const images = content.filter(c => c.type === 'image');

        tRec.status = 'done';
        tRec.ms = Date.now() - tRec.started;
        tRec.result = content.map(x => (x.type === 'text' ? short(x.text) : x.type === 'image' ? '[chart screenshot]' : '')).join(' ');
        broadcast('chat', { type: 'tool', id: msg.id, tool: tRec });

        const fnResp = {
          ...(fc.id ? { id: fc.id } : {}),
          name,
          response: { output: texts.join('\n') || (images.length ? 'Chart screenshot attached.' : 'OK') },
        };
        if (images.length) {
          fnResp.parts = images.map(img => ({
            inlineData: { mimeType: img.mimeType || 'image/png', data: img.data },
          }));
        }
        responseParts.push({ functionResponse: fnResp });
      } catch (e) {
        const errText = String(e?.message || e);
        tRec.status = 'error';
        tRec.ms = Date.now() - tRec.started;
        tRec.result = short(errText);
        broadcast('chat', { type: 'tool', id: msg.id, tool: tRec });
        responseParts.push({
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name,
            response: { error: errText },
          },
        });
      }
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  if (!msg.text) msg.error = `Reached max tool steps (${maxTurns})`;
}

export async function runGeminiBrief({ spec, prompt, toolDefs, readOnlyNames, systemPrompt, apiKey, maxTurns = 20 }) {
  if (!apiKey) throw new Error('Gemini API key is not configured. Open Chat → Keys to add it.');
  const ai = new GoogleGenAI({ apiKey });
  const allowed = toolDefs.filter(t => readOnlyNames.includes(t.name));
  const toolMap = new Map(allowed.map(t => [t.name, t]));
  const functionDeclarations = toFunctionDeclarations(allowed);
  const contents = [{ role: 'user', parts: [{ text: prompt }] }];
  let out = '';

  for (let turn = 0; turn < maxTurns; turn++) {
    const res = await ai.models.generateContent({
      model: spec.model,
      contents,
      config: {
        systemInstruction: systemPrompt,
        tools: [{ functionDeclarations }],
        thinkingConfig: { includeThoughts: false, thinkingLevel: LEVEL_MAP[spec.thinkingLevel] || ThinkingLevel.HIGH },
      },
    });

    const parts = res.candidates?.[0]?.content?.parts || [];
    if (parts.length) contents.push({ role: 'model', parts });
    const fnCalls = parts.filter(p => p.functionCall).map(p => p.functionCall);
    const texts = parts.filter(p => !p.thought && p.text).map(p => p.text).join('');
    if (texts) out = texts;
    if (!fnCalls.length) break;

    const responseParts = [];
    for (const fc of fnCalls) {
      const def = toolMap.get(fc.name);
      try {
        if (!def) throw new Error('Tool not allowed in read-only briefing');
        const r = await def.handler(fc.args && typeof fc.args === 'object' ? fc.args : {});
        const text = (r?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
        responseParts.push({ functionResponse: { ...(fc.id ? { id: fc.id } : {}), name: fc.name, response: { output: text || 'OK' } } });
      } catch (e) {
        responseParts.push({ functionResponse: { ...(fc.id ? { id: fc.id } : {}), name: fc.name, response: { error: String(e?.message || e) } } });
      }
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return out;
}

export { isGeminiAuthError, formatGeminiError };
