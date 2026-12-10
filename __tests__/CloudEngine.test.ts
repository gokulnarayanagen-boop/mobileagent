import { buildCloudRequest, DEFAULT_CLOUD, looksHard } from '../src/cloud/CloudEngine';
import type { ChatMessage, UserPreferences } from '../src/types/ui';

const prefs: UserPreferences = {
  displayName: 'Gokul',
  customInstructions: 'Keep it short.',
  responseStyle: 'natural',
  memoryEnabled: true,
  memories: [{ id: 'm', text: 'My sister is Priya', createdAt: 0 }],
  activeRoutineId: 'assistant',
  routines: [],
};

const msg = (role: 'user' | 'assistant', text: string, i: number): ChatMessage => ({
  id: `m${i}`,
  role,
  text,
  timestamp: i,
});

describe('CloudEngine', () => {
  it('sends only the question and recent chat by default', () => {
    const req = buildCloudRequest({
      question: 'Why is the sky blue?',
      history: [msg('assistant', 'Hi!', 0), msg('user', 'hello', 1), msg('assistant', '<think>x</think>Hey', 2)],
      preferences: prefs,
      settings: DEFAULT_CLOUD,
      nowIso: '2026-12-10T06:00:00Z',
    });
    expect(req.system).not.toContain('Gokul');
    expect(req.system).not.toContain('Priya');
    expect(req.messages).toEqual([
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'Hey' },
      { role: 'user', content: 'Why is the sky blue?' },
    ]);
  });

  it('shares name and memories only when allowed', () => {
    const req = buildCloudRequest({
      question: 'Plan a gift',
      history: [],
      preferences: prefs,
      settings: { ...DEFAULT_CLOUD, shareMemories: true },
    });
    expect(req.system).toContain("The user's name is Gokul.");
    expect(req.system).toContain('- My sister is Priya');
  });

  it('puts attachment text before the question and caps history', () => {
    const long = Array.from({ length: 30 }, (_, i) => msg(i % 2 ? 'assistant' : 'user', 'x'.repeat(900), i));
    const req = buildCloudRequest({
      question: 'Total?',
      history: long,
      preferences: prefs,
      settings: DEFAULT_CLOUD,
      attachmentText: 'Text found: ₹540',
    });
    expect(req.messages.length).toBeLessThanOrEqual(13);
    expect(req.messages[0].role).toBe('user');
    expect(req.messages[req.messages.length - 1].content).toBe('Text found: ₹540\n\nTotal?');
  });

  it('spots hard questions but keeps phone tasks local', () => {
    expect(looksHard('Explain how compound interest works with an example')).toBe(true);
    expect(looksHard('Write a short speech for my dad’s retirement')).toBe(true);
    expect(looksHard('Text mom that I will be late')).toBe(false);
    expect(looksHard('turn on the flashlight')).toBe(false);
    expect(looksHard('summarize this https://example.com/article')).toBe(false);
  });
});

describe('phone data never goes to smart mode', () => {
  const { buildCloudRequest, personalTurns, redactContactDetails, DEFAULT_CLOUD } = require('../src/cloud/CloudEngine');
  const prefs = {
    displayName: 'Gokul',
    customInstructions: '',
    responseStyle: 'concise',
    memoryEnabled: true,
    memories: [{ id: 'm', text: 'Amma is +91 98765 43210', createdAt: 1 }],
    activeRoutineId: null,
    routines: [],
  };
  const history = [
    { id: '1', role: 'user', text: 'What did Amma say?', timestamp: 1 },
    {
      id: '2',
      role: 'assistant',
      text: '**Amma** · WhatsApp\nCall me when free',
      timestamp: 2,
      toolCalls: [{ id: 't', toolName: 'get_recent_notifications', args: {}, status: 'success' }],
    },
    { id: '3', role: 'user', text: 'Explain compound interest', timestamp: 3 },
    { id: '4', role: 'assistant', text: 'It is interest on interest.', timestamp: 4 },
  ];

  test('turns that read the phone are left out, question and answer', () => {
    expect([...personalTurns(history as any)].sort()).toEqual([0, 1]);
    const req = buildCloudRequest({
      question: 'Give me an example',
      history: history as any,
      preferences: prefs as any,
      settings: DEFAULT_CLOUD,
    });
    const sent = JSON.stringify(req);
    expect(sent).not.toContain('Amma');
    expect(sent).not.toContain('Call me when free');
    expect(sent).toContain('compound interest');
    // Memories stay home unless the user chose to share them.
    expect(sent).not.toContain('98765');
  });

  test('numbers and emails are blanked, ordinary numbers kept', () => {
    expect(redactContactDetails('call +91 98765 43210 or mail a.b@x.com, it costs 1200 rupees in 2026')).toBe(
      'call [number] or mail [email], it costs 1200 rupees in 2026',
    );
  });
});
