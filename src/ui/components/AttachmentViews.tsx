import React from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { FileText, X } from 'lucide-react-native';
import { attachmentMeta, kindLabel } from '../../attachments/Attachments';
import type { Attachment } from '../../types/ui';
import { colors, tints } from '../theme';
import { Text } from '../Text';
import { showPhotos } from './PhotoViewer';

const fileUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);

/** A photo or document waiting above the composer, before sending. */
export const AttachmentChip: React.FC<{
  attachment: Attachment;
  onRemove: () => void;
}> = ({ attachment: a, onRemove }) => (
  <View
    style={styles.chip}
    accessible
    accessibilityLabel={`${kindLabel(a)} ${a.name}, ${attachmentMeta(a)}`}>
    {a.kind === 'image' ? (
      <Image source={{ uri: fileUri(a.path) }} style={styles.thumb} />
    ) : (
      <View style={[styles.thumb, styles.docThumb]}>
        <FileText size={18} color={tints.blue.fg} />
      </View>
    )}
    <View style={styles.chipText}>
      <Text style={styles.chipName} numberOfLines={1}>
        {a.name}
      </Text>
      <Text style={styles.chipMeta} numberOfLines={1}>
        {attachmentMeta(a)}
      </Text>
    </View>
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Remove ${a.name}`}
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 10 }}
      onPress={onRemove}>
      <X size={14} color={colors.textSecondary} />
    </TouchableOpacity>
  </View>
);

/** Shown while the words in a photo or PDF are being read. */
export const ReadingChip: React.FC<{ label: string }> = ({ label }) => (
  <View style={styles.chip} accessibilityLabel={label} accessibilityLiveRegion="polite">
    <View style={[styles.thumb, styles.docThumb]}>
      <ActivityIndicator size="small" color={colors.accentBright} />
    </View>
    <Text style={styles.chipMeta}>{label}</Text>
  </View>
);

/** What a sent message had attached, above its words. */
export const SentAttachments: React.FC<{ attachments: Attachment[] }> = ({
  attachments,
}) => {
  const images = attachments.filter(a => a.kind === 'image');
  const docs = attachments.filter(a => a.kind !== 'image');
  return (
    <View style={styles.sent}>
      {images.map(a => {
        const ratio =
          a.width && a.height ? Math.min(1.6, Math.max(0.6, a.width / a.height)) : 1;
        const w = images.length > 1 ? 112 : 200;
        return (
          <TouchableOpacity
            key={a.id}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Photo ${a.name}, ${attachmentMeta(a)}. Show it big`}
            activeOpacity={0.85}
            onPress={() => showPhotos(images.map(x => ({ path: x.path, title: x.name, note: attachmentMeta(x), stays: x.staysHere })), images.indexOf(a))}>
            <Image source={{ uri: fileUri(a.path) }} style={[styles.sentImage, { width: w, height: Math.round(w / ratio) }]} resizeMode="cover" />
          </TouchableOpacity>
        );
      })}
      {docs.map(a => (
        <View
          key={a.id}
          style={styles.sentDoc}
          accessible
          accessibilityLabel={`${kindLabel(a)} ${a.name}, ${attachmentMeta(a)}`}>
          <View style={[styles.thumb, styles.docThumb]}>
            <FileText size={18} color={tints.blue.fg} />
          </View>
          <View style={styles.chipText}>
            <Text style={styles.chipName} numberOfLines={1}>
              {a.name}
            </Text>
            <Text style={styles.chipMeta} numberOfLines={1}>
              {attachmentMeta(a)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 240,
    height: 48,
    paddingLeft: 5,
    paddingRight: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  thumb: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  docThumb: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tints.blue.bg,
  },
  chipText: {
    flexShrink: 1,
    minWidth: 0,
  },
  chipName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  chipMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  sent: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
    marginBottom: 6,
  },
  sentImage: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sentDoc: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 260,
    height: 52,
    paddingLeft: 7,
    paddingRight: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
});
