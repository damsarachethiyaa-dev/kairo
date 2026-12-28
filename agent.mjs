// Kairo chat agent: supports both Gemini (@google/genai) and Claude (Claude Agent SDK)
// with the exact same chart, analysis, desk, backtest, indicator, and paper-trading tools.
import fs from 'node:fs';
import path from 'node:path';
import { marketOf } from './public/lib/analysis.js';
import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import {
  MODEL_CATALOG,
  READ_ONLY_TOOL_NAMES,
  buildSystemPrompt,
  createKairoToolDefs,
  getModelSpec,
} from './kairo-tools.mjs';
import {
  formatGeminiError,
  isGeminiAuthError,
  runGeminiBrief,
  runGeminiChat,
} from './gemini-agent.mjs';

// One write at a time and always complete: two quick saves can never mix, and a crash never leaves half a file.
function writeJsonAtomic(file, data, indent = 0) {
  const tmp = file + '.tmp', body = JSON.stringify(data, null, indent);
  for (let i = 0; i < 4; i++) { try { fs.writeFileSync(tmp, body); fs.renameSync(tmp, file); return true; } catch {} } // Windows may hold the file for a moment
  try { fs.writeFileSync(file, body); return true; } catch { return false; }
}
// What went wrong, in words that say what to do next.
export function plainError(raw) {
  const s = String(raw || '').replace(/^Claude Code returned an error result:\s*/i, '').split('\n')[0].trim();
  const lim = s.match(/(5-hour|weekly|usage|session)[^.]*limit.*?(?:resets?\s+(.+))?$/i);
  if (lim) return `Claude's ${/week/i.test(s) ? 'weekly' : '5-hour'} limit is used up.${lim[2] ? ` It opens again ${lim[2].replace(/\s*\([^)]*\)\s*$/, '')}.` : ''} You can pick a Gemini model until then.`;
  if (/overloaded|529|503|UNAVAILABLE/i.test(s)) return 'The AI is very busy right now. Try again in a minute.';
  if (/ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED|fetch failed|network/i.test(s)) return 'No connection to the AI. Check the internet and try again.';
  if (/429|RESOURCE_EXHAUSTED|rate.?limit/i.test(s)) return 'Too many questions in a short time. Wait a minute and try again.';
  return s || 'The answer failed.';
}

export function createAgent({ dataDir, runCmd, broadcast, getState }) {
  // Conversations live in data/chats/<id>.json; data/chat.json remembers the open one and the model.
  const CHAT_FILE = path.join(dataDir, 'chat.json');
  const CHATS = path.join(dataDir, 'chats');
  fs.mkdirSync(CHATS, { recursive: true });
  const SECRETS = path.join(dataDir, 'secrets.json');
  const newChat = () => ({ id: 'c' + Date.now().toString(36), title: 'New chat', created: Date.now(), updated: Date.now(), sessionId: null, messages: [] });
  let meta = { current: null, model: 'opus', effort: {} };
  try { meta = { ...meta, ...JSON.parse(fs.readFileSync(CHAT_FILE, 'utf8')) }; } catch {}
  let chat;
  if (meta.messages) { // migrate the old single-chat file
    chat = { ...newChat(), sessionId: meta.sessionId, messages: meta.messages, title: (meta.messages.find(m => m.role === 'user')?.text || 'Chat').slice(0, 60) };
    meta = { current: chat.id, model: meta.model || 'default' };
  } else {
    try { chat = JSON.parse(fs.readFileSync(path.join(CHATS, meta.current + '.json'), 'utf8')); } catch { chat = newChat(); }
  }
  const bindModel = c => {
    Object.defineProperty(c, 'model', { get: () => meta.model, set: v => { meta.model = v; }, enumerable: false, configurable: true });
    return c;
  };
  meta.effort ||= {}; if (!(meta.model in MODEL_CATALOG) || meta.model === 'default') meta.model = 'opus';
  bindModel(chat);
  // an answer that was cut off because Kairo closed says so, instead of looking empty
  const mend = c => { for (const m of c.messages) if (m.role === 'assistant' && !m.error && m.ms == null && !runs.has(c.id)) { m.error = 'Kairo closed before this answer was finished.'; m.ms = 0; for (const t of m.tools || []) if (t.status === 'running') t.status = 'error'; } return c; };

  const writeChat = (c, touch = true) => { if (c.gone) return; if (touch) c.updated = Date.now(); if (c.messages.length) writeJsonAtomic(path.join(CHATS, c.id + '.json'), c, 1); };
  const saveMeta = () => { meta.current = chat.id; writeJsonAtomic(CHAT_FILE, meta); };
  const saveChat = () => { writeChat(chat); saveMeta(); };
  const opened = new Map(); // chats left while still answering
  const runs = new Map(); // chat id -> the answer being written there: each chat works by itself
  mend(chat); saveMeta();

  const toolDefs = createKairoToolDefs({ runCmd, getState });
  const mcpTools = toolDefs.map(d => tool(d.name, d.description, d.shape, d.handler));
  const newServer = () => createSdkMcpServer({ name: 'kairo', version: '2.3.0', tools: mcpTools }); // one per answer: a server can only serve one at a time
  const WEB = ['WebSearch', 'WebFetch'];
  const allowed = mcpTools.map(t => 'mcp__kairo__' + t.name);
  const READ_ONLY_MCP = READ_ONLY_TOOL_NAMES.map(n => 'mcp__kairo__' + n);

  function readSecrets() {
    try { return JSON.parse(fs.readFileSync(SECRETS, 'utf8')); } catch { return {}; }
  }
  const getGeminiKey = sec => (sec.geminiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  const short = (v, n = 600) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    return s.length > n ? s.slice(0, n) + '…' : s;
  };

  function status() {
    const sec = readSecrets();
    return {
      model: meta.model,
      effort: meta.effort,
      providers: {
        gemini: { configured: !!getGeminiKey(sec), hasApiKey: !!sec.geminiApiKey, envKey: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) },
        claude: { configured: !!(sec.oauthToken || sec.apiKey || process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN), hasToken: !!sec.oauthToken, hasApiKey: !!sec.apiKey },
      },
    };
  }

  // Think as hard as the question deserves: quick facts fast, trade decisions carefully, research deepest.
  function effortFor(t, spec) {
    const own = meta.effort[spec.id]; if (own && own !== 'auto') return own; // chosen in the model menu
    if (!/opus/.test(spec.model)) return spec.effort || 'high';
    if (/research|backtest|strateg|full (top|read|anal)|deep|compare|prove|test /i.test(t)) return 'xhigh';
    if (t.length < 60 && !/analy|trade|setup|plan|should|buy|sell|entry|long|short|read|why|draw|level|news/i.test(t)) return 'low';
    return 'medium'; // everyday chart questions: the measuring is done by market_read, so answers can be quick
  }
  // What was said while another AI was answering, so changing the model never loses the conversation.
  function missed(c) {
    const from = c.sessionId ? c.claudeSeen ?? c.messages.length : 0;
    const rows = c.messages.slice(from).filter(m => m.text?.trim()).slice(-16).map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.replace(/\n?\s*`?Follow-?ups?:[^\n]*$/i, '').trim().slice(0, 1800)}`);
    return rows.length ? `<earlier_conversation>\n${rows.join('\n\n')}\n</earlier_conversation>\n\n` : '';
  }
  async function send(userText) {
    const chat = current(); // this answer belongs to this chat, even if another one is opened meanwhile
    if (runs.has(chat.id)) throw new Error('Still answering the previous message');
    const spec = getModelSpec(chat.model);
    const effort = spec.provider === 'gemini' ? (meta.effort[spec.id] && meta.effort[spec.id] !== 'auto' ? meta.effort[spec.id] : spec.thinkingLevel.toLowerCase()) : effortFor(userText, spec);
    const before = missed(chat);
    const priorMessages = chat.messages.slice(-24);
    const user = { role: 'user', text: userText, at: Date.now() };
    const msg = {
      role: 'assistant',
      text: '',
      thinking: '',
      tools: [],
      blocks: [],
      at: Date.now(),
      id: 'm' + Date.now(),
      model: spec.id,
      modelLabel: spec.shortLabel,
      provider: spec.provider,
      effort,
    };
    const lastBlock = () => msg.blocks[msg.blocks.length - 1];
    if (!chat.messages.length || chat.title === 'New chat') chat.title = userText.replace(/\s+/g, ' ').slice(0, 60);
    chat.messages.push(user, msg);
    writeChat(chat); saveMeta();
    const abortController = new AbortController();
    runs.set(chat.id, { abortController, msg });
    broadcast('chat', { type: 'start', chat: chat.id, title: chat.title, user, msg });
    const keep = setInterval(() => writeChat(chat), 4000); // a long answer survives a crash
    const sec = readSecrets();
    const t0 = Date.now();
    let thinkStart = null;
    // Stop means now: do not wait for the AI program to close itself
    let shut = () => {};
    const halted = new Promise((_, no) => abortController.signal.addEventListener('abort', () => { shut(); no(new Error('Stopped')); }, { once: true }));
    halted.catch(() => {});
    const orStop = p => { p.catch(() => {}); return Promise.race([p, halted]); };
    const say = (ch, d) => { if (!abortController.signal.aborted) broadcast(ch, d); };

    try {
      if (spec.provider === 'gemini') {
        await orStop(runGeminiChat({
          spec: { ...spec, thinkingLevel: effort.toUpperCase() },
          userText,
          history: priorMessages,
          msg,
          toolDefs,
          systemPrompt: buildSystemPrompt({ getState, assistantName: spec.label, hasWeb: false }),
          apiKey: getGeminiKey(sec),
          abortController,
          broadcast: say,
          short,
        }));
      } else {
        const env = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'kairo/2.3' };
        if (sec.oauthToken) env.CLAUDE_CODE_OAUTH_TOKEN = sec.oauthToken;
        if (sec.apiKey) env.ANTHROPIC_API_KEY = sec.apiKey;
        const ask = (resume, prompt) => query({
          prompt,
          options: {
            systemPrompt: buildSystemPrompt({ getState, assistantName: 'Claude', hasWeb: true }),
            tools: WEB,
            settingSources: [],
            mcpServers: { kairo: newServer() },
            allowedTools: [...allowed, ...WEB],
            canUseTool: async (name, input) => (allowed.includes(name) || WEB.includes(name) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Not available in Kairo' }),
            includePartialMessages: true,
            resume,
            model: spec.model,
            effort,
            thinking: { type: 'adaptive', display: 'summarized' },
            cwd: dataDir,
            abortController,
            env,
            maxTurns: 60,
          },
        });
        const read = async q => { shut = () => { try { q.close(); } catch {} }; for await (const m of q) {
          if (abortController.signal.aborted) return;
          if (m.type === 'system' && m.subtype === 'init') chat.sessionId = m.session_id;
          if (m.type === 'stream_event') {
            const ev = m.event;
            if (ev.type === 'content_block_start' && ev.content_block?.type === 'thinking') { thinkStart = Date.now(); msg.blocks.push({ type: 'thinking', text: '', ms: 0 }); broadcast('chat', { type: 'thinking', id: msg.id, start: true }); }
            if (ev.type === 'content_block_delta' && ev.delta?.type === 'thinking_delta') { msg.thinking += ev.delta.thinking; if (lastBlock()?.type === 'thinking') lastBlock().text += ev.delta.thinking; broadcast('chat', { type: 'thinking', id: msg.id, text: ev.delta.thinking }); }
            if (ev.type === 'content_block_stop' && thinkStart) { if (lastBlock()?.type === 'thinking') lastBlock().ms = Date.now() - thinkStart; msg.thinkMs = (msg.thinkMs || 0) + (Date.now() - thinkStart); thinkStart = null; broadcast('chat', { type: 'thinking', id: msg.id, done: true, ms: lastBlock()?.ms ?? msg.thinkMs }); }
            if (ev.type === 'content_block_start' && ev.content_block?.type === 'text' && msg.text && !msg.text.endsWith('\n')) { msg.text += '\n\n'; broadcast('chat', { type: 'delta', id: msg.id, text: '\n\n' }); }
            if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { msg.text += ev.delta.text; if (lastBlock()?.type !== 'text') msg.blocks.push({ type: 'text', text: '' }); lastBlock().text += ev.delta.text; broadcast('chat', { type: 'delta', id: msg.id, text: ev.delta.text }); }
          }
          if (m.type === 'assistant') {
            for (const b of m.message.content) if (b.type === 'tool_use') {
              const t = { id: b.id, name: b.name.replace('mcp__kairo__', ''), input: b.input, status: 'running', started: Date.now() };
              msg.tools.push(t); msg.blocks.push({ type: 'tool', id: t.id }); broadcast('chat', { type: 'tool', id: msg.id, tool: t });
            }
          }
          if (m.type === 'user' && Array.isArray(m.message?.content)) {
            for (const b of m.message.content) if (b.type === 'tool_result') {
              const t = msg.tools.find(x => x.id === b.tool_use_id); if (!t) continue;
              t.status = b.is_error ? 'error' : 'done'; t.ms = Date.now() - t.started;
              const c = Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content ?? '') }];
              t.result = c.map(x => x.type === 'text' ? short(x.text) : x.type === 'image' ? '[chart screenshot]' : '').join(' ');
              broadcast('chat', { type: 'tool', id: msg.id, tool: t });
            }
          }
          if (m.type === 'result') {
            chat.sessionId = m.session_id;
            if (m.is_error) msg.error = m.result || (m.errors || []).join('; ') || m.subtype;
            msg.cost = m.total_cost_usd; msg.turns = m.num_turns;
          }
        } };
        const lost = s => /No conversation found|session.*not found/i.test(String(s || ''));
        try {
          await orStop(read(ask(chat.sessionId || undefined, before + userText)));
          if (lost(msg.error)) throw new Error(msg.error);
        } catch (e) { // the saved session is gone: start a new one and hand it the conversation
          if (!lost(e.message) || msg.text || abortController.signal.aborted) throw e;
          delete msg.error; chat.sessionId = null; chat.messages.splice(-2); const all = missed(chat); chat.messages.push(user, msg);
          await orStop(read(ask(undefined, all + userText)));
        }
        if (msg.error) msg.error = plainError(msg.error);
      }
    } catch (e) {
      if (abortController.signal.aborted) {
        msg.error = 'Stopped';
      } else if (spec.provider === 'gemini') {
        msg.error = plainError(formatGeminiError(e));
        if (isGeminiAuthError(e)) { msg.authError = true; msg.authProvider = 'gemini'; }
      } else {
        msg.error = plainError(e.message || e);
        if (/authenticat|log ?in|sign in|OAuth|401/i.test(String(e.message || e))) { msg.authError = true; msg.authProvider = 'claude'; }
      }
    } finally {
      clearInterval(keep);
      msg.ms = Date.now() - t0;
      if (abortController.signal.aborted) msg.error = 'Stopped';
      for (const t of msg.tools) if (t.status === 'running') { t.status = 'error'; t.ms = Date.now() - (t.started || t0); }
      if (spec.provider !== 'gemini' && chat.sessionId) chat.claudeSeen = chat.messages.length - (msg.error ? 2 : 0); // a cut-off answer is told again next time
      runs.delete(chat.id);
      writeChat(chat);
      broadcast('chat', { type: 'end', chat: chat.id, msg });
    }
    return msg;
  }

  // ---------- second opinion on a live alert: Claude, no tools, only the measured facts ----------
  async function review(facts) {
    let spec = getModelSpec(chat.model); if (spec.provider === 'gemini') spec = getModelSpec('opus');
    const sec = readSecrets(), env = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'kairo/2.3' };
    if (sec.oauthToken) env.CLAUDE_CODE_OAUTH_TOKEN = sec.oauthToken;
    if (sec.apiKey) env.ANTHROPIC_API_KEY = sec.apiKey;
    const abortController = new AbortController(), timer = setTimeout(() => abortController.abort(), 90000);
    let out = '';
    try {
      for await (const m of query({
        prompt: 'A rule-based day-trading signal just fired. Give your second opinion.\n' + JSON.stringify(facts),
        options: {
          systemPrompt: 'You review forex and gold day-trading signals. Use only the facts given; never invent prices, news or patterns. You cannot predict the market and must not promise anything. Weigh: trend on higher timeframes against the direction, room left in the day range, spread against the stop size, nearby high-impact news, levels in the way, and how this setup did before. Answer with ONLY a JSON object: {"verdict":"take"|"caution"|"skip","reason":"at most 25 plain words naming the strongest fact"}',
          tools: [], settingSources: [], maxTurns: 1, model: spec.model, effort: 'medium', thinking: { type: 'adaptive' }, cwd: dataDir, abortController, env,
        },
      })) if (m.type === 'result') { if (m.is_error) throw new Error(m.result || m.subtype); out = m.result || ''; }
    } finally { clearTimeout(timer); }
    const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1) || 'null');
    if (!['take', 'caution', 'skip'].includes(j?.verdict)) throw new Error('Claude gave no clear verdict');
    return { verdict: j.verdict, reason: String(j.reason || '').slice(0, 240), model: spec.shortLabel };
  }

  // ---------- auto briefing: a separate, read-only run that produces an Idea card ----------
  let briefing = null;
  async function brief(reason = 'manual') {
    if (briefing) return { busy: true };
    const spec = getModelSpec(chat.model);
    const symbol = getState().symbol, mk = marketOf(symbol);
    briefing = { started: Date.now(), reason, model: spec.id };
    broadcast('briefing', { status: 'running', reason, model: spec.shortLabel });
    const prompt = `Auto briefing (${reason}). Build a concise ${mk.name} (${mk.label}) day-trading DECISION for the next few hours. Start with market_read (tested levels, odds and how such plans did), then confluence_score, trading_conditions, news_headlines, economic_calendar, multi_timeframe (1d,4h,1h,15m), session_levels, track_record (how your last ideas turned out) and the playbook. Then decide the single most useful idea right now (or "stand aside").
Write for a student who reads this in five seconds: plain words, no jargon chains, no repeated facts. Reply with 2-3 short lines for the user, then on the last line ONLY a JSON object between <idea> and </idea> with keys:
{"title": plain headline of at most 9 words, "verdict": "trade-ready"|"wait"|"stand-aside", "bias": "bullish"|"bearish"|"neutral", "window": only the time range in Sri Lanka time like "20:15-22:00", "setup": what must happen first (max 18 words), "entry": number|null, "stop": number|null, "targets": [numbers], "invalidation": max 12 words, "news": key event or null, "confidence": 1-5, "playbookMatch": strategy name or null, "summary": one or two short sentences, max 30 words, the reason only (levels go in their own fields)}.`;
    let out = '';
    const sec = readSecrets();
    // The briefing keeps reading its own market even if the user opens another chart meanwhile.
    const pinState = () => ({ ...getState(), symbol, tf: getState().symbol === symbol ? getState().tf : '15m' });
    const NEEDS = new Set(['confluence', 'conditions', 'news', 'sessionLevels', 'fetch', 'analyzeTf', 'read']);
    const pinRun = async (cmd, a = {}) => {
      if (cmd === 'state') { const c = (await runCmd('fetch', { symbol, tf: '5m', n: 1, limit: 5 })).at(-1); return { symbol, market_name: `${mk.name} (${mk.label})`, price: c?.close, lastBar: c }; }
      if (cmd === 'analyze' || cmd === 'smcData') return runCmd('analyzeTf', { symbol, tf: pinState().tf });
      if (cmd === 'candles') return runCmd('fetch', { symbol, tf: pinState().tf, n: a.n || 150, limit: Math.max(a.n || 150, 200) });
      return runCmd(cmd, NEEDS.has(cmd) ? { ...a, symbol: a.symbol || symbol } : a);
    };
    const briefDefs = createKairoToolDefs({ runCmd: pinRun, getState: pinState }).filter(t => READ_ONLY_TOOL_NAMES.includes(t.name));
    try {
      if (spec.provider === 'gemini') {
        out = await runGeminiBrief({
          spec,
          prompt,
          toolDefs: briefDefs,
          readOnlyNames: READ_ONLY_TOOL_NAMES,
          systemPrompt: buildSystemPrompt({ getState: pinState, assistantName: spec.label, hasWeb: false }),
          apiKey: getGeminiKey(sec),
        });
      } else {
        const env = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'kairo/2.3' };
        if (sec.oauthToken) env.CLAUDE_CODE_OAUTH_TOKEN = sec.oauthToken;
        if (sec.apiKey) env.ANTHROPIC_API_KEY = sec.apiKey;
        for await (const m of query({
          prompt,
          options: {
            systemPrompt: buildSystemPrompt({ getState: pinState, assistantName: 'Claude', hasWeb: false }),
            tools: [],
            settingSources: [],
            mcpServers: { kairo: createSdkMcpServer({ name: 'kairo', version: '2.3.0', tools: briefDefs.map(d => tool(d.name, d.description, d.shape, d.handler)) }) },
            allowedTools: READ_ONLY_MCP,
            canUseTool: async (n, i) => (READ_ONLY_MCP.includes(n) ? { behavior: 'allow', updatedInput: i } : { behavior: 'deny', message: 'read-only briefing' }),
            model: spec.model,
            effort: spec.effort || 'high',
            thinking: { type: 'adaptive' },
            cwd: dataDir,
            env,
            maxTurns: 30,
          },
        })) {
          if (m.type === 'result') out = m.result || '';
        }
      }
      const j = out.match(/<idea>([\s\S]*?)<\/idea>/);
      let idea = null;
      if (j) { try { idea = JSON.parse(j[1].replace(/^\s*```(?:json)?|```\s*$/g, '')); } catch {} }
      if (idea) { // never store levels that contradict each other
        const n = v => (Number.isFinite(+v) && +v > 0 && v != null ? +v : null);
        idea.entry = n(idea.entry); idea.stop = n(idea.stop); idea.targets = (Array.isArray(idea.targets) ? idea.targets : []).map(n).filter(v => v != null);
        if (idea.entry != null && idea.stop != null) { const up = idea.stop < idea.entry; idea.targets = idea.targets.filter(v => (up ? v > idea.entry : v < idea.entry)); }
        if (idea.verdict === 'trade-ready' && (idea.entry == null || idea.stop == null || idea.entry === idea.stop || !idea.targets.length)) idea.verdict = 'wait';
      }
      const res = { symbol, reason, by: spec.shortLabel, text: out.replace(/<idea>[\s\S]*?<\/idea>/, '').trim(), ...(idea || { title: 'Briefing', verdict: 'wait', summary: out.slice(0, 400) }) };
      return res;
    } finally {
      briefing = null;
      broadcast('briefing', { status: 'idle' });
    }
  }

  const current = () => chat;
  const queue = []; let waking = false;
  async function wake(textMsg) {
    queue.push(textMsg); if (waking) return; waking = true;
    while (queue.length) {
      if (runs.has(chat.id)) { await new Promise(r => setTimeout(r, 1000)); continue; }
      try { await send(queue.shift()); } catch {}
    }
    waking = false;
  }
  // real use, counted from the saved answers
  function usage() {
    const day = new Date(); day.setHours(0, 0, 0, 0); const week = day.getTime() - 6 * 86400000, by = {};
    const out = { today: 0, week: 0, stepsWeek: 0, msWeek: 0, models: [] };
    for (const f of fs.readdirSync(CHATS)) if (f.endsWith('.json')) try {
      for (const m of JSON.parse(fs.readFileSync(path.join(CHATS, f), 'utf8')).messages) {
        if (m.role !== 'assistant' || !(m.at >= week) || !m.text) continue;
        out.week++; if (m.at >= day.getTime()) out.today++; out.stepsWeek += (m.tools || []).length; out.msWeek += m.ms || 0;
        const k = m.modelLabel || 'Claude'; by[k] = (by[k] || 0) + 1;
      }
    } catch {}
    out.models = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
    return out;
  }

  return {
    review,
    send,
    wake,
    brief,
    briefingBusy: () => !!briefing,
    usage,
    models: () => Object.values(MODEL_CATALOG).filter(m => !m.hidden),
    status,
    stop() { runs.get(chat.id)?.abortController.abort(); return { ok: true }; },
    history() { const r = runs.get(chat.id); return { id: chat.id, title: chat.title, messages: chat.messages.slice(-200), model: chat.model, effort: meta.effort, busy: !!r, live: r ? r.msg : null }; },
    reset() { if (chat.messages.length) { const old = chat; if (runs.has(old.id)) opened.set(old.id, old); else writeChat(old, false); chat = bindModel(newChat()); } saveMeta(); broadcast('chat', { type: 'reset', chat: chat.id }); return { ok: true, id: chat.id }; },
    list() {
      const out = [];
      for (const f of fs.readdirSync(CHATS)) {
        if (!f.endsWith('.json')) continue;
        try {
          const c = JSON.parse(fs.readFileSync(path.join(CHATS, f), 'utf8'));
          out.push({ id: c.id, title: c.title, updated: c.updated, count: c.messages.length, pinned: !!c.pinned, current: c.id === chat.id, busy: runs.has(c.id) });
        } catch {}
      }
      return out.sort((a, b) => (b.pinned - a.pinned) || b.updated - a.updated);
    },
    open(id) {
      if (id === chat.id) { broadcast('chat', { type: 'switch' }); return { ok: true }; }
      const live = opened.get(id); // still answering: keep using the same copy
      if (runs.has(chat.id)) opened.set(chat.id, chat); else opened.delete(chat.id);
      chat = live && runs.has(id) ? live : bindModel(mend(JSON.parse(fs.readFileSync(path.join(CHATS, path.basename(id) + '.json'), 'utf8'))));
      saveMeta();
      broadcast('chat', { type: 'switch' });
      return { ok: true };
    },
    rename(id, title) {
      const f = path.join(CHATS, path.basename(id) + '.json');
      const c = id === chat.id ? chat : (runs.has(id) && opened.get(id)) || JSON.parse(fs.readFileSync(f, 'utf8'));
      c.title = String(title).slice(0, 80);
      if (c === chat) { writeChat(c, false); saveMeta(); } else writeJsonAtomic(f, c, 1);
      return { ok: true };
    },
    pin(id) {
      const f = path.join(CHATS, path.basename(id) + '.json');
      const c = id === chat.id ? chat : (runs.has(id) && opened.get(id)) || JSON.parse(fs.readFileSync(f, 'utf8'));
      c.pinned = !c.pinned;
      if (c === chat) writeChat(c, false); else writeJsonAtomic(f, c, 1);
      return { ok: true };
    },
    remove(id) {
      const c = id === chat.id ? chat : opened.get(id); if (c) c.gone = true; runs.get(id)?.abortController.abort();
      try { fs.unlinkSync(path.join(CHATS, path.basename(id) + '.json')); } catch {}
      if (id === chat.id) { chat = bindModel(newChat()); saveMeta(); broadcast('chat', { type: 'reset', chat: chat.id }); }
      return { ok: true };
    },
    setModel(m, effort) {
      if (m in MODEL_CATALOG) meta.model = m;
      if (effort && ['auto', ...(getModelSpec(meta.model).levels || [])].includes(effort)) meta.effort[meta.model] = effort;
      saveMeta();
      return { model: meta.model, effort: meta.effort, spec: getModelSpec(meta.model) };
    },
    setSecrets(s) {
      const cur = readSecrets();
      for (const k of ['oauthToken', 'apiKey', 'geminiApiKey']) {
        if (k in s) {
          if (s[k]) cur[k] = String(s[k]).trim();
          else delete cur[k];
        }
      }
      writeJsonAtomic(SECRETS, cur);
      return { ok: true, has: Object.keys(cur) };
    },
  };
}
