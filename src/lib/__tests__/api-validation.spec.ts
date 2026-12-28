/**
 * @file Local API payload validation tests
 * @description Pins which config and task payloads the API refuses, and that the
 * ones the app really produces (default config, serialized tasks) still pass.
 */

import { describe, expect, it } from 'vitest';
import { configPayloadError, taskContentError } from '../api-validation';
import { normalizeKandownConfig } from '../config';
import { serializeTaskFile } from '../serializer';

describe('configPayloadError', () => {
  it('accepts the default config, unknown keys and an empty column list', () => {
    expect(configPayloadError(normalizeKandownConfig(undefined))).toBeNull();
    expect(configPayloadError({ board: { columns: ['Todo'] }, future: { key: 1 } })).toBeNull();
    // 📖 Deleting the last column from the board sends this.
    expect(configPayloadError({ board: { columns: [] } })).toBeNull();
  });

  it.each([
    ['an array', []],
    ['null', null],
    ['a string', 'config'],
    ['an object without board', {}],
    ['a board that is an array', { board: [] }],
    ['a board without columns', { board: {} }],
    ['columns that are a string', { board: { columns: 'Todo' } }],
    ['a blank column', { board: { columns: ['Todo', '  '] } }],
    ['a non-string column', { board: { columns: ['Todo', 3] } }],
  ])('refuses %s', (_label, value) => {
    expect(configPayloadError(value)).toEqual(expect.any(String));
  });
});

describe('taskContentError', () => {
  it('accepts serialized tasks, CRLF files and a leading BOM', () => {
    expect(taskContentError(serializeTaskFile({ id: 't1', title: 'One' }, 'Body'))).toBeNull();
    expect(taskContentError('---\r\nid: t1\r\n---\r\nBody\r\n')).toBeNull();
    expect(taskContentError('\uFEFF---\nid: t1\n---\n')).toBeNull();
  });

  it.each([
    ['an empty body', ''],
    ['a blank body', ' \n\n'],
    ['markdown without frontmatter', '# Title\n'],
    ['an unclosed frontmatter', '---\nid: t1\nBody'],
    ['an empty frontmatter', '---\n\n---\nBody'],
  ])('refuses %s', (_label, content) => {
    expect(taskContentError(content)).toEqual(expect.any(String));
  });
});
