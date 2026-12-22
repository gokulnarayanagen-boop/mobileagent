/** Short commands for the device itself: back, home, volume up, which app is open. */
export type ScreenControl =
  | { kind: 'press'; action: 'back' | 'home' | 'recents' | 'lock' | 'screenshot' }
  | { kind: 'media'; action: 'pause' | 'resume' }
  | { kind: 'front_app' }
  | { kind: 'volume_step'; up: boolean }
  | { kind: 'open_site'; url: string }
  | { kind: 'type'; text: string };

export function parseScreenControl(raw: string): ScreenControl | null {
  const p = raw
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/^(?:(?:hey|ok)\s+dex[,\s]+)?(?:(?:can|could|will|would)\s+you\s+)?(?:please\s+)?/i, '')
    .replace(/\s+(?:please|right\s+now|now)$/i, '');
  if (/^(?:go|press)\s+back$/i.test(p)) return { kind: 'press', action: 'back' };
  if (/^(?:(?:go|press)\s+(?:to\s+)?(?:the\s+)?home(?:\s+screen)?|close\s+(?:the|this)\s+app|close\s+app)$/i.test(p)) {
    return { kind: 'press', action: 'home' };
  }
  if (/^(?:show|open)\s+(?:the\s+)?recent\s+apps$/i.test(p)) return { kind: 'press', action: 'recents' };
  if (/^(?:pause|resume)$/i.test(p)) return { kind: 'media', action: p.toLowerCase() as 'pause' | 'resume' };
  if (/^lock\s+(?:(?:the|my|this)\s+)?(?:screen|device|phone|mobile)$/i.test(p)) return { kind: 'press', action: 'lock' };
  if (/^(?:(?:take|capture|get|grab)\s+(?:a\s+|the\s+)?)?screen\s?shot$|^capture\s+(?:(?:the|my|this)\s+)?screen$/i.test(p)) return { kind: 'press', action: 'screenshot' };
  if (/^(?:which|what)\s+app\s+is\s+(?:currently\s+)?(?:open(?:ed)?|running|on(?:\s+the)?\s+screen)(?:\s+currently)?$/i.test(p)) {
    return { kind: 'front_app' };
  }
  if (/^(?:(?:increase|raise|turn\s+up)\s+(?:the\s+)?volume|(?:turn\s+)?(?:the\s+)?volume\s+up)$/i.test(p)) {
    return { kind: 'volume_step', up: true };
  }
  if (/^(?:(?:decrease|lower|reduce|turn\s+down)\s+(?:the\s+)?volume|(?:turn\s+)?(?:the\s+)?volume\s+down)$/i.test(p)) {
    return { kind: 'volume_step', up: false };
  }
  const site = p.match(/^(?:open|go\s+to)\s+(https?:\/\/\S+|(?:[a-z0-9-]+\.)+(?:com|in|org|net|io|dev|app|ai|co|edu|gov)(?:\/\S*)?)$/i);
  if (site) {
    return { kind: 'open_site', url: /^https?:/i.test(site[1]) ? site[1] : `https://${site[1]}` };
  }
  const typed = p.match(/^type\s+(?!of\b)(.{1,300})$/i);
  if (typed) return { kind: 'type', text: typed[1].replace(/^["'“](.*)["'”]$/, '$1') };
  return null;
}
