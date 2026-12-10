import {
  isFactQuestion,
  parseCommons,
  parseWeather,
  parseWikiSummary,
  picturesSubject,
  officialPlaceName,
  describeResults,
  describeWeather,
  newsRegion,
  parseNewsRss,
  pickPlace,
  relevantTo,
  wantsCurrent,
  weatherPlace,
} from '../src/web/WebSearch';

describe('which source', () => {
  test('current things go to the news', () => {
    expect(wantsCurrent('today gold rate')).toBe(true);
    expect(wantsCurrent('latest news')).toBe(true);
    expect(wantsCurrent('price of iPhone 16 in India')).toBe(true);
    expect(wantsCurrent('Sundar Pichai')).toBe(false);
  });

  test('the place in a weather question', () => {
    expect(weatherPlace('weather in Chennai today')).toBe('Chennai');
    expect(weatherPlace('Bangalore weather')).toBe('Bangalore');
    expect(weatherPlace("what's the weather like in New Delhi tomorrow")).toBe('New Delhi');
    expect(weatherPlace('will it rain in Mumbai')).toBe('Mumbai');
    expect(weatherPlace('weather today')).toBeNull();
    expect(weatherPlace('today gold rate')).toBeNull();
  });

  test('a place in your own country first, then the biggest', () => {
    const places = [
      { name: 'Bangalore Town', latitude: 1, longitude: 1, country_code: 'PK', population: 5000 },
      { name: 'Bengaluru', latitude: 12.97, longitude: 77.59, country_code: 'IN', population: 8443675 },
    ];
    expect(pickPlace(places, 'IN')?.name).toBe('Bengaluru');
    expect(pickPlace(places, 'US')?.name).toBe('Bengaluru'); // none at home: biggest
  });

  test('renamed cities', () => {
    expect(officialPlaceName('Bangalore')).toBe('Bengaluru');
    expect(officialPlaceName('bombay')).toBe('Mumbai');
    expect(officialPlaceName('Chennai')).toBe('Chennai');
  });

  test('news edition from the SIM country, language from the phone', () => {
    expect(newsRegion('en-US', 'IN')).toEqual({ hl: 'en-IN', gl: 'IN', ceid: 'IN:en' });
    expect(newsRegion('ta-IN')).toEqual({ hl: 'ta-IN', gl: 'IN', ceid: 'IN:ta' });
  });
});

describe('reading results', () => {
  const rss = `<?xml version="1.0"?><rss><channel>
    <item><title>Gold Rate Today: 22K at ₹7,150 per gram &amp; more - The Economic Times</title>
      <link>https://news.google.com/rss/articles/abc</link>
      <pubDate>Thu, 10 Dec 2026 04:00:00 GMT</pubDate>
      <source url="https://economictimes.com">The Economic Times</source></item>
    <item><title><![CDATA[Silver steady]]></title><link>not a link</link></item>
  </channel></rss>`;

  test('Google News headlines with source and age', () => {
    const now = Date.parse('Thu, 10 Dec 2026 06:00:00 GMT');
    expect(parseNewsRss(rss, now)).toEqual([
      {
        title: 'Gold Rate Today: 22K at ₹7,150 per gram & more',
        url: 'https://news.google.com/rss/articles/abc',
        snippet: 'Gold Rate Today: 22K at ₹7,150 per gram & more',
        site: 'The Economic Times',
        age: '2 h ago',
        news: true,
      },
    ]);
  });

  test('headlines read as headlines', () => {
    const text = describeResults({
      query: 'today gold rate',
      removed: [],
      provider: 'basic',
      results: parseNewsRss(rss, Date.parse('Thu, 10 Dec 2026 06:00:00 GMT')),
    });
    expect(text).toContain('Latest on “today gold rate”');
    expect(text).toContain('The Economic Times, 2 h ago');
  });

  test('weather in one line', () => {
    expect(
      describeWeather('Chennai', {
        current: { temperature_2m: 29.4, weather_code: 3, relative_humidity_2m: 54 },
        daily: {
          temperature_2m_max: [30.2, 29],
          temperature_2m_min: [24.1, 22],
          precipitation_probability_max: [10, 0],
          weather_code: [3, 45],
        },
      }),
    ).toBe('Chennai now: 29°C, cloudy · today 24–30°C, 10% chance of rain · tomorrow 22–29°C, fog · humidity 54%');
  });

  test('encyclopedia hits that miss the question are dropped', () => {
    const r = (title: string) => ({ title, url: `https://x/${title}`, snippet: '', site: 'x' });
    expect(relevantTo('today gold rate', [r('Monetary policy'), r('Gold standard')]).map(x => x.title)).toEqual([
      'Gold standard',
    ]);
  });
});

describe('pictures and facts', () => {
  test('what to show pictures of', () => {
    expect(picturesSubject('show me pictures of Taj Mahal')).toBe('Taj Mahal');
    expect(picturesSubject('photos of a tiger')).toBe('tiger');
    expect(picturesSubject('Nellore beach images')).toBe('Nellore beach');
    expect(picturesSubject('weather in Nellore')).toBeNull();
  });

  test('Commons pictures: photos only, in search order', () => {
    const pics = parseCommons({
      query: {
        pages: {
          '2': { index: 2, title: 'File:Taj_at_night.jpg', imageinfo: [{ thumburl: 'https://upload/2.jpg', descriptionurl: 'https://commons/2', mime: 'image/jpeg' }] },
          '1': { index: 1, title: 'File:Taj-Mahal.png', imageinfo: [{ thumburl: 'https://upload/1.png', descriptionurl: 'https://commons/1', mime: 'image/png' }] },
          '3': { index: 3, title: 'File:Map.pdf', imageinfo: [{ thumburl: 'https://upload/3.jpg', mime: 'application/pdf' }] },
        },
      },
    });
    expect(pics).toEqual([
      { thumb: 'https://upload/1.png', title: 'Taj Mahal', page: 'https://commons/1' },
      { thumb: 'https://upload/2.jpg', title: 'Taj at night', page: 'https://commons/2' },
    ]);
  });

  test('Wikipedia summary with photo; disambiguation pages skipped', () => {
    expect(
      parseWikiSummary({
        type: 'standard',
        title: 'Sundar Pichai',
        extract: 'Pichai Sundararajan is …',
        thumbnail: { source: 'https://upload/sp.jpg' },
        content_urls: { mobile: { page: 'https://en.m.wikipedia.org/wiki/Sundar_Pichai' } },
      }),
    ).toEqual({
      title: 'Sundar Pichai',
      extract: 'Pichai Sundararajan is …',
      image: 'https://upload/sp.jpg',
      url: 'https://en.m.wikipedia.org/wiki/Sundar_Pichai',
    });
    expect(parseWikiSummary({ type: 'disambiguation', extract: 'may refer to' })).toBeNull();
  });

  test('fact questions', () => {
    expect(isFactQuestion('who is Sundar Pichai')).toBe(true);
    expect(isFactQuestion("what's photosynthesis")).toBe(true);
    expect(isFactQuestion('tell me about Nellore')).toBe(true);
    expect(isFactQuestion('what is my battery')).toBe(false);
    expect(isFactQuestion('send hi to amma')).toBe(false);
  });

  test('weather with icons', () => {
    const w = parseWeather('Nellore', {
      current: { temperature_2m: 29.2, weather_code: 0, relative_humidity_2m: 62 },
      daily: { temperature_2m_max: [29, 30], temperature_2m_min: [20, 21], precipitation_probability_max: [0, 10], weather_code: [0, 61] },
    });
    expect(w).toMatchObject({ place: 'Nellore', temp: 29, emoji: '☀️', min: 20, max: 29, rainChance: 0 });
    expect(w?.tomorrow).toEqual({ min: 21, max: 30, desc: 'light rain', emoji: '🌧️' });
  });
});
