import { parseYesNo, voiceCardAction } from '../src/voice/VoiceConfirm';
import {
  buildRealCallConfirmationSurface,
  buildRealMessageDraftSurface,
  buildRealUiElementsSurface,
} from '../src/agent/RealSurfaceBuilder';
import { buildWebSearchConfirmSurface } from '../src/web/webSurfaces';
import { applyA2UIMessages } from '../src/a2ui/engine';

describe('saying yes or no to a card', () => {
  test.each([
    ['yes', 'yes'], ['Yeah.', 'yes'], ['ok send it', 'yes'], ['call', 'yes'], ['go ahead', 'yes'], ['haan', 'yes'],
    ['approve', 'yes'], ['search now', 'yes'], ['dial him', 'yes'], ['please send it', 'yes'],
    ['no', 'no'], ['cancel', 'no'], ["don't send", 'no'], ['nahi', 'no'],
    ['not now', 'no'], ['skip', 'no'], ["don't search", 'no'],
    ['what is the time', null], ['yes and also tell me the weather in Chennai today please', null],
  ])('%s', (said, want) => {
    expect(parseYesNo(said)).toBe(want);
  });

  test('"yes" presses Call Now with the number on the card; "no" presses Cancel', () => {
    const surfaces = applyA2UIMessages({}, buildRealCallConfirmationSurface('c1', 'Amma', '+91 98765 43210'));
    const yes = voiceCardAction(surfaces.c1, 'yes');
    expect(yes?.action).toMatchObject({
      surfaceId: 'c1',
      name: 'confirm_make_call',
      context: { recipient: 'Amma', phoneNumber: '+91 98765 43210' },
    });
    expect(voiceCardAction(surfaces.c1, 'no')?.action.name).toBe('cancel_action');
  });

  test('"send it" sends the draft as it is on the card', () => {
    const surfaces = applyA2UIMessages(
      {},
      buildRealMessageDraftSurface('m1', { recipient: 'Amma', phoneNumber: '+91 1', channel: 'WhatsApp', body: 'hi' }),
    );
    expect(voiceCardAction(surfaces.m1, 'yes')?.action.context).toMatchObject({
      recipient: 'Amma',
      channel: 'WhatsApp',
      body: 'hi',
    });
  });

  test('"search" and "not now" answer a web search confirmation card', () => {
    const surfaces = applyA2UIMessages(
      {},
      buildWebSearchConfirmSurface('w1', {
        query: 'sensex today',
        removed: [],
        prompt: 'What is Sensex today?',
        provider: 'DuckDuckGo',
      }),
    );
    expect(voiceCardAction(surfaces.w1, 'yes')?.action).toMatchObject({
      surfaceId: 'w1',
      name: 'confirm_web_search',
      context: { query: 'sensex today', prompt: 'What is Sensex today?' },
    });
    expect(voiceCardAction(surfaces.w1, 'no')?.action.name).toBe('cancel_web_search');

    const doneSurfaces = applyA2UIMessages(surfaces, [
      { updateDataModel: { surfaceId: 'w1', path: '/status', value: 'Searched' } },
    ]);
    expect(voiceCardAction(doneSurfaces.w1, 'yes')).toBeNull();
  });

  test('"approve" answers an app UI confirmation card and skips Completed ✓', () => {
    const surfaces = applyA2UIMessages(
      {},
      buildRealUiElementsSurface(
        'u1',
        'WhatsApp',
        [
          {
            index: 1,
            label: 'Send',
            className: 'ImageButton',
            centerX: 100,
            centerY: 200,
            clickable: true,
            editable: false,
            scrollable: false,
          },
        ],
        { action: 'click', elementIndex: 1 },
      ),
    );
    expect(voiceCardAction(surfaces.u1, 'yes')?.action).toMatchObject({
      surfaceId: 'u1',
      name: 'approve_ui_step',
      context: { app: 'WhatsApp', action: 'click', elementIndex: 1 },
    });
    expect(voiceCardAction(surfaces.u1, 'no')?.action.name).toBe('cancel_action');

    const completed = applyA2UIMessages(surfaces, [
      { updateDataModel: { surfaceId: 'u1', path: '/status', value: 'Completed ✓' } },
    ]);
    expect(voiceCardAction(completed.u1, 'yes')).toBeNull();
  });

  test('an answered card is left alone', () => {
    let surfaces = applyA2UIMessages({}, buildRealCallConfirmationSurface('c1', 'Amma', '1234567890'));
    surfaces = applyA2UIMessages(surfaces, [{ updateDataModel: { surfaceId: 'c1', path: '/status', value: 'Calling ✓' } }]);
    expect(voiceCardAction(surfaces.c1, 'yes')).toBeNull();
  });
});
