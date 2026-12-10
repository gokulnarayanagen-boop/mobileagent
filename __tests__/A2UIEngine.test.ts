import {
  applyA2UIMessages,
  extractA2UIFromText,
  getByPointer,
  resolveValue,
  setByPointer,
} from '../src/a2ui/engine';
import type { A2UISurface } from '../src/a2ui/types';

describe('A2UI Engine', () => {
  test('getByPointer and setByPointer handle nested paths and root', () => {
    const initial = {
      draft: { recipient: 'Mom', body: 'Hello' },
      controls: { volume: 40 },
    };

    expect(getByPointer(initial, '/draft/recipient')).toBe('Mom');
    expect(getByPointer(initial, '/controls/volume')).toBe(40);
    expect(getByPointer(initial, '/missing/path')).toBeUndefined();
    expect(getByPointer(initial, '/')).toEqual(initial);

    const updated = setByPointer(initial, '/draft/body', 'On my way');
    expect(getByPointer(updated, '/draft/body')).toBe('On my way');
    // Ensure immutability
    expect(getByPointer(initial, '/draft/body')).toBe('Hello');

    const withNewBranch = setByPointer(initial, '/meta/channel/type', 'SMS');
    expect(getByPointer(withNewBranch, '/meta/channel/type')).toBe('SMS');
  });

  test('resolveValue resolves @path strings, {path} objects, and nested action payloads', () => {
    const dataModel = {
      draft: { recipient: 'Alex', body: 'Checking build' },
      channel: 'WhatsApp',
    };

    expect(resolveValue('@path:/draft/recipient', dataModel)).toBe('Alex');
    expect(resolveValue({ path: '/channel' }, dataModel)).toBe('WhatsApp');
    expect(resolveValue('literal text', dataModel)).toBe('literal text');

    const resolvedPayload = resolveValue(
      {
        recipient: '@path:/draft/recipient',
        body: '@path:/draft/body',
        channel: '@path:/channel',
        tags: ['@path:/channel', 'urgent'],
      },
      dataModel,
    );

    expect(resolvedPayload).toEqual({
      recipient: 'Alex',
      body: 'Checking build',
      channel: 'WhatsApp',
      tags: ['WhatsApp', 'urgent'],
    });
  });

  test('applyA2UIMessages handles createSurface, updateDataModel, updateComponents, and deleteSurface', () => {
    let surfaces: Record<string, A2UISurface> = {};

    surfaces = applyA2UIMessages(
      surfaces,
      [
        {
          createSurface: {
            surfaceId: 's1',
            catalogId: 'https://a2ui.org/catalogs/mobileagent/v1.0',
          },
        },
        {
          updateDataModel: {
            surfaceId: 's1',
            path: '/',
            value: { status: 'Pending', draft: { body: 'Hi' } },
          },
        },
        {
          updateComponents: {
            surfaceId: 's1',
            components: [
              { id: 'root', component: 'Column', children: ['t1'] },
              { id: 't1', component: 'Text', text: '@path:/status' },
            ],
          },
        },
      ],
      1000,
    );

    expect(surfaces.s1).toBeDefined();
    expect(surfaces.s1.rootId).toBe('root');
    expect(surfaces.s1.components.t1.text).toBe('@path:/status');
    expect(surfaces.s1.dataModel.status).toBe('Pending');

    // Partial updateDataModel merge
    surfaces = applyA2UIMessages(
      surfaces,
      [
        {
          updateDataModel: {
            surfaceId: 's1',
            path: '/draft',
            value: { recipient: 'Mom' },
          },
        },
      ],
      2000,
    );
    expect(getByPointer(surfaces.s1.dataModel, '/draft/body')).toBe('Hi');
    expect(getByPointer(surfaces.s1.dataModel, '/draft/recipient')).toBe('Mom');

    // deleteSurface
    surfaces = applyA2UIMessages(surfaces, [
      { deleteSurface: { surfaceId: 's1' } },
    ]);
    expect(surfaces.s1).toBeUndefined();
  });

  test('extractA2UIFromText parses JSON arrays and JSONL blocks safely', () => {
    const raw = `Here is your card:
<a2ui>
{"createSurface":{"surfaceId":"demo_1"}}
{"updateComponents":{"surfaceId":"demo_1","components":[{"id":"root","component":"Text","text":"Hi"}]}}
</a2ui>
Done!`;

    const { cleanText, messages } = extractA2UIFromText(raw);
    expect(cleanText).toBe('Here is your card:\n\nDone!');
    expect(messages).toHaveLength(2);
    expect('createSurface' in messages[0]).toBe(true);
    expect('updateComponents' in messages[1]).toBe(true);

    // Malformed block should not throw
    const bad = 'Prefix <a2ui>{broken json</a2ui> Suffix';
    const resBad = extractA2UIFromText(bad);
    expect(resBad.messages).toEqual([]);
    expect(resBad.cleanText).toBe('Prefix  Suffix');
  });
});
