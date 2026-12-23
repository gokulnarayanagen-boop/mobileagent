import React from 'react';
import { FlatList, StyleSheet, TouchableOpacity, View } from 'react-native';
import { dateLabel, sizeLabel } from '../../files/fileCard';
import type { PhonePhoto } from '../../files/photos';
import { card as colors } from '../theme';
import { Text } from '../Text';
import { showPhotos, type ViewPhoto } from './PhotoViewer';
import { Thumb } from './Thumb';

export type RowPhoto = Pick<PhonePhoto, 'name' | 'path' | 'size' | 'at'>;

export const viewOf = (p: RowPhoto): ViewPhoto => ({ path: p.path, title: p.name, note: `${dateLabel(p.at)} · ${sizeLabel(p.size)}`, stays: true });

/** Photos on this phone in a row to swipe through; a tap shows one full screen. */
export const PhotoRow: React.FC<{ photos: RowPhoto[] }> = ({ photos }) => {
  if (!photos.length) return null;
  const tap = (i: number) => showPhotos(photos.map(viewOf), i);
  if (photos.length === 1) {
    return (
      <TouchableOpacity accessibilityRole="imagebutton" accessibilityLabel={`Photo ${photos[0].name}, ${dateLabel(photos[0].at)}. Show it big`} activeOpacity={0.85} onPress={() => tap(0)}>
        <Thumb path={photos[0].path} side={1000} style={styles.single} />
      </TouchableOpacity>
    );
  }
  return (
    <FlatList
      horizontal
      data={photos}
      keyExtractor={(p, i) => `${p.path}_${i}`}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={5}
      getItemLayout={(_d, index) => ({ length: TILE + GAP, offset: (TILE + GAP) * index, index })}
      renderItem={({ item, index }) => (
        <TouchableOpacity
          accessibilityRole="imagebutton"
          accessibilityLabel={`Photo ${index + 1} of ${photos.length}, ${dateLabel(item.at)}. Show it big`}
          activeOpacity={0.85}
          style={styles.tile}
          onPress={() => tap(index)}>
          <Thumb path={item.path} style={styles.photo} />
          <View>
            <Text style={styles.date} numberOfLines={1}>
              {dateLabel(item.at)}
            </Text>
          </View>
        </TouchableOpacity>
      )}
    />
  );
};

const TILE = 118;
const GAP = 8;
const styles = StyleSheet.create({
  row: { gap: GAP },
  tile: { width: TILE, gap: 4 },
  photo: { width: TILE, height: 150 },
  single: { width: '100%', height: 280 },
  date: { fontSize: 11.5, color: colors.textMuted, paddingLeft: 2 },
});
