import { webWords, asksMore, findSearchApp, findSearchBox, firstVideo, isSearchLabel, listedVideos, parseAppSearch, parsePick, readVideo, searchResults, START_RE, searchUrl } from '../src/agent/AppSearch';
import { parseLinkedCommand } from '../src/mesh/LinkedDevices';

test('understands open and search', () => {
  expect(parseAppSearch('open brave and search for cricket scores')).toEqual({ app: 'brave', query: 'cricket scores' });
  expect(parseAppSearch('open and search for cricket scores')).toEqual({ app: '', query: 'cricket scores' });
  expect(parseAppSearch('Can you open YouTube and then search lofi music?')).toEqual({ app: 'YouTube', query: 'lofi music' });
  expect(parseAppSearch('search for lofi on youtube')).toEqual({ app: 'youtube', query: 'lofi' });
});

test('a slip in the name of Google or YouTube is still that', () => {
  for (const g of ['google', 'googl5', 'gogle', 'googel', 'goggle', 'Googlr']) expect([g, parseAppSearch(`Search for Virat Kohli in ${g}`)]).toEqual([g, { app: 'google', query: 'Virat Kohli' }]);
  expect(parseAppSearch('search lofi on youtub')).toEqual({ app: 'youtube', query: 'lofi' });
  for (const no of ['search for restaurants in Goa', 'search for swimming in goggles', 'find hotels in Hosur', 'search for tests in cricket']) expect([no, parseAppSearch(no)]).toEqual([no, null]);
  expect([webWords('search for Virat Kohli in googl5'), webWords('search lofi on youtube'), webWords('how are you')]).toEqual(['Virat Kohli', null, null]);
});

test('understands search and play', () => {
  const beast = { app: 'youtube', query: 'mr beast', play: true };
  expect(parseAppSearch('Search for mr beast in YouTube and play it')).toEqual(beast);
  expect(parseAppSearch('open youtube and search for mr beast and play the first video')).toEqual(beast);
  expect(parseAppSearch('open and search for mr beast in youtube and play it')).toEqual(beast);
  expect(parseAppSearch('play mr beast on youtube')).toEqual(beast);
  expect(parseAppSearch('search for romeo and juliet on youtube')).toEqual({ app: 'youtube', query: 'romeo and juliet' });
});

test('picks the first real video', () => {
  const items = ['Filters', 'Sponsored - Shop - 30 seconds - play video', 'I Built a City - 20 minutes - MrBeast - play video'].map(label => ({ label }));
  expect(firstVideo(items)?.label).toContain('I Built a City');
  expect(firstVideo([{ label: 'Home' }])).toBeNull();
  // Read from YouTube on a tablet.
  const real = ['Go to channel', 'Subscribe to MrBeast.', 'Go to post detail', 'Drive Around Earth In Lamborghini, Keep It! – 49 minutes, 40 seconds – Go to channel MrBeast – MrBeast, verified - 13\u00a0crore views - 13 days ago – play', 'Action menu'].map(label => ({ label }));
  expect(firstVideo(real)).toBe(real[3]);
  // How a phone on the earlier version passes the request on.
  expect(parseAppSearch('open and search for mr beast in YouTube and play it')).toEqual({ app: 'youtube', query: 'mr beast', play: true });
});

test('reads videos and picks from a list', () => {
  expect(readVideo('A - B, the story – 1 hour, 4 minutes – Go to channel X – play')).toEqual({
    title: 'A - B, the story',
    length: '1 h 4 min',
  });
  expect(readVideo('Subscribe to MrBeast.')).toBeNull();
  expect(parsePick('play 2')).toEqual({ index: 1 });
  expect(parsePick('play the third one')).toEqual({ index: 2 });
  expect(parsePick('2nd video')).toEqual({ index: 1 });
  expect(parsePick('play the lamborghini one')).toEqual({ words: 'lamborghini' });
  for (const p of ['play music', 'what is 2', 'play 20 questions', 'open Brave']) expect(parsePick(p)).toBeNull();
  expect(listedVideos('Videos for **x**:\n\n1. A (2 min)\n2. B (3 min)\n\nSay')).toEqual([1, 2]);
  expect(listedVideos('1. not a list')).toEqual([]);
});

test('leaves other searches alone', () => {
  for (const p of ['search for restaurants in Chennai', 'open Brave', 'search the web for news', 'find my photos on Monday']) {
    expect(parseAppSearch(p)).toBeNull();
  }
});

test('finds the app and builds a safe address', () => {
  const apps = [{ label: 'Brave', packageName: 'com.brave.browser' }, { label: 'Notes', packageName: 'com.notes' }];
  expect(findSearchApp('brae', apps)?.packageName).toBe('com.brave.browser');
  expect(findSearchApp('browser', apps)).toBeNull();
  expect(findSearchApp('netflix', apps)).toBeUndefined();
  expect(searchUrl('a&b c', 'com.brave.browser')).toBe('https://search.brave.com/search?q=a%26b%20c');
  expect(searchUrl('x', 'com.notes')).toBeNull();
});

test('works on the tablet from the phone', () => {
  const tab = { id: 'abcdef0123456789', name: 'Tab', url: 'http://10.0.0.2:1', control: true };
  expect(parseLinkedCommand('open brave and search for cricket on my tablet', [tab])?.command).toEqual({
    kind: 'forward_prompt',
    prompt: 'open brave and search for cricket',
  });
});

test('finds results in an app without a search address', () => {
  expect(parseAppSearch('search for naruto in crunchyroll')).toEqual({ app: 'crunchyroll', query: 'naruto' });
  expect(parseAppSearch('open crunchyroll and search naruto and play it')).toEqual({ app: 'crunchyroll', query: 'naruto', play: true });
  const before = ['Home', 'My Lists', 'Browse', 'Search'];
  const after = [...before, 'Clear', 'Top Results', 'Naruto', 'Naruto Shippuden', 'Boruto: Naruto Next Generations'];
  expect(searchResults(before, after, 'naruto')).toEqual(['Naruto', 'Naruto Shippuden', 'Boruto: Naruto Next Generations']);
  expect(searchResults(before, before, 'naruto')).toEqual([]);
  expect(listedVideos('Results for **naruto** in **Crunchyroll**:\n\n1. Naruto\n2. Naruto Shippuden')).toEqual([1, 2]);
  for (const l of ['Start Watching S1 E1', 'Continue Watching E5', 'Play', 'Watch now']) expect(START_RE.test(l)).toBe(true);
  for (const l of ['Start free trial', 'Playlist', 'Add to list']) expect(START_RE.test(l)).toBe(false);
});

test('tells a search box from other buttons and message boxes', () => {
  for (const l of ['Search', 'Search settings', 'Search shows, movies']) expect(isSearchLabel(l)).toBe(true);
  for (const l of ['Send feedback about search', 'Voice search', 'Clear search', 'Search help', 'Research']) expect(isSearchLabel(l)).toBe(false);
  const box = (label: string, centerY: number, editable = true) => ({ label, centerY, editable });
  expect(findSearchBox([box('Message', 900), box('Search', 80)])?.label).toBe('Search');
  expect(findSearchBox([box('naruto', 300), box('battery', 80), box('Search', 20, false)])?.label).toBe('battery');
  expect(findSearchBox([box('Message', 900), box('Add a comment', 400)])).toBeNull();
});

test('YouTube gets a fresh address each time, and Shorts are not read as long videos', () => {
  expect(searchUrl('lofi & chill', 'com.google.android.youtube')).toMatch(/search_query=lofi%20%26%20chill&n=\d+$/);
  expect(readVideo('Matar Paneer, Indian ASMR World, Verified - 16 thousand views - 51 minutes ago - play Short')).toBeNull();
  expect(readVideo('Lofi mix - 51 minutes - Go to channel - 2 hours ago - play video')).toEqual({ title: 'Lofi mix', length: '51 min' });
  expect(parsePick('play 9')).toEqual({ index: 8 });
  expect(parsePick('play 0')).toBeNull();
});

test('asks for more after a list', () => {
  for (const p of ['Scroll some more', 'show more', 'scroll more', 'Show me more videos', 'more videos please', 'next ones', 'show other movies']) expect(asksMore(p)).toBe(true);
  for (const p of ['next', 'more', 'scroll down', 'tell me more about lofi', 'show more about my day', 'play more']) expect(asksMore(p)).toBe(false);
  expect(listedVideos('More videos for **x**:\n\n6. A (2 min)\n10. B (3 min)')).toEqual([6, 10]);
});
