/** Wikimedia turns away picture requests that don't name an app. The same general name as for searches; it says nothing about the user. */
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Mobile) MobileAgent/1.0' };

/** What <Image> needs to show a picture from the web. */
export const webPicture = (uri: string) => ({ uri, headers: HEADERS });
