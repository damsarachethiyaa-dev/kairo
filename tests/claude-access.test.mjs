import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { findClaude, claudeAccess } from '../claude-access.mjs';

const env = { USERPROFILE: 'C:\\Users\\a', APPDATA: 'C:\\Users\\a\\AppData\\Roaming', PATH: 'C:\\tools;C:\\bin' };
const only = (...files) => f => files.includes(f);

test('a copy with its own Claude program keeps using it', () => {
  assert.equal(findClaude({ env, bundled: 'B', exists: only('B') }), undefined);
});
test('without one, the Claude Code installed on the computer is used', () => {
  const own = path.join(env.USERPROFILE, '.local', 'bin', 'claude.exe');
  assert.equal(findClaude({ env, bundled: 'B', exists: only(own) }), own);
  const onPath = path.join('C:\\bin', 'claude.exe');
  assert.equal(findClaude({ env, bundled: 'B', exists: only(onPath) }), onPath);
  assert.equal(findClaude({ env, bundled: 'B', exists: only() }), null);
});
test('the installed app asks for an API key and never passes a claude.ai sign-in', () => {
  const sec = { oauthToken: 'tok' };
  assert.throws(() => claudeAccess(sec, { installed: true, env: { ...env, CLAUDE_CODE_OAUTH_TOKEN: 'x' }, find: () => 'C' }), e => e.auth === true && /API key/.test(e.message));
  const a = claudeAccess({ ...sec, apiKey: 'sk-ant-api-1' }, { installed: true, env: { ...env, CLAUDE_CODE_OAUTH_TOKEN: 'x' }, find: () => 'C' });
  assert.equal(a.env.ANTHROPIC_API_KEY, 'sk-ant-api-1');
  assert.equal(a.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(a.pathToClaudeCodeExecutable, 'C');
});
test('run from the code, the sign-in on your own computer still works', () => {
  const a = claudeAccess({ oauthToken: 'tok' }, { installed: false, env, find: () => undefined });
  assert.equal(a.env.CLAUDE_CODE_OAUTH_TOKEN, 'tok');
  assert.equal('pathToClaudeCodeExecutable' in a, false);
});
test('a missing Claude Code is said plainly', () => {
  assert.throws(() => claudeAccess({ apiKey: 'sk-ant-api-1' }, { installed: true, env, find: () => null }), e => e.auth === true && /Claude Code/.test(e.message));
});
