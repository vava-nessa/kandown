/**
 * @file Tests for the progress lines of a run (t128)
 * @description Messages and steps in plain words, and no secret in any line.
 */

import { describe, expect, it } from 'vitest';
import { buildPrompt } from '../ki/run';
import { describeTool, hideSecrets, progressLine } from '../ki/progress';

const tool = (name: string, input: Record<string, unknown>) => progressLine({ type: 'tool_use', name, input })?.text;

describe('progress lines', () => {
  it('commands show their description, else the first line without cd', () => {
    expect(tool('Bash', { command: 'npx vitest run', description: 'Logik-Tests ausführen' })).toBe('Logik-Tests ausführen');
    expect(tool('Bash', { command: 'cd "/a b/c" && npx vitest run\nrm x' })).toBe('Befehl: npx vitest run');
    expect(tool('mcp__beatcut-vm__Bash', { command: 'ls', description: 'Dateien ansehen' })).toBe('[beatcut-vm] Dateien ansehen');
  });

  it('the run is asked to describe its commands', () => {
    for (const resume of [true, false]) {
      expect(buildPrompt({ id: 't1', column: 'In Progress', resume, folders: [] })).toContain('Feld „description“');
    }
  });

  it('files by name, tickets by id, unknown tools by name', () => {
    expect(tool('Read', { file_path: '/x/src/selection.ts' })).toBe('liest selection.ts');
    expect(tool('Edit', { file_path: '/x/run.ts' })).toBe('ändert run.ts');
    expect(tool('Write', { file_path: '/x/neu.ts' })).toBe('schreibt neu.ts');
    expect(tool('mcp__kandown__move_task', { id: 't127', status: 'Review' })).toBe('verschiebt Ticket t127 nach „Review“');
    expect(describeTool('WebFetch', { url: 'https://example.com/a?key=geheim' })).toBe('liest Webseite example.com');
    expect(describeTool('Monitor')).toBe('Werkzeug Monitor');
    expect(describeTool('Read')).toBe('Werkzeug Read');
  });

  it('messages are one line, shortened, without control characters; thinking and empty text give none', () => {
    expect(progressLine({ type: 'text', text: 'Sperre eingebaut,\n\njetzt \x1b[31mTests' })).toEqual({ kind: 'message', text: 'Sperre eingebaut, jetzt Tests' });
    expect(progressLine({ type: 'text', text: 'a'.repeat(900) })?.text).toHaveLength(400);
    expect(progressLine({ type: 'text', text: '  ' })).toBeNull();
    // 📖 Claude Code delivers some messages between two tools as thinking with text; the thinking itself is empty.
    expect(progressLine({ type: 'thinking', thinking: 'Tests grün,\nToken ghp_geheim123456abcdef' })).toEqual({ kind: 'message', text: 'Tests grün, Token •••' });
    expect(progressLine({ type: 'thinking', thinking: '', signature: 'x' })).toBeNull();
    expect(progressLine(null)).toBeNull();
  });

  it.each([
    'git push https://user:geheim123456@github.com/a/b',
    'curl -H "Authorization: Bearer geheim123456"',
    'curl -H "Authorization: token geheim123456"',
    'GH_TOKEN=geheim123456 gh pr list',
    'export API_KEY="geheim123456 x"',
    'tool --password geheim123456 --los',
    '{"token": "geheim123456"}',
    'echo geheim123456 | sudo -S reboot',
    'sshpass -p geheim123456 ssh a@b',
    'echo ghp_geheim123456abcdef',
    'echo github_pat_geheim123456abcdef',
    'echo sk-ant-geheim123456',
  ])('hides the secret in: %s', command => {
    expect(tool('Bash', { command })).not.toContain('geheim');
    expect(tool('Bash', { command: 'x', description: command })).not.toContain('geheim');
    expect(progressLine({ type: 'text', text: command })?.text).not.toContain('geheim');
  });

  it('hides values of secret environment variables, also when the line is cut inside them', () => {
    expect(hideSecrets('Wert abcdefgh99', { MY_TOKEN: 'abcdefgh99' })).toBe('Wert •••');
    expect(tool('Bash', { command: `${'x'.repeat(108)} ghp_geheim123456abcdef` })).not.toContain('ghp_');
  });

  it('leaves ordinary text alone', () => {
    const text = 'Token-Zähler geprüft, 1247 Tests grün, siehe https://github.com/a/b/pull/3';
    expect(hideSecrets(text, {})).toBe(text);
  });
});
