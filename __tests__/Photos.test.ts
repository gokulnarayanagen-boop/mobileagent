/** Photos on this phone: what is meant, and through the reply engine. */
import { isFolder, parsePhotos, photoQuery, photosFromArgs, sayPhotos, type PhonePhoto, type PhotoAsk } from '../src/files/photos';

const NOW = new Date(2026, 11, 23, 15, 0).getTime(); // Wednesday
const day = (m: number, d: number, y = 2026) => new Date(y, m - 1, d).getTime();

const cases: Array<[string, Partial<PhotoAsk> & { from?: number; to?: number }]> = [
  ['show photos from yesterday', { album: '', from: day(12, 22), to: day(12, 23) }],
  ["show me yesterday's photos", { from: day(12, 22) }],
  ['show my last 10 photos', { count: 10, when: null }],
  ['last five photos', { count: 5 }],
  ['show 20 recent photos', { count: 20 }],
  ['show my latest photo', { count: 1 }],
  ['show my screenshots', { album: 'screenshots', count: null }],
  ['last 3 screenshots', { album: 'screenshots', count: 3 }],
  ['open my screenshots', { album: 'screenshots' }],
  ['show photos I took last week', { album: 'camera', from: day(12, 9) }],
  ['what photos did I take today?', { album: 'camera', from: day(12, 23) }],
  ['show my photos', { album: '', count: null, when: null }],
  ['photos from last month', { from: day(11, 1), to: day(12, 1) }],
  ['show my photos from June', { from: day(6, 1), to: day(7, 1) }],
  ['show photos from 12 December', { from: day(12, 12), to: day(12, 13) }],
  ['my photos from March 2025', { from: day(3, 1, 2025), to: day(4, 1, 2025) }],
  ['show whatsapp photos', { album: 'whatsapp' }],
  ['show my photos from whatsapp today', { album: 'whatsapp', from: day(12, 23) }],
  ['show my recent selfies', { album: 'camera' }],
  ['show my photos from Goa', { about: 'Goa', album: 'Goa' }],
  ['find my pictures of the wedding', { about: 'wedding' }],
  ['photos from the goa trip folder', { about: 'goa trip', album: 'goa trip' }],
  ['open the goa trip folder photos', { about: 'goa trip' }],
  ['show my selfies from Goa', { about: 'Goa', album: 'Goa' }],
  // Only if there is a folder by that name.
  ['show my goa trip photos', { about: 'goa trip', maybe: 'mine' }],
  ['my goa trip photos', { about: 'goa trip', maybe: 'mine' }],
  ['show my goa trip album', { about: 'goa trip', maybe: 'mine' }],
  ['show my passport photo', { about: 'passport', maybe: 'mine' }],
  ['show me pictures of tigers', { about: 'tigers', maybe: 'exact' }],
  ['show photos of goa trip', { about: 'goa trip', maybe: 'exact' }],
];
test.each(cases)('%s', (said, want) => {
  const got = parsePhotos(said, NOW)!;
  expect(got).not.toBeNull();
  const { from, to, ...rest } = want;
  expect(got.maybe).toBe(want.maybe);
  expect(got).toMatchObject(rest);
  if (from) expect(got.when?.start).toBe(from);
  if (to) expect(got.when?.end).toBe(to);
});

test.each([
  'photos of the Taj Mahal', 'my photos are blurry', 'open my album', 'show whatsapp photos from Ravi', 'play the album Thriller', 'take a photo', 'take a screenshot', 'send my last photo to Ravi', 'delete my screenshots', 'open photos', 'open my photos', 'photos', 'pictures',
  'share yesterday’s photos', 'set this photo as wallpaper', 'edit my photo', 'how to take good photos', 'best photo editor app', 'make a picture of a cat', 'show my messages', 'what is a screenshot', 'show pictures of my city Nellore online',
])('not the photos on the phone: %s', said => expect(parsePhotos(said, NOW)).toBeNull());

const shot = (name: string): PhonePhoto => ({ name, path: `/storage/emulated/0/DCIM/Camera/${name}`, size: 1000, at: NOW, width: 3000, height: 4000 });
test('what is said', () => {
  const ask = (s: string) => parsePhotos(s, NOW)!;
  const three = { photos: [shot('a.jpg'), shot('b.jpg'), shot('c.jpg')], total: 3 };
  expect(sayPhotos(ask('show photos from yesterday'), three)).toBe('3 photos yesterday. Tap one to see it big.');
  expect(sayPhotos(ask('show photos from yesterday'), { ...three, total: 64 })).toBe('64 photos yesterday, the newest 3 here. Tap one to see it big.');
  expect(sayPhotos(ask('show photos from yesterday'), { photos: [], total: 0 })).toBe('No photos found yesterday.');
  expect(sayPhotos(ask('show photos I took on Monday'), { photos: [shot('a.jpg')], total: 1 })).toBe('1 photo you took on Monday. Tap it to see it big.');
  expect(sayPhotos(ask('my photos from March 2025'), three)).toBe('3 photos from March 2025. Tap one to see it big.');
  expect(sayPhotos(ask('show my last 3 screenshots'), three)).toBe('Your last 3 screenshots, the newest first. Tap one to see it big.');
  expect(sayPhotos(ask('show my latest photo'), { photos: [shot('a.jpg')], total: 1 })).toBe('Your latest photo. Tap it to see it big.');
  expect(sayPhotos(ask('show my photos from Goa'), { photos: [], total: 0 })).toBe('There is no photo folder called “Goa”. Dex finds photos by date or folder, not by what is in them. Try “my photos from last week”.');
  expect(photoQuery(ask('show my last 500 photos')).limit).toBe(200);
});

test('a guessed folder', () => {
  const inside = (folder: string) => ({ photos: [{ ...shot('a.jpg'), path: `/storage/emulated/0/Pictures/${folder}/a.jpg` }], total: 1 });
  const ask = (s: string) => parsePhotos(s, NOW)!;
  expect(isFolder(ask('show my goa photos'), inside('Goa Trip'))).toBe(true);
  expect(isFolder(ask('show my goa photos'), { photos: [], total: 0 })).toBe(false);
  expect(isFolder(ask('show photos of goa trip'), inside('Goa Trip'))).toBe(true);
  expect(isFolder(ask('show photos of goa'), inside('Goa Trip'))).toBe(false);
  expect(sayPhotos(ask('show my goa trip photos'), inside('Goa Trip'))).toBe('1 photo in your **goa trip** folder. Tap it to see it big.');
});

test('from a tool call', () => {
  expect(photosFromArgs({ album: 'Goa' }, NOW)).toMatchObject({ album: 'goa', about: 'goa' });
  expect(photosFromArgs({ when: 'yesterday', count: 5 }, NOW)).toMatchObject({ count: 5, when: { label: 'yesterday' } });
  expect(photosFromArgs({ album: 'screenshots' }, NOW)).toMatchObject({ album: 'screenshots' });
  expect(photosFromArgs({}, NOW)).toMatchObject({ album: '', count: null });
});
