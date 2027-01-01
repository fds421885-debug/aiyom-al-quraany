import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyTextRobust, type CopyTextEnv } from './copyText.ts';

/* Fake-data only: a made-up link, fake clipboard/document. */

const FAKE_LINK = 'https://example.invalid/register?invite=fake-123';

function fakeDocument(execResult: boolean | 'throw') {
  const state = {
    appended: [] as Array<Record<string, unknown>>,
    removed: 0,
    selected: false,
    execCommands: [] as string[],
    refocused: false,
  };
  const doc = {
    activeElement: {
      focus() {
        state.refocused = true;
      },
    },
    body: {
      appendChild(node: Record<string, unknown>) {
        state.appended.push(node);
      },
      removeChild() {
        state.removed += 1;
      },
    },
    createElement() {
      return {
        value: '',
        readOnly: false,
        style: {} as Record<string, string>,
        setAttribute() {},
        focus() {},
        select() {
          state.selected = true;
        },
        setSelectionRange() {},
        remove() {
          state.removed += 1;
        },
      };
    },
    execCommand(command: string) {
      state.execCommands.push(command);
      if (execResult === 'throw') throw new Error('execCommand blocked (fake)');
      return execResult;
    },
  };
  return { doc: doc as unknown as CopyTextEnv['document'], state };
}

test('copy: async clipboard success is used first', async () => {
  const written: string[] = [];
  const { doc, state } = fakeDocument(true);
  const result = await copyTextRobust(FAKE_LINK, {
    clipboard: {
      async writeText(text: string) {
        written.push(text);
      },
    },
    document: doc,
  });
  assert.deepEqual(result, { ok: true, method: 'clipboard' });
  assert.deepEqual(written, [FAKE_LINK]);
  assert.equal(state.appended.length, 0, 'no textarea needed');
});

test('copy: rejecting clipboard (lost user activation) falls back to execCommand', async () => {
  const { doc, state } = fakeDocument(true);
  const result = await copyTextRobust(FAKE_LINK, {
    clipboard: {
      async writeText() {
        throw new Error('NotAllowedError (fake)');
      },
    },
    document: doc,
  });
  assert.deepEqual(result, { ok: true, method: 'execCommand' });
  assert.equal(state.appended.length, 1);
  assert.equal(
    (state.appended[0] as { value: string }).value,
    FAKE_LINK,
    'hidden textarea carries the exact link',
  );
  assert.equal(state.selected, true, 'textarea text selected before copy');
  assert.deepEqual(state.execCommands, ['copy']);
  assert.equal(state.removed, 1, 'textarea cleaned up');
  assert.equal(state.refocused, true, 'focus returned to the copy button');
});

test('copy: no clipboard API at all still copies via execCommand', async () => {
  const { doc } = fakeDocument(true);
  const result = await copyTextRobust(FAKE_LINK, { clipboard: null, document: doc });
  assert.deepEqual(result, { ok: true, method: 'execCommand' });
});

test('copy: both paths failing returns manual with the text (dialog, never blocked)', async () => {
  for (const execResult of [false, 'throw'] as const) {
    const { doc, state } = fakeDocument(execResult);
    const result = await copyTextRobust(FAKE_LINK, {
      clipboard: {
        async writeText() {
          throw new Error('NotAllowedError (fake)');
        },
      },
      document: doc,
    });
    assert.deepEqual(result, { ok: false, method: 'manual', text: FAKE_LINK });
    assert.equal(state.removed, 1, 'textarea cleaned up even on failure');
  }
});

test('copy: no clipboard and no document returns manual, never throws', async () => {
  const result = await copyTextRobust(FAKE_LINK, { clipboard: null, document: null });
  assert.deepEqual(result, { ok: false, method: 'manual', text: FAKE_LINK });
  const empty = await copyTextRobust('', { clipboard: null, document: null });
  assert.equal(empty.ok, false);
});
