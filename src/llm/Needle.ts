/**
 * Needle (Cactus Compute, Apache-2.0): a ~35 MB on-phone model that only picks
 * tools. Dex uses it to turn a request into tool calls when the chat model
 * is small or can't call tools well, and even with no chat model at all.
 * Runs on the phone; nothing is sent anywhere.
 */
import { NativeModules, Platform } from 'react-native';
import { TOOL_SPECS, type ParsedToolCall } from '../tools/ToolRegistry';

export const NEEDLE_MODEL = {
  fileName: 'needle3.cact',
  url: 'https://huggingface.co/Cactus-Compute/needle3/resolve/main/needle3.cact',
  sizeMb: 35,
};

interface NeedleNative {
  isSupported(): Promise<boolean>;
  isLoaded(): Promise<boolean>;
  load(path: string, threads: number): Promise<boolean>;
  pick(system: string, toolsJson: string, input: string, maxTokens: number): Promise<string>;
}

const native: NeedleNative | undefined =
  Platform.OS === 'android' ? (NativeModules.Needle as NeedleNative | undefined) : undefined;

let loaded = false;

export const Needle = {
  async isSupported(): Promise<boolean> {
    return native ? native.isSupported().catch(() => false) : false;
  },
  isReady(): boolean {
    return loaded;
  },
  /** Stop using it (the engine frees its memory when Dex restarts). */
  disable(): void {
    loaded = false;
  },
  async load(path: string, threads = 4): Promise<void> {
    if (!native) throw new Error('Needle needs the Android app');
    await native.load(path, threads);
    loaded = true;
  },
  /** Tool calls for this request, picked from the given tools ([] = none fit). */
  async pick(request: string, toolNames: string[]): Promise<ParsedToolCall[]> {
    if (!native || !loaded || toolNames.length === 0) return [];
    const raw = await native.pick(NEEDLE_SYSTEM, toolsJsonFor(toolNames), request, 256);
    return parseNeedleOutput(raw).filter(c => toolNames.includes(c.name));
  },
};

const NEEDLE_SYSTEM =
  'You pick phone actions for Dex. Use contact names as the user said them; never invent phone numbers. If no tool fits, call none.';

// ---------------------------------------------------------------------------
// Tool descriptions in the shape Needle reads (JSON Schema parameters)

type JsonSchemaProp = { type: string; enum?: string[]; description?: string };

/** {"recipient": "Amma", "volume": 50, "on": true, "mode": "a|b"} → schema properties. */
export function schemaFromHint(hint: string): Record<string, JsonSchemaProp> {
  let example: Record<string, unknown>;
  try {
    example = JSON.parse(hint) as Record<string, unknown>;
  } catch {
    return {};
  }
  const props: Record<string, JsonSchemaProp> = {};
  for (const [key, value] of Object.entries(example ?? {})) {
    if (typeof value === 'number') props[key] = { type: 'number' };
    else if (typeof value === 'boolean') props[key] = { type: 'boolean' };
    else if (Array.isArray(value)) props[key] = { type: 'array' };
    else if (typeof value === 'string' && /^[a-z0-9_]+(\|[a-z0-9_]+)+$/i.test(value)) {
      props[key] = { type: 'string', enum: value.split('|') };
    } else {
      props[key] = { type: 'string', description: typeof value === 'string' && value ? `e.g. ${value}` : undefined };
    }
  }
  return props;
}

export function toolsJsonFor(names: string[]): string {
  const tools = names
    .map(n => TOOL_SPECS[n])
    .filter(Boolean)
    .map(t => ({
      name: t.name,
      description: t.description,
      parameters: { type: 'object', properties: schemaFromHint(t.parametersHint), required: [] as string[] },
    }));
  return JSON.stringify(tools);
}

// ---------------------------------------------------------------------------
// Reading Needle's answer

function asCalls(value: unknown): ParsedToolCall[] {
  if (!Array.isArray(value)) return [];
  const out: ParsedToolCall[] = [];
  for (const item of value) {
    const c = item as { name?: unknown; arguments?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const name = typeof c?.name === 'string' ? c.name : typeof c?.function?.name === 'string' ? c.function.name : '';
    let args: unknown = c?.arguments ?? c?.function?.arguments ?? {};
    if (typeof args === 'string') {
      try {
        args = JSON.parse(args);
      } catch {
        args = {};
      }
    }
    if (name && TOOL_SPECS[name]) out.push({ name, arguments: (args as Record<string, unknown>) ?? {} });
  }
  return out;
}

/**
 * The engine answers in JSON ({"function_calls": [...]}) or, from the raw
 * model, "<tool_call>[...]</tool_call>". Both are read; anything else = none.
 */
export function parseNeedleOutput(raw: string): ParsedToolCall[] {
  const text = (raw ?? '').trim();
  if (!text) return [];
  try {
    const obj = JSON.parse(text) as { function_calls?: unknown; calls?: unknown };
    if (Array.isArray(obj)) return asCalls(obj);
    return asCalls(obj.function_calls ?? obj.calls);
  } catch {
    // not plain JSON: look for the tagged form
  }
  const tagged = text.match(/<tool_call>([\s\S]*?)<\/tool_call>/);
  if (tagged) {
    try {
      const inner = JSON.parse(tagged[1].trim());
      return asCalls(Array.isArray(inner) ? inner : [inner]);
    } catch {
      return [];
    }
  }
  return [];
}
