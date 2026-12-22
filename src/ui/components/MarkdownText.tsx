import React, { useMemo, useState } from 'react';
import {
  Linking,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type TextStyle,
} from 'react-native';
import { Check, Copy } from 'lucide-react-native';
import { DeviceAgent } from '../../native/DeviceAgent';
import { colors, typography } from '../theme';
import { parseMarkdown, type Block, type Inline } from '../markdown/parse';
import type { SourceLink } from '../../types/ui';
import { Text } from '../Text';

interface MarkdownTextProps {
  text: string;
  /** Shows a soft cursor at the end while the reply streams in. */
  streaming?: boolean;
  /** Web sources, so [1] citations can open them. */
  sources?: SourceLink[];
  baseStyle?: TextStyle;
}

function openUrl(url: string) {
  Linking.openURL(url).catch(() => {});
}

function renderInline(
  nodes: Inline[],
  sources: SourceLink[] | undefined,
  keyBase: string,
): React.ReactNode[] {
  return nodes.map((n, idx) => {
    const key = `${keyBase}_${idx}`;
    switch (n.t) {
      case 'text':
        return n.v;
      case 'bold':
        return (
          <Text key={key} style={styles.bold}>
            {renderInline(n.c, sources, key)}
          </Text>
        );
      case 'italic':
        return (
          <Text key={key} style={styles.italic}>
            {renderInline(n.c, sources, key)}
          </Text>
        );
      case 'strike':
        return (
          <Text key={key} style={styles.strike}>
            {renderInline(n.c, sources, key)}
          </Text>
        );
      case 'code':
        return (
          <Text key={key} style={styles.inlineCode}>
            {` ${n.v} `}
          </Text>
        );
      case 'link':
        return (
          <Text
            key={key}
            style={styles.link}
            accessibilityRole="link"
            onPress={() => openUrl(n.url)}>
            {renderInline(n.c, sources, key)}
          </Text>
        );
      case 'cite': {
        const src = sources?.[n.n - 1];
        return (
          <Text
            key={key}
            style={styles.cite}
            accessibilityRole={src ? 'link' : undefined}
            accessibilityLabel={src ? `Source ${n.n}, ${src.site}` : undefined}
            onPress={src ? () => openUrl(src.url) : undefined}>
            {` ${n.n} `}
          </Text>
        );
      }
    }
    return null;
  });
}

const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  return (
    <View style={styles.codeBox}>
      <View style={styles.codeHeader}>
        <Text style={styles.codeLang}>{lang || 'code'}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Copy code"
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.codeCopy}
          onPress={() => {
            DeviceAgent.setClipboard(code).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}>
          {copied ? (
            <Check size={13} color={colors.statusLive} />
          ) : (
            <Copy size={13} color={colors.textMuted} />
          )}
          <Text style={[styles.codeCopyText, copied && styles.codeCopied]}>
            {copied ? 'Copied' : 'Copy'}
          </Text>
        </TouchableOpacity>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text selectable style={styles.codeText}>
          {code}
        </Text>
      </ScrollView>
    </View>
  );
};

function renderBlocks(
  blocks: Block[],
  sources: SourceLink[] | undefined,
  base: TextStyle,
  keyBase: string,
): React.ReactNode[] {
  return blocks.map((b, idx) => {
    const key = `${keyBase}_${idx}`;
    switch (b.t) {
      case 'p':
        return (
          <Text key={key} style={base} selectable>
            {renderInline(b.c, sources, key)}
          </Text>
        );
      case 'h':
        return (
          <Text
            key={key}
            accessibilityRole="header"
            style={[base, b.level === 1 ? styles.h1 : b.level === 2 ? styles.h2 : styles.h3]}>
            {renderInline(b.c, sources, key)}
          </Text>
        );
      case 'code':
        return <CodeBlock key={key} lang={b.lang} code={b.v} />;
      case 'quote':
        return (
          <View key={key} style={styles.quote}>
            {renderBlocks(b.c, sources, { ...base, color: colors.textSecondary }, key)}
          </View>
        );
      case 'list':
        return (
          <View key={key} style={styles.list}>
            {b.items.map((item, k) => (
              <View key={`${key}_${k}`} style={styles.listRow}>
                <Text style={[base, styles.listMarker, b.ordered && styles.listNumber]}>
                  {b.ordered ? `${b.start + k}.` : '•'}
                </Text>
                <View style={styles.listBody}>
                  {renderBlocks(item, sources, base, `${key}_${k}`)}
                </View>
              </View>
            ))}
          </View>
        );
      case 'table':
        return (
          <ScrollView
            key={key}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tableScroll}>
            <View style={styles.table}>
              {[b.head, ...b.rows].map((row, r) => (
                <View
                  key={`${key}_r${r}`}
                  style={[styles.tableRow, r === 0 && styles.tableHead, r > 0 && styles.tableRowLine]}>
                  {row.map((cell, c) => (
                    <View key={`${key}_r${r}_c${c}`} style={styles.tableCell}>
                      <Text
                        style={[
                          styles.tableText,
                          r === 0 && styles.tableHeadText,
                          { textAlign: b.align[c] ?? 'left' },
                        ]}>
                        {renderInline(cell, sources, `${key}_r${r}_c${c}`)}
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        );
      case 'hr':
        return <View key={key} style={styles.hr} />;
    }
    return null;
  });
}

/** Renders a chat reply's Markdown in Dex's own type. */
export const MarkdownText: React.FC<MarkdownTextProps> = ({
  text,
  streaming,
  sources,
  baseStyle,
}) => {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const base: TextStyle = { ...typography.body, color: colors.textPrimary, ...baseStyle };
  const rendered = renderBlocks(blocks, sources, base, 'md');
  return (
    <View style={styles.wrap}>
      {rendered}
      {streaming ? <Text style={styles.cursor}>●</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
  },
  bold: {
    fontWeight: '700',
  },
  italic: {
    fontStyle: 'italic',
  },
  strike: {
    textDecorationLine: 'line-through',
    color: colors.textMuted,
  },
  inlineCode: {
    fontFamily: 'monospace',
    fontSize: 13.5,
    color: colors.accentBright,
    backgroundColor: colors.surfaceRaised,
  },
  link: {
    color: colors.accentBright,
    textDecorationLine: 'underline',
  },
  cite: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accentBright,
    backgroundColor: colors.accentSoft,
  },
  h1: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    marginTop: 4,
  },
  h2: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '700',
    marginTop: 2,
  },
  h3: {
    fontSize: 19,
    lineHeight: 26,
    fontWeight: '600',
  },
  codeBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
    overflow: 'hidden',
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 12,
    paddingRight: 8,
    height: 34,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  codeLang: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'lowercase',
  },
  codeCopy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  codeCopyText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  codeCopied: {
    color: colors.statusLive,
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 13,
    lineHeight: 19,
    color: colors.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  quote: {
    borderLeftWidth: 3,
    borderLeftColor: colors.accentBorder,
    paddingLeft: 12,
    gap: 8,
  },
  list: {
    gap: 6,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  listMarker: {
    width: 20,
    color: colors.accentBright,
    fontWeight: '700',
  },
  listNumber: {
    width: 24,
    fontWeight: '600',
  },
  listBody: {
    flex: 1,
    gap: 6,
  },
  tableScroll: {
    flexGrow: 0,
  },
  table: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
  },
  tableRowLine: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  tableHead: {
    backgroundColor: colors.surfaceRaised,
  },
  tableCell: {
    minWidth: 84,
    maxWidth: 220,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  tableText: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  tableHeadText: {
    fontWeight: '700',
  },
  hr: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 2,
  },
  cursor: {
    fontSize: 10,
    color: colors.accentBright,
  },
});
