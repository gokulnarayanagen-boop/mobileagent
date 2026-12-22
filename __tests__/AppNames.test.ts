import { matchAppName } from '../src/agent/AppNames';
import { hearRight } from '../src/voice/HeardRight';

const chooseHeard = (guesses: string[], apps: string[]) => hearRight(guesses, { apps, people: [] });

const apps = ['Brave', 'YouTube', 'YouTube Music', 'WhatsApp', 'Instagram', 'Samsung Notes', 'Phone', 'Photos', 'Maps', 'Camera', 'Telegram', 'Gmail'].map(
  label => ({ label, packageName: `com.x.${label}` }),
);
const open = (q: string) => {
  const m = matchAppName(q, apps);
  return m && 'app' in m ? m.app.label : m;
};

test('finds the app behind a misheard name', () => {
  expect(open('brae')).toBe('Brave');
  expect(open('breve')).toBe('Brave');
  expect(open('brief')).toBe('Brave');
  expect(open('you tube')).toBe('YouTube');
  expect(open("what's app")).toBe('WhatsApp');
  expect(open('brave app')).toBe('Brave');
  expect(open('instagran')).toBe('Instagram');
  expect(open('telegraam')).toBe('Telegram');
});

test('does not open something unrelated', () => {
  for (const q of ['bank', 'netflix', 'spotify', 'map', 'book', 'calculator']) {
    expect(open(q)).toBeNull();
  }
});

test('asks when two apps fit equally well', () => {
  const two = ['Brave', 'Grave'].map(label => ({ label, packageName: label }));
  expect(matchAppName('rave', two)).toEqual({ choices: ['Brave', 'Grave'] });
});

test('uses another guess only when it names a real app', () => {
  const names = apps.map(a => a.label);
  expect(chooseHeard(['open brae', 'open Brave'], names)).toBe('open Brave');
  expect(chooseHeard(['open brae on my tablet', 'open brave on my tablet'], names)).toBe(
    'open brave on my tablet',
  );
  expect(chooseHeard(['open maps', 'open Brave'], names)).toBe('open maps');
  expect(chooseHeard(['call mom', 'open Brave'], names)).toBe('call mom');
});

describe('findInstalledApp', () => {
  const { findInstalledApp } = require('../src/agent/AppNames');
  const apps = [
    { label: 'Google Pay', packageName: 'com.google.android.apps.nbu.paisa.user' },
    { label: 'Instagram', packageName: 'com.instagram.android' },
    { label: 'YouTube', packageName: 'com.google.android.youtube' },
    { label: 'YouTube Music', packageName: 'com.google.android.apps.youtube.music' },
    { label: 'Kite', packageName: 'com.zerodha.kite3' },
    { label: 'Swiggy : Food & Instamart', packageName: 'in.swiggy.android' },
    { label: 'Albums', packageName: 'com.vivo.gallery' },
    { label: 'Chrome', packageName: 'com.android.chrome' },
    { label: 'Messages', packageName: 'com.google.android.apps.messaging' },
    { label: 'Amazon', packageName: 'in.amazon.mShop.android.shopping' },
    { label: 'Prime Video', packageName: 'com.amazon.avod.thirdpartyclient' },
    { label: 'HDFC Bank', packageName: 'com.snapwork.hdfc' },
    { label: 'HDFC Sky', packageName: 'com.hdfcsec.sky' },
    { label: 'Settings', packageName: 'com.android.settings' },
  ];
  const opens = (q: string) => {
    const r = findInstalledApp(q, apps);
    return r && 'app' in r ? r.app.label : r;
  };
  test.each([
    ['gpay', 'Google Pay'],
    ['Google Pay', 'Google Pay'],
    ['insta', 'Instagram'],
    ['youtube', 'YouTube'],
    ['yt music', 'YouTube Music'],
    ['Zerodha Kite', 'Kite'],
    ['swiggy', 'Swiggy : Food & Instamart'],
    ['gallery', 'Albums'],
    ['my photos', 'Albums'],
    ['Chrome browser', 'Chrome'],
    ['the messages app', 'Messages'],
    ['amazon prime', 'Prime Video'],
    ['amazon', 'Amazon'],
    ['swigy', 'Swiggy : Food & Instamart'],
    ['com.android.chrome', 'Chrome'],
  ])('%s → %s', (q, label) => {
    expect(opens(q)).toBe(label);
  });
  test('two that fit are asked about, nothing close is not opened', () => {
    expect(opens('hdfc')).toEqual({ choices: ['HDFC Sky', 'HDFC Bank'] });
    expect(opens('netflix')).toBeNull();
    expect(opens('door')).toBeNull();
  });
});
