// How Kairo reaches Claude.
// Run from the code, it uses the Claude program that npm installed and this computer's own sign-in.
// The installed app carries no Claude program: it uses the Claude Code on the computer with your own API key,
// because Anthropic does not let downloadable apps offer a claude.ai sign-in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUNDLED = fileURLToPath(new URL('./node_modules/@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe', import.meta.url));

// undefined: let the SDK use its own. A path: use that one. null: there is none.
export function findClaude({ env = process.env, bundled = BUNDLED, exists = fs.existsSync } = {}) {
  if (process.platform !== 'win32' || exists(bundled)) return undefined;
  const npm = env.APPDATA && path.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code');
  const places = [
    env.KAIRO_CLAUDE_PATH,
    env.USERPROFILE && path.join(env.USERPROFILE, '.local', 'bin', 'claude.exe'),
    npm && path.join(npm, 'bin', 'claude.exe'),
    npm && path.join(npm, 'cli.js'),
    ...String(env.PATH || env.Path || '').split(';').filter(Boolean).map(d => path.join(d, 'claude.exe')),
  ];
  return places.find(p => p && exists(p)) || null;
}

const needs = message => Object.assign(new Error(message), { auth: true });

export function claudeAccess(secrets, { installed = !!process.env.KAIRO_INSTALLED, env = process.env, find = findClaude } = {}) {
  const out = { ...env, CLAUDE_AGENT_SDK_CLIENT_APP: 'kairo/3' };
  if (secrets.apiKey) out.ANTHROPIC_API_KEY = secrets.apiKey;
  if (!installed) { if (secrets.oauthToken) out.CLAUDE_CODE_OAUTH_TOKEN = secrets.oauthToken; }
  else {
    delete out.CLAUDE_CODE_OAUTH_TOKEN;
    if (!out.ANTHROPIC_API_KEY && !out.CLAUDE_CODE_USE_BEDROCK && !out.CLAUDE_CODE_USE_VERTEX) throw needs('Claude needs your Anthropic API key. Open Keys (the key button) and paste it, or pick a Gemini model.');
  }
  const exe = find({ env });
  if (exe === null) throw needs('Claude needs Claude Code on this computer. Install it from claude.com/claude-code, then send your message again.');
  return { env: out, ...(exe && { pathToClaudeCodeExecutable: exe }) };
}
