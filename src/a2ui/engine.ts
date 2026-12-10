import type { A2UIMessage, A2UISurface } from './types';

export const DEFAULT_A2UI_CATALOG_ID =
  'https://a2ui.org/catalogs/mobileagent/v1.0';

function parsePointerSegments(pointer: string): string[] {
  if (!pointer || pointer === '/') {
    return [];
  }
  const normalized = pointer.startsWith('/') ? pointer.slice(1) : pointer;
  return normalized
    .split('/')
    .map(seg => seg.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Resolves an RFC 6901 JSON Pointer (e.g. "/draft/body" or "/") against an object.
 */
export function getByPointer(obj: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '/') {
    return obj;
  }
  const segments = parsePointerSegments(pointer);
  let cursor: unknown = obj;
  for (const seg of segments) {
    if (Array.isArray(cursor)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
        return undefined;
      }
      cursor = cursor[idx];
    } else if (isPlainObject(cursor)) {
      if (!(seg in cursor)) {
        return undefined;
      }
      cursor = cursor[seg];
    } else {
      return undefined;
    }
  }
  return cursor;
}

/**
 * Immutably sets a value at a JSON Pointer path, creating intermediate plain objects as needed.
 */
export function setByPointer(
  obj: Record<string, unknown>,
  pointer: string,
  value: unknown,
): Record<string, unknown> {
  if (!pointer || pointer === '/') {
    return isPlainObject(value) ? { ...value } : obj;
  }
  const segments = parsePointerSegments(pointer);
  if (segments.length === 0) {
    return obj;
  }

  const setRecursive = (
    current: Record<string, unknown>,
    depth: number,
  ): Record<string, unknown> => {
    const key = segments[depth];
    if (depth === segments.length - 1) {
      return {
        ...current,
        [key]: value,
      };
    }
    const nextExisting = current[key];
    const nextContainer = isPlainObject(nextExisting) ? nextExisting : {};
    return {
      ...current,
      [key]: setRecursive(nextContainer, depth + 1),
    };
  };

  return setRecursive(obj, 0);
}

/**
 * Resolves "@path:/foo/bar" strings, { path: "/foo/bar" } bindings, and recursively
 * resolves nested objects/arrays against the surface's dataModel.
 */
export function resolveValue(
  val: unknown,
  dataModel: Record<string, unknown>,
): unknown {
  if (typeof val === 'string') {
    if (val.startsWith('@path:')) {
      const pointer = val.slice('@path:'.length);
      return getByPointer(dataModel, pointer);
    }
    return val;
  }

  if (Array.isArray(val)) {
    return val.map(item => resolveValue(item, dataModel));
  }

  if (isPlainObject(val)) {
    if (
      typeof val.path === 'string' &&
      Object.keys(val).length === 1 &&
      val.path.startsWith('/')
    ) {
      return getByPointer(dataModel, val.path);
    }
    const resolved: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      resolved[k] = resolveValue(v, dataModel);
    }
    return resolved;
  }

  return val;
}

/**
 * Applies a batch of A2UI protocol messages to a surface map immutably.
 */
export function applyA2UIMessages(
  surfaces: Record<string, A2UISurface>,
  messages: A2UIMessage[],
  now: number = Date.now(),
): Record<string, A2UISurface> {
  let next = { ...surfaces };

  for (const msg of messages) {
    if ('createSurface' in msg && msg.createSurface) {
      const { surfaceId, catalogId, rootId } = msg.createSurface;
      const existing = next[surfaceId];
      next[surfaceId] = {
        surfaceId,
        catalogId: catalogId ?? existing?.catalogId ?? DEFAULT_A2UI_CATALOG_ID,
        rootId: rootId ?? existing?.rootId,
        components: existing?.components ? { ...existing.components } : {},
        dataModel: existing?.dataModel ? { ...existing.dataModel } : {},
        lastUpdated: now,
      };
    } else if ('updateComponents' in msg && msg.updateComponents) {
      const { surfaceId, components, rootId } = msg.updateComponents;
      const existing: A2UISurface = next[surfaceId] ?? {
        surfaceId,
        catalogId: DEFAULT_A2UI_CATALOG_ID,
        components: {},
        dataModel: {},
        lastUpdated: now,
      };

      const mergedComponents = { ...existing.components };
      let detectedRootId = rootId ?? existing.rootId;

      for (const comp of components) {
        if (!comp || !comp.id || !comp.component) {
          continue;
        }
        mergedComponents[comp.id] = { ...comp };
        if (!detectedRootId && comp.id === 'root') {
          detectedRootId = 'root';
        }
      }

      if (!detectedRootId && components.length > 0) {
        detectedRootId = components[0].id;
      }

      next[surfaceId] = {
        ...existing,
        rootId: detectedRootId,
        components: mergedComponents,
        lastUpdated: now,
      };
    } else if ('updateDataModel' in msg && msg.updateDataModel) {
      const { surfaceId, path = '/', value } = msg.updateDataModel;
      const existing: A2UISurface = next[surfaceId] ?? {
        surfaceId,
        catalogId: DEFAULT_A2UI_CATALOG_ID,
        components: {},
        dataModel: {},
        lastUpdated: now,
      };

      let updatedDataModel: Record<string, unknown>;
      if (path === '' || path === '/') {
        updatedDataModel = isPlainObject(value)
          ? { ...existing.dataModel, ...value }
          : existing.dataModel;
      } else {
        const currentAtPath = getByPointer(existing.dataModel, path);
        const nextVal =
          isPlainObject(currentAtPath) && isPlainObject(value)
            ? { ...currentAtPath, ...value }
            : value;
        updatedDataModel = setByPointer(existing.dataModel, path, nextVal);
      }

      next[surfaceId] = {
        ...existing,
        dataModel: updatedDataModel,
        lastUpdated: now,
      };
    } else if ('deleteSurface' in msg && msg.deleteSurface) {
      const { surfaceId } = msg.deleteSurface;
      if (surfaceId in next) {
        const copy = { ...next };
        delete copy[surfaceId];
        next = copy;
      }
    }
  }

  return next;
}

function isA2UIMessage(item: unknown): item is A2UIMessage {
  if (!isPlainObject(item)) {
    return false;
  }
  return (
    'createSurface' in item ||
    'updateComponents' in item ||
    'updateDataModel' in item ||
    'deleteSurface' in item
  );
}

/**
 * Extracts <a2ui>...</a2ui> blocks containing JSON objects, JSON arrays, or JSONL lines.
 * Safely ignores partial or malformed blocks so streaming renders do not throw.
 */
export function extractA2UIFromText(text: string): {
  cleanText: string;
  messages: A2UIMessage[];
} {
  const messages: A2UIMessage[] = [];
  const blockRegex = /<a2ui>([\s\S]*?)<\/a2ui>/gi;

  const cleanText = text
    .replace(blockRegex, (_match, inner: string) => {
      const trimmed = inner.trim();
      if (!trimmed) {
        return '';
      }
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (isA2UIMessage(entry)) {
              messages.push(entry);
            }
          }
        } else if (isA2UIMessage(parsed)) {
          messages.push(parsed);
        }
      } catch {
        // Fallback: try JSONL (one JSON message per line)
        const lines = trimmed.split(/\r?\n/);
        for (const line of lines) {
          const lineTrimmed = line.trim();
          if (!lineTrimmed) {
            continue;
          }
          try {
            const parsedLine = JSON.parse(lineTrimmed);
            if (isA2UIMessage(parsedLine)) {
              messages.push(parsedLine);
            }
          } catch {
            // Ignore malformed or partial line
          }
        }
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanText, messages };
}
