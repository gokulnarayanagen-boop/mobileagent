import { extractA2UIFromText } from '../a2ui/engine';
import { ActivityLog, describeToolRun } from '../activity/ActivityLog';
import { buildAgenda, PlansStore } from '../plans/PlansStore';
import { parseTaskRequest } from '../plans/ScheduledTasks';
import { buildAgendaSurface, buildReminderSurface } from '../plans/planSurfaces';
import {
  parseDayRange,
  parseReminderRequest,
  parseWhen,
  REMINDER_INTENT,
  repeatLabel,
  whenLabel,
} from '../plans/timeParser';
import type { A2UIMessage, A2UIUserAction } from '../a2ui/types';
import { timerSurface } from '../demo/a2uiPresets';
import {
  llamaEngine,
  type LlamaEngineInterface,
  type LlamaMessage,
} from '../llm/LlamaEngine';
import {
  DeviceAgent,
  type CapturedNotificationInfo,
  type SmsMessageInfo,
} from '../native/DeviceAgent';
import {
  buildSystemPrompt,
  parseToolCalls,
  requiresApproval,
  TOOL_SPECS,
} from '../tools/ToolRegistry';
import {
  describePastChats,
  findMemoryToForget,
  parseMemoryIntent,
  parsePastChatIntent,
  type PastChatHit,
} from '../memory/MemoryBank';
import {
  askClaude,
  CloudError,
  cloudModelLabel,
  DEFAULT_CLOUD,
  looksHard,
} from '../cloud/CloudEngine';
import { NetSecrets, SECRET_CLOUD_KEY } from '../native/NetSecrets';
import {
  attachmentContext,
  attachmentMeta,
  defaultAttachmentPrompt,
  describeAttachmentsBasic,
} from '../attachments/Attachments';
import type {
  Attachment,
  ChatMessage,
  ChatSummary,
  MemoryItem,
  MemoryNote,
  RuntimeConfig,
  SourceLink,
  WebSearchSettings,
  ToolCallTrace,
  ToolPolicyItem,
  UserPreferences,
} from '../types/ui';
import {
  buildSearchQuery,
  DEFAULT_WEB_SEARCH,
  cityOffset,
  describeResults,
  isFactQuestion,
  searchNews,
  searchWeather,
  topHeadlines,
  picturesSubject,
  freshnessFor,
  looksLikePerson,
  nameCandidates,
  needsWebSearch,
  personalNames,
  resultsForModel,
  runWebSearch,
  sanitizeQuery,
  toSources,
  type WebSearchOutcome,
} from '../web/WebSearch';
import { describeQuote, fetchQuote, formatPrice, parseQuoteRequest, type Quote, type QuoteRequest } from '../web/Quotes';
import {
  buildFactSurface,
  buildQuoteSurface,
  buildPicturesSurface,
  buildWeatherSurface,
  buildWebSearchConfirmSurface,
  providerLabel,
} from '../web/webSurfaces';
import {
  buildSummaryRequest,
  cleanSummary,
  estimateTokens,
  fallbackSummary,
  mergeSameRole,
  planContext,
  REPLY_TOKENS,
} from './ContextWindow';
import {
  buildRealCallConfirmationSurface,
  buildRealDeviceControlSurface,
  buildRealInboxSurface,
  buildRealMessageDraftSurface,
  buildRealScreenSummarySurface,
  buildRealUiElementsSurface,
} from './RealSurfaceBuilder';
import { briefCity, buildMorningBrief, isBriefRequest } from '../brief/MorningBrief';
import { describeTime, describeTimeElsewhere, parseTimeQuestion } from './LocalAnswers';
import {
  fuzzyContacts,
  noticeFrom,
  parseReadRequest,
  parseReplyRequest,
  looksLikePhoneNumber,
  numberCameFromUser,
  parseCallRequest,
  parseMessageRequest,
  stripHonorifics,
  rankContacts,
  relationAliases,
  type ContactLike,
  type MessageChannel,
} from './MessageRequest';

export interface AgentCancelToken {
  cancelled: boolean;
}

export interface AgentTurnCallbacks {
  onToolTraceUpsert: (trace: ToolCallTrace) => void;
  onTextDelta: (fullText: string) => void;
  onA2UIMessages: (messages: A2UIMessage[], attachSurfaceId?: string) => void;
  onFollowUps?: (chips: string[]) => void;
  /** A memory was saved or forgotten during this turn (shown with Undo). */
  onMemoryNote?: (note: MemoryNote) => void;
  /** Older messages were folded into the chat's running summary. */
  onContextSummary?: (summary: ChatSummary) => void;
  /** Web pages this reply is based on. */
  onSources?: (sources: SourceLink[]) => void;
  /** A cloud model wrote this reply, e.g. "Claude Opus 5.5". */
  onCloudModel?: (label: string) => void;
  onComplete: () => void;
}

export interface AgentContext {
  preferences: UserPreferences;
  runtimeConfig: RuntimeConfig;
  toolPolicies: ToolPolicyItem[];
  /** The chat's stored summary of messages that no longer fit. */
  chatSummary?: ChatSummary | null;
  /** Temporary chat: no memory, no looking at other chats. */
  temporary?: boolean;
  /** 🌐 was switched on for this message. */
  forceWebSearch?: boolean;
  /** Photos / documents sent with this message (text already read). */
  attachments?: Attachment[];
  /** ✦ Smart answer switched on for this message. */
  smart?: boolean;
}

export interface AgentDeps {
  llm: LlamaEngineInterface;
  device: typeof DeviceAgent;
  maxSteps?: number;
}

function longDayName(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    'SUNDAY',
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
  ][d.getDay()];
}

let idCounter = 1;
export function nextAgentId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now()}_${idCounter}`;
}

function stripRawTagsForStreaming(text: string): string {
  return text
    .replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/gi, '')
    .replace(/<a2ui>[\s\S]*?(?:<\/a2ui>|$)/gi, '')
    .trim();
}

function extractRecipientAndBody(prompt: string): {
  recipient: string;
  body: string;
  channel: string;
} {
  const lower = prompt.toLowerCase();
  const channel = lower.includes('whatsapp')
    ? 'WhatsApp'
    : lower.includes('telegram')
      ? 'Telegram'
      : 'SMS';

  const toMatch = prompt.match(
    /(?:to|text|message|reply|call)\s+([A-Za-z0-9+][A-Za-z0-9+\s-]{0,24}?)(?=\s+(?:saying|that|about|:)|$)/i,
  );
  const recipient = toMatch ? toMatch[1].trim() : 'Contact';

  const sayMatch = prompt.match(/(?:saying|that|:)\s*["']?([^"']+)["']?$/i);
  const body = sayMatch ? sayMatch[1].trim() : '';

  return { recipient, body, channel };
}

function summarizeScreenTextToBullets(rawText: string): string[] {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 4);
  if (lines.length === 0) {
    return ['No readable text captured on the previous screen.'];
  }
  return lines.slice(0, 4).map(l => (l.length > 120 ? `${l.slice(0, 117)}…` : l));
}

export function createAgentOrchestrator(deps: AgentDeps) {
  /** > 0 while running a step the user explicitly approved. */
  let approvalDepth = 0;
  const { llm, device, maxSteps = 5 } = deps;

  async function executeToolWithTrace(
    toolName: string,
    args: Record<string, unknown>,
    callbacks: AgentTurnCallbacks,
  ): Promise<{ ok: boolean; result: unknown; error?: string }> {
    const traceId = nextAgentId('tool');
    const start = Date.now();
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName,
      args,
      status: 'running',
    });

    const spec = TOOL_SPECS[toolName];
    if (!spec) {
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName,
        args,
        status: 'error',
        durationMs: Date.now() - start,
        resultSummary: `Unknown tool: ${toolName}`,
      });
      return { ok: false, result: null, error: `Unknown tool: ${toolName}` };
    }

    // Remember settings before changing them so the Activity sheet can undo.
    let before: Record<string, unknown> | null = null;
    if (
      toolName === 'set_volume' ||
      toolName === 'set_brightness' ||
      toolName === 'set_flashlight'
    ) {
      before = (await device
        .getDeviceStatus()
        .catch(() => null)) as unknown as Record<string, unknown> | null;
    }

    const logRun = (run: { ok: boolean; result: unknown; error?: string }) => {
      try {
        const entry = describeToolRun(
          toolName,
          args,
          { ...run, before },
          approvalDepth > 0,
        );
        if (entry) ActivityLog.record(entry);
      } catch {
        // Logging must never break a tool run.
      }
    };

    try {
      const result = await spec.execute(args, device);
      logRun({ ok: true, result });
      const memory = (result as { memory?: MemoryItem } | null)?.memory;
      if (memory && toolName === 'save_memory') {
        callbacks.onMemoryNote?.({ kind: 'saved', item: memory });
      } else if (memory && toolName === 'forget_memory') {
        callbacks.onMemoryNote?.({ kind: 'forgot', item: memory });
      }
      const durationMs = Date.now() - start;
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName,
        args,
        status: 'success',
        durationMs,
        resultSummary: summarizeToolResult(toolName, result),
        resultJson: JSON.stringify(result, null, 2).slice(0, 2000),
      });
      return { ok: true, result };
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      logRun({ ok: false, result: null, error: message });
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName,
        args,
        status: 'error',
        durationMs: Date.now() - start,
        resultSummary: message,
      });
      return { ok: false, result: null, error: message };
    }
  }

  function summarizeToolResult(toolName: string, result: unknown): string {
    if (Array.isArray(result)) {
      return `Returned ${result.length} items`;
    }
    if (result && typeof result === 'object') {
      const obj = result as Record<string, unknown>;
      if (toolName === 'get_device_status' && typeof obj.batteryPct === 'number') {
        return `Battery ${obj.batteryPct}%, ${String(obj.networkType ?? '')}`;
      }
      if (toolName === 'read_screen_text') {
        return `Captured ${String(obj.appName || 'screen')}`;
      }
      if (toolName === 'search_past_chats' && typeof obj.found === 'number') {
        return obj.found === 1 ? 'Found 1 chat' : `Found ${obj.found} chats`;
      }
      if (toolName === 'save_memory') {
        return obj.saved ? 'Saved to memory' : 'Already remembered';
      }
    }
    return 'Completed';
  }

  /**
   * "Remember that…", "Forget…", "What do you know about me?" — handled the
   * same reliable way with or without a model. Returns true when answered.
   */
  async function runMemoryRoute(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    const intent = parseMemoryIntent(prompt);
    if (!intent) return false;

    if (ctx.temporary) {
      callbacks.onTextDelta(
        intent.kind === 'list'
          ? 'This is a temporary chat, so I’m not using your saved memories here.'
          : 'This is a temporary chat, so I won’t remember or change anything from it. Start a normal chat to save memories.',
      );
      return true;
    }

    if (intent.kind === 'list') {
      const list = ctx.preferences.memories;
      if (!ctx.preferences.memoryEnabled) {
        callbacks.onTextDelta(
          'Memory is turned off, so I’m not using anything saved. Turn on “Use memories in replies” in Personalize › Memory.',
        );
      } else if (list.length === 0) {
        callbacks.onTextDelta(
          'I don’t have anything saved about you yet. Say “Remember that…” and I’ll keep it for every chat.',
        );
      } else {
        callbacks.onTextDelta(
          `Here’s what I remember about you:\n\n${list
            .slice(0, 30)
            .map(m => `• ${m.text}`)
            .join('\n')}${list.length > 30 ? `\n…and ${list.length - 30} more` : ''}\n\nSay “Forget that…” to remove one.`,
        );
      }
      return true;
    }

    if (intent.kind === 'save') {
      const res = await executeToolWithTrace('save_memory', { text: intent.text }, callbacks);
      if (token.cancelled) return true;
      if (!res.ok) {
        if (res.error === 'Nothing to remember') return false;
        callbacks.onTextDelta(
          'Memory is turned off. Turn on “Use memories in replies” in Personalize › Memory, then ask again.',
        );
        return true;
      }
      const r = res.result as { saved: boolean; alreadyRemembered?: string };
      callbacks.onTextDelta(
        r.saved
          ? 'Got it. I’ll remember that in every chat.'
          : `I already remember that: “${r.alreadyRemembered}”.`,
      );
      return true;
    }

    // forget
    if (!findMemoryToForget(intent.query, ctx.preferences.memories)) {
      // "Forget the last answer, try again" is not about memory: let the model have it.
      if (llm.isLoaded()) return false;
      callbacks.onTextDelta(
        'I don’t have anything saved about that. Say “What do you remember about me?” to see everything.',
      );
      return true;
    }
    const res = await executeToolWithTrace('forget_memory', { query: intent.query }, callbacks);
    if (token.cancelled) return true;
    callbacks.onTextDelta(
      res.ok
        ? `Done. I’ve forgotten “${(res.result as { memory: MemoryItem }).memory.text}”.`
        : 'I couldn’t remove that memory just now.',
    );
    return true;
  }

  /** "What did we talk about yesterday?" without a model. */
  async function runPastChatsRoute(
    query: string,
    rangeLabel: string | null,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const res = await executeToolWithTrace(
      'search_past_chats',
      { query, when: rangeLabel ?? '' },
      callbacks,
    );
    if (token.cancelled) return;
    if (!res.ok) {
      callbacks.onTextDelta('I couldn’t search your earlier chats just now.');
      return;
    }
    const out = res.result as {
      chats: Array<{ title: string; when: string; lines: string[] }>;
    };
    const hits: PastChatHit[] = out.chats.map(c => ({
      sessionId: '',
      title: c.title,
      when: c.when,
      updatedAt: 0,
      snippets: c.lines,
    }));
    callbacks.onTextDelta(describePastChats(hits, query, rangeLabel));
  }

  /** One web search, shown as a step with the exact words sent, and logged. */
  async function webSearchStep(
    query: string,
    removed: string[],
    settings: WebSearchSettings,
    freshness: 'day' | 'week' | null,
    callbacks: AgentTurnCallbacks,
  ): Promise<WebSearchOutcome | null> {
    const traceId = nextAgentId('tool');
    const started = Date.now();
    const args: Record<string, unknown> = removed.length ? { query, keptPrivate: removed } : { query };
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'web_search', args, status: 'running' });
    const log = (ok: boolean, error?: string) => {
      try {
        const entry = describeToolRun(
          'web_search',
          { query, removed },
          { ok, result: null, error },
          approvalDepth > 0,
        );
        if (entry) ActivityLog.record(entry);
      } catch {
        // Logging must never break a search.
      }
    };
    try {
      const outcome = await runWebSearch(query, removed, settings, freshness);
      log(true);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'web_search',
        args,
        status: 'success',
        durationMs: Date.now() - started,
        resultSummary: `${outcome.results.length} results from ${providerLabel(settings.provider)}${
          removed.length ? ` · kept private: ${removed.join(', ')}` : ''
        }`,
        resultJson: JSON.stringify(
          outcome.results.map(r => ({ title: r.title, url: r.url })),
          null,
          2,
        ).slice(0, 2000),
      });
      return outcome;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      log(false, message);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'web_search',
        args,
        status: 'error',
        durationMs: Date.now() - started,
        resultSummary: message,
      });
      callbacks.onTextDelta(`I couldn’t search the web: ${message}.`);
      return null;
    }
  }

  /** Question → search words, with names, numbers and emails taken out. */
  async function prepareSearch(prompt: string, ctx: AgentContext) {
    const raw = buildSearchQuery(prompt) || prompt.trim();
    const names = personalNames(ctx.preferences);
    const known = new Set(names.map(n => n.toLowerCase()));
    for (const cand of nameCandidates(raw)) {
      if (known.has(cand.toLowerCase())) continue;
      try {
        const hits = await device.searchContacts(cand, 3);
        if (hits.some(h => looksLikePerson(h.name, cand))) {
          names.push(cand);
          known.add(cand.toLowerCase());
        }
      } catch {
        // No contacts access: names from memory and the profile still apply.
      }
    }
    return { ...sanitizeQuery(raw, names), freshness: freshnessFor(prompt) };
  }

  async function runWebRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    settings: WebSearchSettings,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const prep = await prepareSearch(prompt, ctx);
    if (token.cancelled) return;
    if (!prep.query) {
      callbacks.onTextDelta(
        'After keeping your personal details private there was nothing left to search for. Try asking with more general words.',
      );
      return;
    }
    if (requiresApproval('web_search', ctx.toolPolicies)) {
      const sid = nextAgentId('surf_web');
      callbacks.onTextDelta('Is it okay to search the web for this?');
      callbacks.onA2UIMessages(
        buildWebSearchConfirmSurface(sid, {
          query: prep.query,
          removed: prep.removed,
          prompt,
          provider: providerLabel(settings.provider),
        }),
        sid,
      );
      return;
    }
    await answerWithWeb(
      prompt,
      history,
      ctx,
      settings,
      prep.query,
      prep.removed,
      prep.freshness,
      token,
      callbacks,
    );
  }

  async function answerWithWeb(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    settings: WebSearchSettings,
    query: string,
    removed: string[],
    freshness: 'day' | 'week' | null,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const outcome = await webSearchStep(query, removed, settings, freshness, callbacks);
    if (!outcome || token.cancelled) return;
    if (outcome.results.length > 0) callbacks.onSources?.(toSources(outcome));

    // Quick answers: no need to wait for the model.
    if (outcome.kind === 'weather' && outcome.weather) {
      const w = outcome.weather;
      const today =
        w.min != null && w.max != null
          ? ` Today ${w.min}–${w.max}°C${w.rainChance != null ? `, ${w.rainChance}% chance of rain` : ''}.`
          : '';
      const plain = `${w.emoji} **${w.place}:** ${w.temp}°C and ${w.desc} right now.${today}`;
      const sid = nextAgentId('surf_weather');
      callbacks.onA2UIMessages(buildWeatherSurface(sid, w), sid);
      const tomorrow = w.tomorrow
        ? ` Tomorrow ${w.tomorrow.min}–${w.tomorrow.max}°C, ${w.tomorrow.desc}.`
        : '';
      await speak(
        prompt,
        history,
        ctx,
        token,
        callbacks,
        `Live weather (Open-Meteo): ${w.place} now ${w.temp}°C, ${w.desc}.${today}${tomorrow}${w.humidity != null ? ` Humidity ${w.humidity}%.` : ''}`,
        plain,
      );
      return;
    }
    if (outcome.kind === 'pictures' && outcome.pictures?.length) {
      const subject = picturesSubject(outcome.query) ?? outcome.query;
      callbacks.onTextDelta(`Here are pictures of ${subject}. Tap one to open it.`);
      const sid = nextAgentId('surf_pics');
      callbacks.onA2UIMessages(buildPicturesSurface(sid, subject, outcome.pictures), sid);
      return;
    }
    if (outcome.kind === 'news') {
      if (llm.isLoaded() && outcome.results.length > 0) {
        // A real answer in its own words, from the headlines (no page reads, so it's quick).
        await runLocalLlmMode(prompt, history, ctx, token, callbacks, {
          extraContext: resultsForModel(outcome),
        });
        return;
      }
      callbacks.onTextDelta(describeResults(outcome));
      return;
    }
    const fact = outcome.fact;
    const showFact = () => {
      if (!fact?.image) return;
      const sid = nextAgentId('surf_fact');
      callbacks.onA2UIMessages(buildFactSurface(sid, fact), sid);
    };

    if (llm.isLoaded() && (outcome.results.length > 0 || outcome.answer)) {
      showFact();
      // Read the top page for detail (same private, cookie-free request);
      // a Wikipedia summary already is that detail.
      let pageText: string | undefined = fact?.extract;
      const top = outcome.results[0];
      if (top && !pageText) {
        const page = await executeToolWithTrace('fetch_url', { url: top.url }, callbacks);
        if (token.cancelled) return;
        if (page.ok) pageText = (page.result as { text?: string }).text;
      }
      await runLocalLlmMode(prompt, history, ctx, token, callbacks, {
        extraContext: resultsForModel(outcome, pageText),
      });
      return;
    }
    if (fact) {
      // Without a model: Wikipedia's own summary, with the photo.
      const words = fact.extract.length > 600 ? `${fact.extract.slice(0, 599).trimEnd()}…` : fact.extract;
      callbacks.onTextDelta(`${words} [1]`);
      showFact();
      return;
    }
    callbacks.onTextDelta(describeResults(outcome));
  }

  /** Reminders and calendar, understood without an AI model. */
  /** "Every morning at 8, brief me": a task that runs on its own later. */
  /**
   * Who a message or call goes to. A number counts only if the user typed it;
   * otherwise the name is looked up in contacts. The model never picks a number.
   */
  async function resolveRecipient(
    who: { name?: string; number?: string },
    userTexts: string[],
    callbacks: AgentTurnCallbacks,
  ): Promise<{ name: string; number: string; note: string; matches?: ContactLike[]; certain?: boolean }> {
    const rawName = (who.name ?? '').trim();
    const rawNumber = (who.number ?? '').trim();
    if (rawNumber && numberCameFromUser(rawNumber, userTexts)) {
      return { name: rawName || rawNumber, number: rawNumber, note: '', certain: true };
    }
    if (looksLikePhoneNumber(rawName) && numberCameFromUser(rawName, userTexts)) {
      return { name: rawName, number: rawName, note: '', certain: true };
    }
    const name = looksLikePhoneNumber(rawName) ? '' : stripHonorifics(rawName);
    if (!name) {
      return { name: '', number: '', note: 'Who should I send it to? Tap Choose contact, or type a name or number in To.' };
    }
    const found = await findContacts(name, callbacks);
    if (found.error) {
      return {
        name,
        number: '',
        note: found.noPermission
          ? `I can't search your contacts without permission. Tap Choose contact to pick ${name}, or allow Contacts in Phone access & safety.`
          : `I couldn't look up ${name}. Tap Choose contact, or type the number in To.`,
      };
    }
    const ranked = found.matches;
    const best = ranked[0];
    if (!best) {
      return { name, number: '', note: `I couldn't find "${name}" in your contacts. Tap Choose contact, or type the number in To.` };
    }
    // Several different people as good as the best one: let the user pick.
    const tied = ranked.filter(r => r.score === best.score);
    const ambiguous = new Set(tied.map(r => r.name.trim().toLowerCase())).size > 1;
    return {
      name: best.name,
      number: best.phoneNumber,
      note: ambiguous ? 'More than one contact matches. Pick the right one on the card.' : '',
      matches: ambiguous ? ranked : undefined,
      // Sure enough to send without a card: one person, by name or family word,
      // not a spelling guess.
      certain: !ambiguous && best.score <= 3,
    };
  }

  /**
   * Contacts for a name, best first. Asks for the Contacts permission the
   * first time, and also tries family words ("amma" → Mom, Mummy, Maa).
   */
  async function findContacts(
    name: string,
    callbacks: AgentTurnCallbacks,
  ): Promise<{ matches: ReturnType<typeof rankContacts>; error?: string; noPermission?: boolean }> {
    const search = (query: string) =>
      executeToolWithTrace('search_contacts', { query, limit: 6 }, callbacks);
    let res = await search(name);
    if (!res.ok && /permission/i.test(res.error ?? '')) {
      // Android's own "Allow Dex to access your contacts?" prompt.
      const status = await device.requestRuntimePermissions(['contacts']).catch(() => null);
      if (!status?.contacts) return { matches: [], error: res.error, noPermission: true };
      res = await search(name);
    }
    if (!res.ok) return { matches: [], error: res.error };
    const all: ContactLike[] = Array.isArray(res.result) ? [...(res.result as ContactLike[])] : [];
    const aliases = relationAliases(name);
    // A real name match wins; family words only when the name itself found nothing exact.
    const direct = rankContacts(name, all);
    if (!direct.length || direct[0].score > 1) {
      // Quietly: one "searched contacts" step is enough to show.
      for (const alias of aliases.slice(0, 6)) {
        const more = await device.searchContacts(alias, 6).catch(() => [] as ContactLike[]);
        if (Array.isArray(more)) all.push(...more);
      }
    }
    const ranked = rankContacts(name, all, aliases);
    if (ranked.length > 0) return { matches: ranked };
    // Spelled differently in contacts (Yugender / Yugendher): compare by sound.
    const everyone = await device.searchContacts('', 5000).catch(() => [] as ContactLike[]);
    return { matches: fuzzyContacts(name, Array.isArray(everyone) ? everyone : []) };
  }

  /** "Brief me": weather, gold, news, today's plans and messages, no model needed. */
  async function runBriefRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const web = { ...DEFAULT_WEB_SEARCH, ...(ctx.preferences.webSearch ?? {}) };
    const online = web.enabled;
    const traceId = nextAgentId('tool');
    const started = Date.now();
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'morning_brief', args: {}, status: 'running' });
    const brief = await buildMorningBrief(
      { city: briefCity(ctx.preferences), name: ctx.preferences.displayName },
      {
        weather: async city => {
          if (!online) return null;
          logOutgoing(`Open-Meteo weather: ${city}`);
          return (await searchWeather(city))?.weather ?? null;
        },
        news: async q => {
          if (!online) return [];
          logOutgoing(`Google News: ${q}`);
          return searchNews(q);
        },
        topNews: async () => {
          if (!online) return [];
          logOutgoing('Google News: top stories');
          return topHeadlines();
        },
        agenda: async () => {
          const end = new Date();
          end.setHours(24, 0, 0, 0);
          const { items } = await buildAgenda(Date.now(), end.getTime());
          return items
            .filter(i => !('done' in i && i.done))
            .map(i => `${i.title} at ${i.timeLabel}`);
        },
        notifications: async () => {
          const list = await device.getRecentNotifications(undefined, 30);
          return Array.isArray(list) ? list : [];
        },
      },
    );
    if (token.cancelled) return;
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName: 'morning_brief',
      args: {},
      status: 'success',
      durationMs: Date.now() - started,
    });
    if (brief.sources.length) callbacks.onSources?.(brief.sources);
    await speak(
      prompt,
      history,
      ctx,
      token,
      callbacks,
      `The user's brief for today:\n${brief.text}\nRetell it as a short, friendly brief with the same facts and keep the [n] citations.`,
      brief.text,
    );
  }

  /** Notifications from one person, newest first. */
  async function noticesFrom(name: string): Promise<CapturedNotificationInfo[]> {
    const list = await device.getRecentNotifications(undefined, 60).catch(() => [] as CapturedNotificationInfo[]);
    return (Array.isArray(list) ? list : [])
      .filter(n => noticeFrom(name, n.title))
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  function ago(ts: number): string {
    const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const h = Math.round(mins / 60);
    return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
  }

  /** "What did Amma say?": her latest messages from notifications, with Reply. */
  async function runReadFromRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    from: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const traceId = nextAgentId('tool');
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'get_recent_notifications', args: { from }, status: 'running' });
    const found = await noticesFrom(from);
    if (token.cancelled) return;
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName: 'get_recent_notifications',
      args: { from },
      status: 'success',
      resultSummary: `${found.length} from ${from}`,
    });
    if (found.length === 0) {
      // Not in notifications: their texts (SMS), if Dex may read them.
      const sms = await executeToolWithTrace('read_sms', { limit: 20 }, callbacks);
      if (token.cancelled) return;
      const theirs = (sms.ok && Array.isArray(sms.result) ? (sms.result as SmsMessageInfo[]) : [])
        .filter(m => m.isInbox && noticeFrom(from, m.contactName || m.address))
        .slice(0, 3);
      if (theirs.length > 0) {
        callbacks.onTextDelta(
          theirs
            .map(m => `**${m.contactName || m.address}** · SMS, ${ago(m.timestamp)}\n${m.body}`)
            .join('\n\n'),
        );
        const sid = nextAgentId('surf_sms');
        callbacks.onA2UIMessages(buildRealInboxSurface(sid, [], theirs), sid);
        return;
      }
      callbacks.onTextDelta(
        `No recent messages from ${from}. Dex sees WhatsApp and other app messages that arrive while App notifications is on (not ones already opened or cleared), and texts if Messages is allowed in Phone access & safety.`,
      );
      return;
    }
    const lines = found.slice(0, 3).map(n => {
      const who = n.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '');
      const text = n.text.length > 400 ? `${n.text.slice(0, 399)}…` : n.text;
      return `**${who}** · ${n.appName}, ${ago(n.timestamp)}\n${text}`;
    });
    const canReply = found.some(n => n.canReply);
    const sid = nextAgentId('surf_inbox');
    callbacks.onA2UIMessages(buildRealInboxSurface(sid, found.slice(0, 3), []), sid);
    await speak(
      prompt,
      history,
      ctx,
      token,
      callbacks,
      `Latest messages from ${from} (from the phone's notifications):\n${lines.join('\n\n')}\nTell the user what ${from} said, in a sentence or two, without adding anything.${canReply ? ` Mention they can say "reply: …" to answer.` : ''}`,
      `${lines.join('\n\n')}${canReply ? `\n\nSay "reply: …" to answer ${from}.` : ''}`,
    );
  }

  /** "Reply to Amma: I'll call in 10 minutes": answer from her notification. */
  async function runReplyRoute(
    to: string,
    body: string,
    userTexts: string[],
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    autoSend = false,
  ): Promise<void> {
    const latest = (await noticesFrom(to)).find(n => n.canReply);
    if (token.cancelled) return;
    if (latest) {
      const who = latest.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '');
      if (autoSend) {
        const res = await executeToolWithTrace(
          'reply_to_notification',
          { key: latest.key, message: body, recipient: who, appName: latest.appName },
          callbacks,
        );
        if (res.ok) {
          callbacks.onTextDelta(`✓ Replied to ${who} on ${latest.appName}: “${body}”`);
          return;
        }
      }
      callbacks.onTextDelta(`Reply to ${who} on ${latest.appName}? Check it and tap Send Now.`);
      const sid = nextAgentId('surf_draft');
      callbacks.onA2UIMessages(
        buildRealMessageDraftSurface(sid, {
          recipient: who,
          notificationKey: latest.key,
          channel: latest.appName,
          body,
        }),
        sid,
      );
      return;
    }
    // No message to answer: start a new WhatsApp message instead.
    await draftMessage(
      { recipient: to, body, channel: 'WhatsApp' },
      userTexts,
      token,
      callbacks,
      `There's no recent message from ${to} to reply to, so here's a new WhatsApp message.`,
      autoSend,
    );
  }

  /** "reply: ok" with no name: whoever the last read or reply was about. */
  function lastPerson(history: ChatMessage[]): string | null {
    for (let i = history.length - 1; i >= 0; i--) {
      const m = history[i];
      if (m.role !== 'user') continue;
      const read = parseReadRequest(m.text ?? '');
      if (read) return read.from;
      const reply = parseReplyRequest(m.text ?? '');
      if (reply?.to) return reply.to;
      const msg = parseMessageRequest(m.text ?? '');
      if (msg) return msg.recipient;
    }
    return null;
  }

  /**
   * The reply itself: with a model loaded, the model writes it from the facts
   * Dex gathered (a real chatbot answer); without one, the plain text.
   */
  async function speak(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    facts: string,
    fallback: string,
  ): Promise<void> {
    if (!llm.isLoaded()) {
      callbacks.onTextDelta(fallback);
      return;
    }
    await runLocalLlmMode(prompt, history, ctx, token, callbacks, {
      extraContext: `${facts}\nAnswer the user naturally and briefly from these facts only. Do not call any tools.`,
    });
  }

  /** Every request that leaves the phone goes in the Activity log. */
  function logOutgoing(what: string, ok = true, error?: string) {
    try {
      const entry = describeToolRun('web_search', { query: what, removed: [] }, { ok, result: null, error }, false);
      if (entry) ActivityLog.record(entry);
    } catch {
      // Logging must never break an answer.
    }
  }

  /** "Sensex value", "Reliance share price", "dollar rate": the live price. */
  async function runQuoteRoute(
    prompt: string,
    history: ChatMessage[],
    req: QuoteRequest,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    if ('company' in req) {
      // A company name, never a person's: checked against profile, memories and contacts.
      const prep = await prepareSearch(req.company, ctx);
      if (prep.removed.length > 0 || !prep.query) return false;
    }
    const traceId = nextAgentId('tool');
    const started = Date.now();
    const label = 'symbol' in req ? req.name : req.company;
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'live_price', args: { what: label }, status: 'running' });
    let quote: Quote | null = null;
    try {
      quote = await fetchQuote(req);
      logOutgoing(`Yahoo Finance: ${'symbol' in req ? req.symbol : req.company}`);
    } catch (e) {
      logOutgoing(`Yahoo Finance: ${'symbol' in req ? req.symbol : req.company}`, false, e instanceof Error ? e.message : String(e));
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'live_price',
        args: { what: label },
        status: 'error',
        durationMs: Date.now() - started,
        resultSummary: e instanceof Error ? e.message : String(e),
      });
      return false;
    }
    if (token.cancelled) return true;
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName: 'live_price',
      args: { what: label },
      status: quote ? 'success' : 'error',
      durationMs: Date.now() - started,
      resultSummary: quote ? `${quote.name} ${quote.price}` : 'not found',
    });
    if (!quote) return false;
    const d = describeQuote(quote);
    const range =
      quote.dayLow != null && quote.dayHigh != null
        ? `Today's range ${formatPrice(quote.dayLow, quote.symbol.startsWith('^') ? '' : quote.currency)} – ${formatPrice(quote.dayHigh, quote.symbol.startsWith('^') ? '' : quote.currency)}`
        : undefined;
    const sid = nextAgentId('surf_quote');
    callbacks.onA2UIMessages(buildQuoteSurface(sid, { name: quote.name, ...d, range }), sid);
    await speak(
      prompt,
      history,
      ctx,
      token,
      callbacks,
      `Live price (Yahoo Finance): ${quote.name} ${d.headline}, ${d.change}. ${d.when}.${range ? ` ${range}.` : ''}`,
      `**${quote.name}: ${d.headline}**, ${d.change}. ${d.when}.`,
    );
    return true;
  }

  /** "Call Yugendher sir": find them, then the card to check and call. */
  async function draftCall(
    recipient: string,
    userTexts: string[],
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    lead?: string,
    autoCall = false,
  ): Promise<void> {
    const who = await resolveRecipient({ name: recipient }, userTexts, callbacks);
    if (token.cancelled) return;
    if (autoCall && who.certain && who.number) {
      const res = await executeToolWithTrace('make_call', { phoneNumber: who.number, contactName: who.name }, callbacks);
      if (res.ok) {
        callbacks.onTextDelta(`📞 Calling ${who.name} (${who.number}).`);
        return;
      }
    }
    const text = who.number
      ? `${lead ? `${lead}\n\n` : ''}Call ${who.name} (${who.number})? Tap Call Now.${who.note ? `\n\n${who.note}` : ''}`
      : who.note;
    callbacks.onTextDelta(text);
    const sid = nextAgentId('surf_call');
    callbacks.onA2UIMessages(
      buildRealCallConfirmationSurface(sid, who.name || recipient, who.number, who.matches ?? []),
      sid,
    );
  }

  /**
   * Send without a card (the user turned off asking). True when it went out,
   * or WhatsApp was left open for the last tap.
   */
  async function sendNow(
    who: { name: string; number: string },
    body: string,
    channel: MessageChannel,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    if (channel === 'Telegram') return false;
    if (channel === 'SMS') {
      const res = await executeToolWithTrace('send_sms', { phoneNumber: who.number, message: body, contactName: who.name }, callbacks);
      if (!res.ok) {
        callbacks.onTextDelta(`I couldn't send it: ${res.error ?? 'the text failed'}.`);
        return true;
      }
      callbacks.onTextDelta(`✓ Sent to ${who.name} (${who.number}) by SMS: “${body}”`);
      return true;
    }
    // WhatsApp: reply from their latest message if there is one (stays in Dex).
    const recent = (await noticesFrom(who.name)).find(n => n.canReply && /whatsapp/i.test(n.packageName));
    if (recent) {
      const res = await executeToolWithTrace('reply_to_notification', { key: recent.key, message: body, recipient: who.name, appName: 'WhatsApp' }, callbacks);
      if (res.ok) {
        callbacks.onTextDelta(`✓ Sent to ${who.name} on WhatsApp: “${body}”`);
        return true;
      }
    }
    const res = await executeToolWithTrace('send_whatsapp', { phoneNumber: who.number, message: body, recipient: who.name }, callbacks);
    if (!res.ok) {
      callbacks.onTextDelta(`I couldn't open WhatsApp: ${res.error ?? 'unknown problem'}.`);
      return true;
    }
    const sent = !!(res.result as { sent?: boolean } | null)?.sent;
    callbacks.onTextDelta(
      sent
        ? `✓ Sent to ${who.name} on WhatsApp: “${body}”`
        : `WhatsApp is open with your message to ${who.name}. Tap Send there.\n\nTo have Dex press Send for you, turn on Screen reader & taps in Phone access & safety.`,
    );
    return true;
  }

  /** A message to someone: look them up, then send, or show the card to check first. */
  async function draftMessage(
    req: { recipient: string; number?: string; body: string; channel: MessageChannel | null },
    userTexts: string[],
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    lead?: string,
    autoSend = false,
  ): Promise<void> {
    const who = await resolveRecipient({ name: req.recipient, number: req.number }, userTexts, callbacks);
    if (token.cancelled) return;
    const channel = req.channel ?? 'SMS';
    // Asking is off and it's clearly this person: just send.
    if (autoSend && who.certain && who.number && req.body.trim()) {
      if (await sendNow(who, req.body.trim(), channel, callbacks)) return;
    }
    const to = who.number ? `${who.name} (${who.number})` : who.name || 'someone';
    const how =
      channel === 'WhatsApp'
        ? 'Check it, then tap Send Now: WhatsApp opens with it typed in, and you tap Send there.'
        : 'Check it, then tap Send Now.';
    const text = who.number
      ? `${lead ? `${lead}\n\n` : ''}Here's your ${channel} message to ${to}. ${how}`
      : who.note;
    callbacks.onTextDelta(who.number && who.note ? `${text}\n\n${who.note}` : text);
    const sid = nextAgentId('surf_draft');
    callbacks.onA2UIMessages(
      buildRealMessageDraftSurface(sid, {
        recipient: who.name || req.recipient,
        phoneNumber: who.number,
        channel,
        body: req.body,
        matches: who.matches,
      }),
      sid,
    );
  }

  function userTextsOf(history: ChatMessage[], prompt: string): string[] {
    return [...history.filter(m => m.role === 'user').map(m => m.text ?? ''), prompt];
  }

  async function runTaskRoute(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    const task = parseTaskRequest(prompt);
    if (!task) return false;
    if (ctx.temporary) {
      callbacks.onTextDelta(
        'Temporary chats can’t schedule tasks. Open a normal chat and ask again.',
      );
      return true;
    }
    const traceId = nextAgentId('tool');
    const args = { task: task.prompt, repeat: task.repeat };
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'schedule_task', args, status: 'running' });
    try {
      const { item, exact } = await PlansStore.add({
        title: task.title,
        dueAt: task.dueAt,
        repeat: task.repeat,
        prompt: task.prompt,
      });
      if (token.cancelled) return true;
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'schedule_task',
        args,
        status: 'success',
        resultSummary: `${repeatLabel(item.repeat)} · ${whenLabel(item.dueAt)}`,
      });
      const when = whenLabel(item.dueAt)
        .replace(' · ', ' at ')
        .replace(/^Today/, 'today')
        .replace(/^Tomorrow/, 'tomorrow');
      const repeatText =
        item.repeat === 'daily'
          ? ' and every day after that'
          : item.repeat === 'weekdays'
          ? ' and every weekday after that'
          : item.repeat === 'weekly'
          ? ' and every week after that'
          : '';
      callbacks.onTextDelta(
        `Scheduled. I’ll run “${task.prompt}” ${when}${repeatText}, and send you the answer as a notification. ` +
          'It runs with the phone locked too. You’ll find it in Plans, where you can delete it.' +
          (exact ? '' : '\n\nAndroid may run it a few minutes late. Allow exact alarms for Dex to make it run on time.'),
      );
      const sid = nextAgentId('surf_rem');
      callbacks.onA2UIMessages(buildReminderSurface(sid, item, { guessedTime: !task.hadTime }), sid);
      callbacks.onFollowUps?.([`${task.prompt} now`, 'Show my plans']);
    } catch (e: unknown) {
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'schedule_task',
        args,
        status: 'error',
        resultSummary: e instanceof Error ? e.message : String(e),
      });
      callbacks.onTextDelta('I couldn’t schedule that. Try again, or set it up in Plans.');
    }
    return true;
  }

  async function runPlansRoute(
    prompt: string,
    lower: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    const wantsReminder = REMINDER_INTENT.test(prompt);
    const wantsList = /\b(my reminders|list (?:my )?reminders|show (?:my )?reminders|what reminders)\b/.test(lower);
    const wantsCancel = /\b(cancel|delete|remove)\b.*\breminder\b/.test(lower);
    const wantsEvent =
      /\b(add|create|put|schedule|book)\b.*\b(event|meeting|appointment|calendar)\b/.test(lower);
    const wantsAgenda =
      /\b(what'?s on|whats on|what is on|my (plans|schedule|agenda|calendar|day)|agenda|schedule|plans for|what do i have|anything (on|planned)|am i free|busy)\b/.test(
        lower,
      );

    if (wantsCancel) {
      const q = prompt
        .replace(/.*\breminder(?:s)?\b\s*(?:to|for|about)?/i, '')
        .trim();
      const res = await executeToolWithTrace('cancel_reminder', { title: q }, callbacks);
      if (token.cancelled) return true;
      callbacks.onTextDelta(
        res.ok
          ? `Deleted the reminder “${(res.result as { title: string }).title}”.`
          : 'I couldn’t find that reminder. Open Plans to see them all.',
      );
      return true;
    }

    if (wantsReminder && !wantsList) {
      const parsed = parseReminderRequest(prompt);
      const res = await executeToolWithTrace(
        'create_reminder',
        { title: parsed.title, dueAt: parsed.dueAt, repeat: parsed.repeat },
        callbacks,
      );
      if (token.cancelled) return true;
      if (!res.ok) {
        callbacks.onTextDelta(`I couldn’t set that reminder: ${res.error ?? 'unknown error'}.`);
        return true;
      }
      const r = res.result as { id: string; exact: boolean };
      const item = PlansStore.find(r.id);
      if (item) {
        const sid = nextAgentId('surf_rem');
        callbacks.onTextDelta(
          parsed.hadTime
            ? `Done. I’ll remind you ${whenLabel(item.dueAt).replace(' · ', ' at ').replace(/^Today/, 'today').replace(/^Tomorrow/, 'tomorrow')}.`
            : `Done. I’ll remind you ${whenLabel(item.dueAt).replace(' · ', ' at ').replace(/^Today/, 'today').replace(/^Tomorrow/, 'tomorrow')}. You didn’t say when, so pick another time if you like.`,
        );
        callbacks.onA2UIMessages(
          buildReminderSurface(sid, item, { guessedTime: !parsed.hadTime }),
          sid,
        );
        if (!r.exact) {
          callbacks.onFollowUps?.(['Make reminders ring on time']);
        }
      }
      return true;
    }

    if (wantsEvent) {
      const { dueAt, rest } = parseWhen(prompt);
      const title =
        rest
          .replace(/\b(add|create|put|schedule|book)\b/gi, ' ')
          .replace(/\b(an?|the|my|to|in|on|calendar|event|meeting|appointment|called|named|for)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim() || 'Event';
      const nice = title.charAt(0).toUpperCase() + title.slice(1);
      const res = await executeToolWithTrace(
        'add_calendar_event',
        { title: nice, when: prompt, durationMinutes: /meeting|standup|call/i.test(prompt) ? 30 : 60 },
        callbacks,
      );
      if (token.cancelled) return true;
      callbacks.onTextDelta(
        res.ok
          ? `Added “${nice}” to your calendar for ${whenLabel(dueAt).replace(' · ', ' at ')}.`
          : res.error === 'Calendar access is off'
          ? 'I need calendar access to add events. Allow it and ask again.'
          : `I couldn’t add the event: ${res.error ?? 'unknown error'}.`,
      );
      if (!res.ok) {
        callbacks.onFollowUps?.(['Connect calendar']);
      }
      return true;
    }

    if (wantsList || wantsAgenda) {
      const range = wantsList && !/\b(today|tomorrow|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(lower)
        ? { ...parseDayRange('this week'), label: 'UPCOMING REMINDERS' }
        : parseDayRange(lower);
      const res = await executeToolWithTrace(
        'get_calendar_events',
        { range: wantsList ? 'this week' : lower },
        callbacks,
      );
      if (token.cancelled) return true;
      const { items, calendarConnected } = await buildAgenda(range.start, range.end);
      const shown = wantsList ? items.filter(i => i.kind === 'reminder') : items;
      const sid = nextAgentId('surf_agenda');
      const when = range.days > 1 ? 'this week' : range.label.startsWith(longDayName(0)) ? 'today' : range.label.startsWith(longDayName(1)) ? 'tomorrow' : 'that day';
      const first = shown.find(i => !i.done);
      const countWord = ['Nothing', 'One thing', 'Two things', 'Three things', 'Four things', 'Five things'][shown.length] ?? `${shown.length} things`;
      callbacks.onTextDelta(
        !res.ok
          ? 'I couldn’t read your plans just now.'
          : shown.length === 0
          ? `Nothing planned ${when}.${calendarConnected ? '' : ' Connect your calendar to include events.'}`
          : `${countWord} ${when}.${first ? ` The first is at ${first.timeLabel}.` : ''}`,
      );
      callbacks.onA2UIMessages(
        buildAgendaSurface(sid, range.label, shown, {
          calendarConnected,
          multiDay: range.days > 1,
        }),
        sid,
      );
      return true;
    }

    return false;
  }

  /** Reads a link and gives a quick extractive summary (Basic mode). */
  async function runLinkRoute(
    prompt: string,
    url: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const res = await executeToolWithTrace('fetch_url', { url }, callbacks);
    if (token.cancelled) return;
    if (!res.ok) {
      callbacks.onTextDelta(`I couldn’t open that link: ${res.error ?? 'no answer'}.`);
      return;
    }
    const page = res.result as { title: string; description: string; text: string; url: string };
    const sentences = (page.description ? `${page.description}. ` : '')
      .concat(page.text)
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map(x => x.trim())
      .filter(x => x.length > 50 && x.length < 300);
    const unique: string[] = [];
    for (const sentence of sentences) {
      if (!unique.some(u => u.slice(0, 40) === sentence.slice(0, 40))) unique.push(sentence);
      if (unique.length >= 4) break;
    }
    const wantsPoints = /key points|bullet|list/i.test(prompt);
    const header = page.title ? `**${page.title}**\n\n` : '';
    const body =
      unique.length === 0
        ? 'The page has little readable text.'
        : wantsPoints
        ? unique.map(u => `• ${u}`).join('\n')
        : unique.slice(0, 3).join(' ');
    callbacks.onTextDelta(
      `${header}${body}${
        llm.isLoaded() ? '' : '\n\nLoad an AI model for a real summary, translations and answers about the page.'
      }`,
    );
    callbacks.onFollowUps?.(['Remind me to read this tonight']);
  }

  async function runDirectNativeMode(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const lower = prompt.toLowerCase();
    const style = ctx.preferences.responseStyle;

    // 0. Plans first: "remind me to call Mom" must not place a call.
    if (await runPlansRoute(prompt, lower, token, callbacks)) {
      return;
    }

    // 0b. A shared or pasted link: read the page and summarize it.
    const urlMatch = prompt.match(/https?:\/\/[^\s<>"')]+/i);
    if (urlMatch) {
      await runLinkRoute(prompt, urlMatch[0], token, callbacks);
      return;
    }

    // 1. Morning Brief / Unread Messages / Inbox
    const briefing =
      lower.includes('morning brief') ||
      lower.includes('briefing') ||
      /\b(?:brief me|daily brief|evening brief|my day)\b/.test(lower);
    if (
      briefing ||
      lower.includes('unread') ||
      lower.includes('catch') ||
      lower.includes('messages') ||
      lower.includes('notification') ||
      lower.includes('sms') ||
      lower.includes('inbox')
    ) {
      if (lower.includes('screen')) {
        // Fall through to screen reader below
      } else {
        const notifRes = await executeToolWithTrace(
          'get_recent_notifications',
          { limit: 15 },
          callbacks,
        );
        if (token.cancelled) return;
        const notifications = Array.isArray(notifRes.result)
          ? (notifRes.result as CapturedNotificationInfo[])
          : [];

        const smsRes = await executeToolWithTrace(
          'read_sms',
          { limit: 8 },
          callbacks,
        );
        if (token.cancelled) return;
        const smsList = Array.isArray(smsRes.result)
          ? (smsRes.result as SmsMessageInfo[])
          : [];

        let deviceNote = '';
        if (briefing) {
          // Today's plans first: events and reminders still to come.
          try {
            const now = Date.now();
            const end = new Date();
            end.setHours(24, 0, 0, 0);
            const { items } = await buildAgenda(now, end.getTime());
            const left = items.filter(i => !('done' in i && i.done));
            if (left.length) {
              const shown = left
                .slice(0, 4)
                .map(i => `${i.title} at ${i.timeLabel}`)
                .join(', ');
              deviceNote += `Today: ${shown}${left.length > 4 ? ` and ${left.length - 4} more` : ''}. `;
            } else {
              deviceNote += 'Nothing else planned today. ';
            }
          } catch {
            // Calendar not available: carry on with messages.
          }
          if (token.cancelled) return;
          const devRes = await executeToolWithTrace(
            'get_device_status',
            {},
            callbacks,
          );
          if (devRes.ok && devRes.result && typeof devRes.result === 'object') {
            const st = devRes.result as { batteryPct?: number };
            if (typeof st.batteryPct === 'number') {
              deviceNote += `Battery is at ${st.batteryPct}%. `;
            }
          }
        }

        const total = notifications.length + smsList.length;
        const smsHint = smsRes.ok
          ? ''
          : ' (SMS access not granted — enable in Phone Access & Safety.)';
        const summary =
          total > 0
            ? style === 'concise'
              ? `${deviceNote}Found ${notifications.length} notifications and ${smsList.length} recent SMS.`
              : `${deviceNote}Found ${notifications.length} active notifications and ${smsList.length} recent SMS messages${smsHint} Tap any item below to reply:`
            : `${deviceNote}No unread notifications or SMS messages found right now${smsHint}`;

        callbacks.onTextDelta(summary);
        const sid = nextAgentId('surf_inbox');
        callbacks.onA2UIMessages(
          buildRealInboxSurface(sid, notifications, smsList),
          sid,
        );
        callbacks.onFollowUps?.(['Phone controls', 'Read screen']);
        return;
      }
    }

    // 2. Read Screen
    if (lower.includes('screen')) {
      const res = await executeToolWithTrace('read_screen_text', {}, callbacks);
      if (token.cancelled) return;
      if (!res.ok) {
        callbacks.onTextDelta(
          res.error ??
            'Enable Screen Reader & Actions in Phone Access & Safety to summarize other apps.',
        );
        return;
      }
      const info = res.result as {
        packageName: string;
        appName: string;
        text: string;
      };
      const bullets = summarizeScreenTextToBullets(info.text);
      callbacks.onTextDelta(
        info.text
          ? `Here is what was captured from ${info.appName || 'your last app'}:`
          : 'No text was captured yet. Open another app first, then switch back and tap Read screen.',
      );
      const sid = nextAgentId('surf_screen');
      callbacks.onA2UIMessages(
        buildRealScreenSummarySurface(sid, info, bullets),
        sid,
      );
      callbacks.onFollowUps?.(['Copy screen text', 'Phone controls']);
      return;
    }

    // 3. Send Message / Reply
    if (
      lower.includes('send ') ||
      lower.includes('text ') ||
      lower.includes('reply ') ||
      lower.includes('message ')
    ) {
      const { recipient, body, channel } = extractRecipientAndBody(prompt);
      let phoneNumber = '';
      if (/^[+\d\s()-]{6,}$/.test(recipient)) {
        phoneNumber = recipient;
      } else if (recipient && recipient !== 'Contact') {
        const res = await executeToolWithTrace(
          'search_contacts',
          { query: recipient, limit: 5 },
          callbacks,
        );
        if (res.ok && Array.isArray(res.result) && res.result.length > 0) {
          const match = res.result[0] as { name: string; phoneNumber: string };
          phoneNumber = match.phoneNumber;
        }
      }
      if (token.cancelled) return;

      callbacks.onTextDelta(
        phoneNumber
          ? `Drafted a ${channel} message to ${recipient} (${phoneNumber}). Review below before sending:`
          : `Drafted a ${channel} message to ${recipient}. Enter or confirm the recipient and tap Send Now:`,
      );
      const sid = nextAgentId('surf_draft');
      callbacks.onA2UIMessages(
        buildRealMessageDraftSurface(sid, {
          recipient,
          phoneNumber,
          channel,
          body,
        }),
        sid,
      );
      return;
    }

    // 4. Make a Phone Call
    if (lower.startsWith('call ') || lower.includes('phone call')) {
      const { recipient } = extractRecipientAndBody(prompt);
      let phoneNumber = /^[+\d\s()-]{6,}$/.test(recipient) ? recipient : '';
      if (!phoneNumber && recipient) {
        const res = await executeToolWithTrace(
          'search_contacts',
          { query: recipient, limit: 5 },
          callbacks,
        );
        if (res.ok && Array.isArray(res.result) && res.result.length > 0) {
          phoneNumber = (res.result[0] as { phoneNumber: string }).phoneNumber;
        }
      }
      if (token.cancelled) return;
      callbacks.onTextDelta(
        `Confirm the phone number below to call ${recipient}:`,
      );
      const sid = nextAgentId('surf_call');
      callbacks.onA2UIMessages(
        buildRealCallConfirmationSurface(sid, recipient, phoneNumber),
        sid,
      );
      return;
    }

    // 5. Device Status & Quick Controls
    if (
      lower.includes('battery') ||
      lower.includes('device') ||
      lower.includes('status') ||
      lower.includes('control') ||
      lower.includes('volume') ||
      lower.includes('brightness') ||
      lower.includes('flashlight') ||
      lower.includes('torch') ||
      lower.includes('phone')
    ) {
      if (lower.includes('flashlight on') || lower.includes('torch on')) {
        await executeToolWithTrace('set_flashlight', { enabled: true }, callbacks);
      } else if (lower.includes('flashlight off') || lower.includes('torch off')) {
        await executeToolWithTrace('set_flashlight', { enabled: false }, callbacks);
      }

      const res = await executeToolWithTrace('get_device_status', {}, callbacks);
      if (token.cancelled) return;
      if (!res.ok || !res.result) {
        callbacks.onTextDelta(res.error ?? 'Could not read device status.');
        return;
      }
      const status = res.result as Awaited<
        ReturnType<typeof device.getDeviceStatus>
      >;
      const availGb = (status.availRamBytes / 1024 ** 3).toFixed(1);
      callbacks.onTextDelta(
        `Battery is ${status.batteryPct}% (${status.isCharging ? 'charging' : 'on battery'}) with ${availGb} GB memory free. Adjust live controls below:`,
      );
      const sid = nextAgentId('surf_controls');
      callbacks.onA2UIMessages(
        buildRealDeviceControlSurface(sid, status),
        sid,
      );
      callbacks.onFollowUps?.(['Set a 15m timer', 'Summarize unread messages']);
      return;
    }

    // 6. Timer / Alarm
    if (lower.includes('timer')) {
      const minMatch = prompt.match(/(\d+)\s*(?:min|minute|m)/i);
      const duration = minMatch ? `${minMatch[1]}m` : '15m';
      callbacks.onTextDelta(
        `Configured a ${duration} countdown timer. Tap Start Timer below:`,
      );
      const sid = nextAgentId('surf_timer');
      callbacks.onA2UIMessages(timerSurface(sid, duration), sid);
      return;
    }

    if (lower.includes('alarm')) {
      const timeMatch = prompt.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
      let hour = timeMatch ? Number(timeMatch[1]) : 7;
      const minute = timeMatch && timeMatch[2] ? Number(timeMatch[2]) : 0;
      const ampm = timeMatch?.[3]?.toLowerCase();
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      const res = await executeToolWithTrace(
        'set_alarm',
        { hour, minute, label: 'Dex' },
        callbacks,
      );
      callbacks.onTextDelta(
        res.ok
          ? `Set an alarm for ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}.`
          : res.error ?? 'Could not set alarm.',
      );
      return;
    }

    // 7. Open App
    if (lower.startsWith('open ')) {
      const query = prompt.replace(/^open\s+/i, '').trim();
      const res = await executeToolWithTrace('open_app', { query }, callbacks);
      if (res.ok && res.result && typeof res.result === 'object') {
        const app = res.result as { label?: string };
        callbacks.onTextDelta(`Opened ${app.label ?? query}.`);
      } else {
        callbacks.onTextDelta(res.error ?? `Could not open ${query}.`);
      }
      return;
    }

    // 8. General conversation fallback when no GGUF model is loaded
    callbacks.onTextDelta(
      'Direct device tools are live (try "Check battery & controls", "Summarize unread messages", "Open WhatsApp", or "Set a 15m timer"). To chat freely offline with full AI reasoning, download & load a local model in Local Models.',
    );
    callbacks.onFollowUps?.([
      'Check battery & phone controls',
      'Summarize unread messages',
    ]);
  }

  async function runLocalLlmMode(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    extra: {
      extraContext?: string;
      /** What was found in attached files; goes before the question. */
      attachmentText?: string;
      /** Attached photos, for a model that can see. */
      images?: string[];
    } = {},
  ): Promise<void> {
    const systemPrompt = chatSystemPrompt(ctx.preferences, !!ctx.temporary);
    const blocked = blockedTools(ctx.preferences, !!ctx.temporary);
    let userContent = extra.extraContext ? `${prompt}\n\n[${extra.extraContext}]` : prompt;
    if (extra.attachmentText) {
      userContent = `${extra.attachmentText}\n\n${userContent}`;
    }

    // "What did we decide about X last week?" — look it up first, so even a
    // small model answers from the real chat instead of guessing.
    const past =
      ctx.temporary || extra.extraContext || extra.attachmentText
        ? null
        : parsePastChatIntent(prompt);
    if (past) {
      const found = await executeToolWithTrace(
        'search_past_chats',
        { query: past.query, when: past.range?.label ?? '' },
        callbacks,
      );
      if (token.cancelled) return;
      if (found.ok) {
        userContent = `${prompt}\n\n[From our earlier chats: ${JSON.stringify(found.result).slice(0, 2400)}]`;
      }
    }

    // Fit the chat into the memory window; fold older messages into a summary.
    const ctxLen = ctx.runtimeConfig.contextLength;
    const toolRoom = Math.min(700, Math.round(ctxLen * 0.12));
    // Each picture takes up to ~512 tokens (see LlamaEngine image_max_tokens).
    const imageTokens = (extra.images?.length ?? 0) * 560;
    const budget =
      ctxLen -
      REPLY_TOKENS -
      toolRoom -
      imageTokens -
      estimateTokens(systemPrompt) -
      estimateTokens(userContent);
    const plan = planContext(history, Math.max(0, budget), ctx.chatSummary);
    let summaryText = plan.summary?.text ?? null;
    if (plan.toSummarize.length > 0) {
      const traceId = nextAgentId('tool');
      const started = Date.now();
      const traceArgs = { messages: plan.toSummarize.length };
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'summarize_chat',
        args: traceArgs,
        status: 'running',
      });
      let next = '';
      try {
        const out = await llm.generate(
          buildSummaryRequest(summaryText, plan.toSummarize, ctxLen - 300),
          ctx.runtimeConfig,
          undefined,
          { maxTokens: 220, temperature: 0.2 },
        );
        next = cleanSummary(out.content || out.text);
      } catch {
        next = '';
      }
      if (token.cancelled) return;
      summaryText = next || fallbackSummary(summaryText, plan.toSummarize);
      callbacks.onContextSummary?.({
        text: summaryText,
        coversCount: plan.cut,
        coversUntilId: history[plan.cut - 1].id,
      });
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'summarize_chat',
        args: traceArgs,
        status: 'success',
        durationMs: Date.now() - started,
        resultSummary: `Summarized ${plan.toSummarize.length} earlier messages`,
      });
    }

    const messages: LlamaMessage[] = mergeSameRole([
      {
        role: 'system',
        content: summaryText
          ? `${systemPrompt}\n\nEarlier in this chat (summary):\n${summaryText}`
          : systemPrompt,
      },
      ...plan.window,
      {
        role: 'user',
        content: userContent,
        ...(extra.images?.length ? { images: extra.images } : null),
      },
    ]);

    for (let step = 0; step < maxSteps; step += 1) {
      if (token.cancelled) return;

      let streamedRaw = '';
      const genResult = await llm.generate(
        messages,
        ctx.runtimeConfig,
        tok => {
          if (token.cancelled) return;
          streamedRaw += tok;
          const visible = stripRawTagsForStreaming(streamedRaw);
          if (visible) {
            callbacks.onTextDelta(visible);
          }
        },
      );
      if (token.cancelled) return;

      const rawOutput = genResult.content || genResult.text || streamedRaw;
      const { cleanText, calls } = parseToolCalls(
        rawOutput,
        genResult.nativeToolCalls,
      );

      const { cleanText: finalProse, messages: inlineA2UI } =
        extractA2UIFromText(cleanText);

      if (inlineA2UI.length > 0) {
        const firstCreate = inlineA2UI.find(m => 'createSurface' in m);
        const sid =
          firstCreate && 'createSurface' in firstCreate
            ? firstCreate.createSurface.surfaceId
            : undefined;
        callbacks.onA2UIMessages(inlineA2UI, sid);
      }

      if (calls.length === 0) {
        callbacks.onTextDelta(finalProse || 'Done.');
        return;
      }

      // Execute tool calls
      const observations: string[] = [];
      let pausedForConfirmation = false;

      for (const call of calls) {
        if (token.cancelled) return;

        if (requiresApproval(call.name, ctx.toolPolicies)) {
          pausedForConfirmation = true;
          const sid = nextAgentId('surf_confirm');
          if (call.name === 'send_sms' || call.name === 'send_whatsapp') {
            await draftMessage(
              {
                recipient: String(call.arguments.recipient ?? call.arguments.contactName ?? call.arguments.name ?? ''),
                number: call.arguments.phoneNumber ? String(call.arguments.phoneNumber) : undefined,
                body: String(call.arguments.message ?? call.arguments.body ?? ''),
                channel: call.name === 'send_whatsapp' ? 'WhatsApp' : 'SMS',
              },
              userTextsOf(history, prompt),
              token,
              callbacks,
              finalProse || undefined,
            );
          } else if (call.name === 'reply_to_notification') {
            const recipient = String(
              call.arguments.recipient ?? call.arguments.phoneNumber ?? 'Contact',
            );
            const body = String(
              call.arguments.message ?? call.arguments.body ?? '',
            );
            callbacks.onTextDelta(
              finalProse ||
                `Review this message to ${recipient} below before sending:`,
            );
            callbacks.onA2UIMessages(
              buildRealMessageDraftSurface(sid, {
                recipient,
                phoneNumber: call.arguments.phoneNumber
                  ? String(call.arguments.phoneNumber)
                  : '',
                notificationKey: call.arguments.key
                  ? String(call.arguments.key)
                  : '',
                channel: String(call.arguments.appName ?? 'WhatsApp'),
                body,
              }),
              sid,
            );
          } else if (call.name === 'make_call') {
            const who = await resolveRecipient(
              {
                name: String(call.arguments.recipient ?? call.arguments.contactName ?? call.arguments.name ?? ''),
                number: String(call.arguments.phoneNumber ?? call.arguments.number ?? ''),
              },
              userTextsOf(history, prompt),
              callbacks,
            );
            if (token.cancelled) return;
            callbacks.onTextDelta(
              who.number
                ? `Call ${who.name} (${who.number})? Confirm below.${who.note ? `\n\n${who.note}` : ''}`
                : who.note,
            );
            callbacks.onA2UIMessages(
              buildRealCallConfirmationSurface(sid, who.name || 'Contact', who.number, who.matches ?? []),
              sid,
            );
          } else if (call.name === 'perform_ui_action') {
            const els = await device.getScreenElements().catch(() => ({
              appName: 'Active app',
              elements: [],
            }));
            callbacks.onTextDelta(
              finalProse || `Approve this on-screen action below:`,
            );
            callbacks.onA2UIMessages(
              buildRealUiElementsSurface(sid, els.appName, els.elements, {
                action: String(call.arguments.action ?? 'click'),
                elementIndex: Number(call.arguments.elementIndex ?? 1),
                text: call.arguments.text
                  ? String(call.arguments.text)
                  : undefined,
              }),
              sid,
            );
          }
          break;
        }

        if (blocked.has(call.name)) {
          observations.push(`Tool ${call.name} result: {"error": "Not available in this chat"}`);
          continue;
        }
        // Sending or calling without a check first: the number must still be
        // one the user typed or a contact's, never the model's.
        if (call.name === 'send_sms' || call.name === 'make_call' || call.name === 'send_whatsapp') {
          const who = await resolveRecipient(
            {
              name: String(call.arguments.recipient ?? call.arguments.contactName ?? call.arguments.name ?? ''),
              number: String(call.arguments.phoneNumber ?? call.arguments.number ?? ''),
            },
            userTextsOf(history, prompt),
            callbacks,
          );
          if (!who.number) {
            observations.push(
              `Tool ${call.name} result: {"error": ${JSON.stringify(`${who.note} Ask the user; do not guess a number.`)}}`,
            );
            continue;
          }
          call.arguments = { ...call.arguments, phoneNumber: who.number, recipient: who.name };
        }
        const exec = await executeToolWithTrace(
          call.name,
          call.arguments,
          callbacks,
        );
        const serialized = JSON.stringify(
          exec.ok ? exec.result : { error: exec.error },
        ).slice(0, 2600);
        observations.push(`Tool ${call.name} result: ${serialized}`);

        // Attach rich A2UI surface when applicable
        if (exec.ok && exec.result) {
          if (call.name === 'get_device_status') {
            const sid = nextAgentId('surf_dev');
            callbacks.onA2UIMessages(
              buildRealDeviceControlSurface(
                sid,
                exec.result as Awaited<
                  ReturnType<typeof device.getDeviceStatus>
                >,
              ),
              sid,
            );
          } else if (call.name === 'get_recent_notifications') {
            const sid = nextAgentId('surf_notif');
            callbacks.onA2UIMessages(
              buildRealInboxSurface(
                sid,
                exec.result as CapturedNotificationInfo[],
                [],
              ),
              sid,
            );
          } else if (call.name === 'read_sms') {
            const sid = nextAgentId('surf_sms');
            callbacks.onA2UIMessages(
              buildRealInboxSurface(sid, [], exec.result as SmsMessageInfo[]),
              sid,
            );
          } else if (call.name === 'create_reminder') {
            const r = exec.result as { id: string; guessedTime?: boolean };
            const item = PlansStore.find(r.id);
            if (item) {
              const sid = nextAgentId('surf_rem');
              callbacks.onA2UIMessages(
                buildReminderSurface(sid, item, { guessedTime: r.guessedTime }),
                sid,
              );
            }
          } else if (call.name === 'get_calendar_events') {
            const range = parseDayRange(String(call.arguments.range ?? 'today'));
            const agenda = await buildAgenda(range.start, range.end);
            const sid = nextAgentId('surf_agenda');
            callbacks.onA2UIMessages(
              buildAgendaSurface(sid, range.label, agenda.items, {
                calendarConnected: agenda.calendarConnected,
                multiDay: range.days > 1,
              }),
              sid,
            );
          }
        }
      }

      if (pausedForConfirmation) {
        return;
      }

      messages.push({ role: 'assistant', content: rawOutput });
      messages.push({
        role: 'user',
        content: `${observations.join('\n')}\nNow answer the user concisely.`,
      });
    }
  }

  /**
   * Smart mode: ask Claude in the cloud. Returns false (with a note for the
   * reply) when it couldn't answer and the phone should answer instead.
   */
  async function runCloudRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<{ answered: boolean; note?: string }> {
    const settings = { ...DEFAULT_CLOUD, ...(ctx.preferences.cloud ?? {}) };
    const label = cloudModelLabel(settings.model);
    const key = await NetSecrets.getSecret(SECRET_CLOUD_KEY).catch(() => null);
    if (!key) {
      callbacks.onTextDelta(
        'Smart answers need your Anthropic API key. Add it in **Models › Smart mode**.',
      );
      return { answered: true };
    }
    const atts = ctx.attachments ?? [];
    const traceId = nextAgentId('tool');
    const started = Date.now();
    const args = { model: label };
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'ask_cloud', args, status: 'running' });
    const controller = new AbortController();
    const watch = setInterval(() => {
      if (token.cancelled) controller.abort();
    }, 300);
    try {
      const answer = await askClaude(
        key,
        {
          question: prompt.trim() || defaultAttachmentPrompt(atts),
          history,
          preferences: ctx.preferences,
          settings,
          attachmentText: atts.length ? attachmentContext(atts) : undefined,
        },
        controller.signal,
      );
      if (token.cancelled) return { answered: true };
      const by = cloudModelLabel(answer.model);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'ask_cloud',
        args,
        status: 'success',
        durationMs: Date.now() - started,
        resultSummary: answer.fallbackUsed ? `Answered by ${by} (fallback)` : `Answered by ${by}`,
      });
      callbacks.onCloudModel?.(by);
      callbacks.onTextDelta(answer.text || '(No answer came back.)');
      return { answered: true };
    } catch (e: unknown) {
      if (token.cancelled) return { answered: true };
      const err = e instanceof CloudError ? e : new CloudError(String(e), true);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'ask_cloud',
        args,
        status: 'error',
        durationMs: Date.now() - started,
        resultSummary: err.message,
      });
      if (!err.fallBackLocally) {
        callbacks.onTextDelta(err.message);
        return { answered: true };
      }
      return { answered: false, note: err.message };
    } finally {
      clearInterval(watch);
    }
  }

  /** Puts a short note above whatever the phone answers instead. */
  function withNote(callbacks: AgentTurnCallbacks, note?: string): AgentTurnCallbacks {
    if (!note) return callbacks;
    const prefix = `_${note} Answered on the phone instead._\n\n`;
    return { ...callbacks, onTextDelta: t => callbacks.onTextDelta(prefix + t) };
  }

  async function runAttachmentRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const atts = ctx.attachments ?? [];
    callbacks.onToolTraceUpsert({
      id: nextAgentId('tool'),
      toolName: 'read_attachment',
      args: { files: atts.map(a => a.name) },
      status: 'success',
      durationMs: 0,
      resultSummary: atts.map(a => `${a.name}: ${attachmentMeta(a)}`).join(' · '),
    });
    if (!llm.isLoaded()) {
      callbacks.onTextDelta(describeAttachmentsBasic(atts, prompt));
      return;
    }
    const canSee = !!llm.supportsImages?.();
    const images = canSee
      ? atts.filter(a => a.kind === 'image').map(a => a.path).slice(0, 2)
      : [];
    await runLocalLlmMode(
      prompt.trim() || defaultAttachmentPrompt(atts),
      history,
      ctx,
      token,
      callbacks,
      { attachmentText: attachmentContext(atts, { canSee }), images },
    );
  }

  async function runAgentTurn(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    try {
      // ✦ Smart answer: asked for, or "also for hard questions" with a key saved.
      const cloud = { ...DEFAULT_CLOUD, ...(ctx.preferences.cloud ?? {}) };
      const wantsCloud =
        cloud.mode !== 'off' &&
        (!!ctx.smart || (cloud.mode === 'auto' && !!cloud.keyHint && looksHard(prompt)));
      let cbs = callbacks;
      let cloudTried = false;
      if (wantsCloud && ctx.attachments?.length) {
        cloudTried = true;
        const res = await runCloudRoute(prompt, history, ctx, token, callbacks);
        if (res.answered) return;
        cbs = withNote(callbacks, res.note);
      }
      // A photo or document: answer about it (read on the phone).
      if (ctx.attachments?.length) {
        await runAttachmentRoute(prompt, history, ctx, token, cbs);
        return;
      }
      // "Remember that…" / "Forget…" work the same with or without a model.
      if (await runMemoryRoute(prompt, ctx, token, callbacks)) {
        return;
      }
      // The time, date or day: the phone knows; no search, no model.
      const timeQ = parseTimeQuestion(prompt);
      if (timeQ) {
        if (timeQ.place) {
          const web = { ...DEFAULT_WEB_SEARCH, ...(ctx.preferences.webSearch ?? {}) };
          const there = web.enabled
            ? await cityOffset(timeQ.place).catch(() => null)
            : null;
          if (there) logOutgoing(`Open-Meteo time zone: ${timeQ.place}`);
          if (token.cancelled) return;
          const plain = there
            ? describeTimeElsewhere(there.name, there.offsetSeconds)
            : `I couldn't find the time in ${timeQ.place}${web.enabled ? '' : ' (web search is off)'}. ${describeTime({ kind: 'time' })}`;
          await speak(prompt, history, ctx, token, callbacks, `Fact from the phone's clock: ${plain.replace(/\*\*/g, '')}`, plain);
          return;
        }
        const plain = describeTime(timeQ);
        await speak(prompt, history, ctx, token, callbacks, `Fact from the phone's clock: ${plain.replace(/\*\*/g, '')}`, plain);
        return;
      }
      const past = parsePastChatIntent(prompt);
      if (past && !llm.isLoaded()) {
        if (ctx.temporary) {
          callbacks.onTextDelta('Temporary chats don’t look at your other chats.');
          return;
        }
        await runPastChatsRoute(past.query, past.range?.label ?? null, token, callbacks);
        return;
      }
      // Scheduled tasks, reminders and "what's on tomorrow" are answered the
      // same reliable way with or without a model.
      if (await runTaskRoute(prompt, ctx, token, callbacks)) {
        return;
      }
      if (await runPlansRoute(prompt, prompt.toLowerCase(), token, callbacks)) {
        return;
      }
      if (isBriefRequest(prompt)) {
        await runBriefRoute(prompt, history, ctx, token, callbacks);
        return;
      }
      // "What did Amma say?" / "Reply to Amma: …" — straight from notifications.
      const readReq = parseReadRequest(prompt);
      if (readReq) {
        await runReadFromRoute(prompt, history, ctx, readReq.from, token, callbacks);
        return;
      }
      const replyReq = parseReplyRequest(prompt);
      if (replyReq) {
        const to = replyReq.to ?? lastPerson(history);
        if (!to) {
          callbacks.onTextDelta('Who should I reply to? Say, for example, "reply to Amma: I\'ll call soon".');
          return;
        }
        await runReplyRoute(
          to,
          replyReq.body,
          userTextsOf(history, prompt),
          token,
          callbacks,
          !requiresApproval('reply_to_notification', ctx.toolPolicies),
        );
        return;
      }
      // "Send hi to Amma on WhatsApp": read straight from the words, so no
      // model guesses who or which number.
      const msgReq = parseMessageRequest(prompt);
      if (msgReq) {
        await draftMessage(
          msgReq,
          userTextsOf(history, prompt),
          token,
          callbacks,
          undefined,
          !requiresApproval('send_sms', ctx.toolPolicies),
        );
        return;
      }
      // "Call Yugendher sir": the same, for calls.
      const callReq = parseCallRequest(prompt);
      if (callReq) {
        await draftCall(
          callReq.recipient,
          userTextsOf(history, prompt),
          token,
          callbacks,
          undefined,
          !requiresApproval('make_call', ctx.toolPolicies),
        );
        return;
      }
      if (wantsCloud && !cloudTried) {
        const res = await runCloudRoute(prompt, history, ctx, token, callbacks);
        if (res.answered) return;
        // Couldn't reach the cloud: answer on the phone, with a note.
        const local = withNote(callbacks, res.note);
        if (llm.isLoaded()) {
          await runLocalLlmMode(prompt, history, ctx, token, local);
        } else {
          await runDirectNativeMode(prompt, ctx, token, local);
        }
        return;
      }
      // Web search only for current-events questions or when 🌐 is on.
      const webSettings: WebSearchSettings = {
        ...DEFAULT_WEB_SEARCH,
        ...(ctx.preferences.webSearch ?? {}),
      };
      // Live prices: Sensex, Nifty, shares, currencies.
      const quoteReq = webSettings.enabled ? parseQuoteRequest(prompt) : null;
      if (quoteReq && (await runQuoteRoute(prompt, history, quoteReq, ctx, token, callbacks))) {
        return;
      }
      // Without a model, "who is…" questions get Wikipedia's answer instead of none.
      const factWithoutModel = !llm.isLoaded() && isFactQuestion(prompt);
      if (
        ctx.forceWebSearch ||
        (webSettings.enabled && !past && (needsWebSearch(prompt) || factWithoutModel))
      ) {
        if (!webSettings.enabled) {
          callbacks.onTextDelta(
            'Web search is turned off. Turn it on in Phone access & safety › Web search.',
          );
          return;
        }
        await runWebRoute(prompt, history, ctx, webSettings, token, callbacks);
        return;
      }
      if (llm.isLoaded()) {
        await runLocalLlmMode(prompt, history, ctx, token, callbacks);
      } else {
        await runDirectNativeMode(prompt, ctx, token, callbacks);
      }
    } catch (e: unknown) {
      if (!token.cancelled) {
        const msg = e instanceof Error ? e.message : String(e);
        callbacks.onTextDelta(`Something went wrong: ${msg}`);
      }
    } finally {
      callbacks.onComplete();
    }
  }

  async function handleAgentA2UIAction(
    userAction: A2UIUserAction,
    _ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const { surfaceId, name, context } = userAction.action;
    approvalDepth += 1;
    try {
      switch (name) {
        case 'draft_reply': {
          const recipient = String(context.recipient ?? 'Contact');
          const channel = String(context.channel ?? 'SMS');
          const phoneNumber = String(context.phoneNumber ?? '');
          const notificationKey = String(context.notificationKey ?? '');
          const suggestedBody = String(context.suggestedBody ?? '');
          const composeId = nextAgentId('surf_reply');

          callbacks.onTextDelta(
            `Drafted a ${channel} reply to ${recipient}. Edit and tap Send Now:`,
          );
          callbacks.onA2UIMessages(
            buildRealMessageDraftSurface(composeId, {
              recipient,
              phoneNumber,
              notificationKey,
              channel,
              body: suggestedBody,
            }),
            composeId,
          );
          return;
        }

        case 'confirm_send_message': {
          const recipient = String(context.recipient ?? '').trim();
          const channel = String(context.channel ?? 'SMS');
          const body = String(context.body ?? '').trim();
          const notificationKey = String(context.notificationKey ?? '').trim();
          let phoneNumber = String(context.phoneNumber ?? '').trim();
          let waSent = false;

          if (!body) {
            callbacks.onTextDelta('Please enter a message before sending.');
            return;
          }

          if (notificationKey && channel !== 'SMS') {
            const res = await executeToolWithTrace(
              'reply_to_notification',
              { key: notificationKey, message: body, recipient, appName: channel },
              callbacks,
            );
            if (!res.ok) {
              callbacks.onTextDelta(res.error ?? 'Could not send reply.');
              return;
            }
          } else if (channel === 'Telegram') {
            callbacks.onTextDelta(
              'Dex can answer Telegram only from a Telegram notification for now. Pick SMS or WhatsApp to send this one.',
            );
            return;
          } else {
            // The To field was changed after the number was found: look it up again.
            const resolvedFor = String(context.resolvedFor ?? '').trim();
            if (phoneNumber && resolvedFor && recipient && recipient !== resolvedFor) {
              phoneNumber = '';
            }
            if (!phoneNumber) {
              if (/^[+\d\s()-]{6,}$/.test(recipient)) {
                phoneNumber = recipient;
              } else if (recipient) {
                const matchRes = await executeToolWithTrace(
                  'search_contacts',
                  { query: recipient, limit: 3 },
                  callbacks,
                );
                if (
                  matchRes.ok &&
                  Array.isArray(matchRes.result) &&
                  matchRes.result.length > 0
                ) {
                  phoneNumber = (
                    matchRes.result[0] as { phoneNumber: string }
                  ).phoneNumber;
                }
              }
            }

            if (!phoneNumber) {
              callbacks.onTextDelta(
                `Could not find a phone number for "${recipient}". Enter a phone number in the To field and try again.`,
              );
              return;
            }

            const viaWhatsApp = channel === 'WhatsApp';
            const smsRes = await executeToolWithTrace(
              viaWhatsApp ? 'send_whatsapp' : 'send_sms',
              { phoneNumber, message: body, contactName: recipient || phoneNumber },
              callbacks,
            );
            if (!smsRes.ok) {
              callbacks.onTextDelta(
                smsRes.error ?? (viaWhatsApp ? 'Could not open WhatsApp.' : 'Failed to send SMS.'),
              );
              return;
            }
            waSent = viaWhatsApp && !!(smsRes.result as { sent?: boolean } | null)?.sent;
          }

          if (token.cancelled) return;
          // WhatsApp opens with the message typed in; Dex presses Send when it can.
          const openedOnly = channel === 'WhatsApp' && !notificationKey && !waSent;
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: openedOnly ? 'Opened in WhatsApp' : 'Sent ✓',
              },
            },
            {
              updateComponents: {
                surfaceId,
                rootId: 'root',
                components: [
                  {
                    id: 'root',
                    component: 'Card',
                    tone: 'success',
                    children: ['top_row', 'body_preview'],
                  },
                  {
                    id: 'top_row',
                    component: 'Row',
                    justify: 'between',
                    children: ['title', 'status_badge'],
                  },
                  {
                    id: 'title',
                    component: 'Text',
                    variant: 'title',
                    text: openedOnly
                      ? `To ${recipient || phoneNumber} · WhatsApp`
                      : `Sent to ${recipient || phoneNumber} · ${channel}`,
                  },
                  {
                    id: 'status_badge',
                    component: 'Badge',
                    label: '@path:/status',
                    tone: 'success',
                  },
                  {
                    id: 'body_preview',
                    component: 'Text',
                    variant: 'body',
                    tone: 'secondary',
                    text: `"${body}"`,
                  },
                ],
              },
            },
          ]);
          callbacks.onTextDelta(
            openedOnly
              ? `WhatsApp is open with your message to ${recipient || phoneNumber}. Tap Send there.\n\nTo have Dex press Send for you, turn on Screen reader & taps in Phone access & safety.`
              : `Sent to ${recipient || phoneNumber} via ${channel}.`,
          );
          return;
        }

        case 'confirm_make_call': {
          const phoneNumber = String(context.phoneNumber ?? '').trim();
          const res = await executeToolWithTrace(
            'make_call',
            {
              phoneNumber,
              contactName: String(context.contactName ?? context.recipient ?? '').trim() ||
                phoneNumber,
            },
            callbacks,
          );
          if (!res.ok) {
            callbacks.onTextDelta(res.error ?? 'Could not place call.');
            return;
          }
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: 'Calling ✓',
              },
            },
          ]);
          callbacks.onTextDelta(`Calling ${phoneNumber}.`);
          return;
        }

        case 'apply_device_settings': {
          const vol = Number(context.mediaVolume ?? 50);
          const bright = Number(context.brightness ?? 65);
          const torch = Boolean(context.flashlight);

          await executeToolWithTrace(
            'set_volume',
            { stream: 'media', percent: vol },
            callbacks,
          );
          await executeToolWithTrace(
            'set_brightness',
            { percent: bright },
            callbacks,
          );
          await executeToolWithTrace(
            'set_flashlight',
            { enabled: torch },
            callbacks,
          );

          callbacks.onTextDelta(
            `Applied settings: Media volume ${vol}%, brightness ${bright}%, flashlight ${torch ? 'on' : 'off'}.`,
          );
          return;
        }

        case 'start_timer': {
          const durStr = String(context.duration ?? '10m');
          const mins = parseInt(durStr, 10) || 10;
          const label = String(context.label ?? 'Timer');
          const res = await executeToolWithTrace(
            'set_timer',
            { seconds: mins * 60, label },
            callbacks,
          );
          if (!res.ok) {
            callbacks.onTextDelta(res.error ?? 'Could not start timer.');
            return;
          }
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: `Running · ${durStr}`,
              },
            },
          ]);
          callbacks.onTextDelta(`Started a ${durStr} timer for ${label}.`);
          return;
        }

        case 'copy_text': {
          const text = String(context.text ?? '');
          await executeToolWithTrace('set_clipboard', { text }, callbacks);
          callbacks.onTextDelta('Copied to clipboard.');
          return;
        }

        case 'open_source_app': {
          const appName = String(context.app ?? '');
          const res = await executeToolWithTrace(
            'open_app',
            { query: appName },
            callbacks,
          );
          callbacks.onTextDelta(
            res.ok ? `Opened ${appName}.` : res.error ?? 'Could not open app.',
          );
          return;
        }

        case 'approve_ui_step': {
          const action = String(context.action ?? 'click');
          const elementIndex = Number(context.elementIndex ?? 1);
          const text = context.text ? String(context.text) : undefined;
          const res = await executeToolWithTrace(
            'perform_ui_action',
            { action, elementIndex, text },
            callbacks,
          );
          if (!res.ok) {
            callbacks.onTextDelta(res.error ?? 'UI action failed.');
            return;
          }
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: 'Completed ✓',
              },
            },
          ]);
          callbacks.onTextDelta('Executed on-screen action.');
          return;
        }

        case 'confirm_web_search': {
          const query = String(context.query ?? '').trim();
          const original = String(context.prompt ?? query);
          callbacks.onA2UIMessages([
            { updateDataModel: { surfaceId, path: '/status', value: 'Searching' } },
          ]);
          if (!query) {
            callbacks.onTextDelta('There were no words left to search for.');
            return;
          }
          await answerWithWeb(
            original,
            [],
            _ctx,
            { ...DEFAULT_WEB_SEARCH, ...(_ctx.preferences.webSearch ?? {}) },
            query,
            [],
            freshnessFor(original),
            token,
            callbacks,
          );
          callbacks.onA2UIMessages([
            { updateDataModel: { surfaceId, path: '/status', value: 'Searched' } },
          ]);
          return;
        }

        case 'cancel_web_search': {
          callbacks.onA2UIMessages([
            { updateDataModel: { surfaceId, path: '/status', value: 'Not searched' } },
          ]);
          callbacks.onTextDelta('Okay, I didn’t search. Nothing left your phone.');
          return;
        }

        case 'cancel_action': {
          const reason = String(context.reason ?? '');
          const who = String(
            context.recipient ?? context.contactName ?? context.to ?? '',
          ).trim();
          ActivityLog.record(
            reason === 'user_cancelled_call'
              ? {
                  category: 'calls',
                  toolName: 'make_call',
                  title: who ? `Call to ${who}` : 'A phone call',
                  detail: 'You said not now',
                  outcome: 'stopped',
                }
              : reason === 'user_cancelled_ui_step'
              ? {
                  category: 'apps',
                  toolName: 'perform_ui_action',
                  title: 'An on-screen action',
                  detail: 'You stopped it before it ran',
                  outcome: 'stopped',
                }
              : {
                  category: 'messages',
                  toolName: 'send_sms',
                  title: who ? `Message to ${who}` : 'A message',
                  detail: 'Not sent',
                  outcome: 'stopped',
                },
          );
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: 'Cancelled',
              },
            },
          ]);
          callbacks.onTextDelta('Cancelled. Nothing was sent or changed.');
          return;
        }

        default:
          callbacks.onTextDelta(`Completed "${name}".`);
      }
    } finally {
      approvalDepth = Math.max(0, approvalDepth - 1);
      callbacks.onComplete();
    }
  }

  return { runAgentTurn, handleAgentA2UIAction };
}

const defaultOrchestrator = createAgentOrchestrator({
  llm: llamaEngine,
  device: DeviceAgent,
});

export const runAgentTurn = defaultOrchestrator.runAgentTurn;
export const handleAgentA2UIAction = defaultOrchestrator.handleAgentA2UIAction;

/**
 * The instructions an on-phone chat starts with. Shared with the warm-up after
 * loading, so the model has already read exactly this when the first message comes.
 */
export function chatSystemPrompt(
  preferences: UserPreferences,
  temporary = false,
  nowIso?: string,
): string {
  return buildSystemPrompt(preferences, nowIso, {
    exclude: Array.from(blockedTools(preferences, temporary)),
  });
}

/** Memory tools only when memory is on; nothing about other chats in a temporary one. */
function blockedTools(preferences: UserPreferences, temporary: boolean): Set<string> {
  const blocked = new Set<string>();
  if (!preferences.memoryEnabled || temporary) {
    blocked.add('save_memory');
    blocked.add('forget_memory');
  }
  if (temporary) blocked.add('search_past_chats');
  return blocked;
}
