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
