import { buildScreenPrompt } from '../src/assist/screenPrompt';
import { parseQuickActionIntent } from '../src/agent/LocalAnswers';

describe('buildScreenPrompt', () => {
  it('returns the trimmed question unchanged when snapshot has no text', () => {
    expect(buildScreenPrompt('  Explain this  ', null)).toBe('Explain this');
    expect(
      buildScreenPrompt('Explain this', {
        packageName: 'com.android.chrome',
        appName: 'Chrome',
        text: '   ',
      }),
    ).toBe('Explain this');
  });

  it('includes the app name and truncates screen text to 6000 characters', () => {
    const longText = 'A'.repeat(7500);
    const out = buildScreenPrompt('Summarize the key points', {
      packageName: 'com.android.chrome',
      appName: 'Chrome',
      text: longText,
    });

    expect(out).toContain('in Chrome:');
    const match = out.match(/"""\n([\s\S]*)\n"""$/);
    expect(match).not.toBeNull();
    expect(match![1].length).toBe(6000);
  });

  it('does not trigger LocalAnswers read_screen detector on built prompts', () => {
    const questions = [
      'Summarize the key points',
      'Explain this in simple words',
      'Translate this into English',
      'What is on my screen?',
      'Summarize my screen',
      'Read the current screen',
    ];
    for (const q of questions) {
      const prompt = buildScreenPrompt(q, {
        packageName: 'com.android.chrome',
        appName: 'Chrome',
        text: 'Article about renewable energy and battery storage.',
      });
      const intent = parseQuickActionIntent(prompt);
      expect(intent?.kind).not.toBe('read_screen');
    }
  });
});
