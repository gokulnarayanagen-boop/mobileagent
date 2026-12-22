/** Shared with ScamCheckTest.kt: every example has to give the same answer on both sides. */
import cases from '../android/app/src/test/resources/scam-cases.json';
import { checkScam, hosts, reasonText, scamHeadline, scamParts } from '../src/day/scam';

describe('messages that look fake', () => {
  it.each(cases.fake.map(c => [c.text, c] as const))('warns: %s', (_t, c) => {
    const hit = checkScam(c.from, !!c.known, c.text);
    expect(hit).not.toBeNull();
    if (c.reasons) expect(hit!.reasons).toEqual(c.reasons);
    if (c.pretends !== undefined) expect(hit!.pretends).toBe(c.pretends);
  });
  it.each(cases.fine.map(c => [c.text, c] as const))('stays quiet: %s', (_t, c) => {
    expect(checkScam(c.from, !!(c as { known?: boolean }).known, c.text)).toBeNull();
  });
  it('finds addresses, and not emails, files or missing spaces', () => {
    expect(hosts('see bank-kyc.example or https://bit.ly/x1, write to a@sbi.co.in, open bill.pdf. ready.Call me')).toEqual(['bank-kyc.example', 'bit.ly']);
  });
  it('says why in plain words and marks the words', () => {
    const text = 'Dear customer, your account will be blocked today. Update your KYC now: bank-kyc.example';
    const hit = checkScam('+919000012210', false, text)!;
    expect(hit).toEqual({ pretends: 'your bank', reasons: ['rush', 'link', 'sender'], link: 'bank-kyc.example' });
    expect(scamHeadline(hit)).toBe('Do not tap that link.\nIt is not your bank.');
    expect(reasonText('sender', hit, 46).why).toBe('Your bank’s last 46 messages came from somewhere else.');
    const parts = scamParts(text, hit);
    expect(parts.map(p => p.text).join('')).toBe(text);
    expect(parts.filter(p => p.reason !== undefined).map(p => p.text)).toEqual(['will be blocked', 'bank-kyc.example']);
  });
});
