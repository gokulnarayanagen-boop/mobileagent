import React, { useMemo, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { ListOrdered, Map as MapIcon, Navigation } from 'lucide-react-native';
import { forMaps, mapsLink } from '../../web/distance';
import { lookAt, pointAt, type MapPoint, type MapView, type Way } from '../../web/route';
import { card as colors, radii, spacing } from '../theme';
import { Text } from '../Text';
import { ActionButton } from './ActionButton';
import { linkFor, openMaps, pointsOf, WayPills } from './mapParts';
import { MapPicture } from './MapPicture';
import { showMap } from './MapScreen';

const End: React.FC<{ point: MapPoint; first?: boolean }> = ({ point, first }) => (
  <View style={styles.end}>
    <View style={[styles.dot, first ? styles.dotFrom : styles.dotTo]} />
    <View style={styles.endWords}>
      <Text style={styles.endName} numberOfLines={1}>{point.name}</Text>
      {point.area ? <Text style={styles.endArea} numberOfLines={1}>{point.area}</Text> : null}
    </View>
  </View>
);

/** The map in an answer: tap it for the big one with the turns. */
export const RouteMap: React.FC<{ view: MapView }> = ({ view }) => {
  const [width, setWidth] = useState(0);
  const [how, setHow] = useState<Way['how']>(view.ways[0]?.how ?? 'car');
  const height = view.ways.length ? 200 : 170;
  const look = useMemo(() => (width ? lookAt(pointsOf(view), width, height, 40, view.ways.length || view.from ? 16 : 14.5) : null), [view, width, height]);
  const way = view.ways.find(w => w.how === how);
  const goes = /\/dir\//.test(view.link);
  const big = () => showMap(view, how);
  return (
    <View style={styles.box}>
      <TouchableOpacity
        accessibilityRole="imagebutton"
        accessibilityLabel={`Map of ${view.from ? `the way from ${view.from.name} to ` : ''}${view.to.name}. Show it big. Press and hold to drop a pin`}
        activeOpacity={0.9}
        style={[styles.map, { height }]}
        onLayout={e => setWidth(Math.round(e.nativeEvent.layout.width))}
        onPress={big}
        onLongPress={e => look && showMap(view, how, pointAt(look, width, height, e.nativeEvent.locationX, e.nativeEvent.locationY))}>
        {look ? <MapPicture look={look} width={width} height={height} ways={view.ways} how={how} from={view.from} to={view.to} /> : null}
      </TouchableOpacity>
      {view.ways.length ? <WayPills ways={view.ways} how={how} onPick={setHow} /> : null}
      <View style={styles.ends}>
        {view.from ? <End point={view.from} first /> : null}
        <End point={view.to} />
      </View>
      <View style={styles.row}>
        <ActionButton onCard compact style={styles.flex} label={goes ? 'Start' : 'Google Maps'} accessibilityLabel={goes ? 'Start in Google Maps' : 'Open in Google Maps'} icon={goes ? <Navigation size={16} color="#FFFFFF" /> : <MapIcon size={16} color="#FFFFFF" />} onPress={() => openMaps(linkFor(view, how))} />
        {way?.turns.length ? (
          <ActionButton onCard compact variant="secondary" style={styles.flex} label="Turns" accessibilityLabel="Show the turns on the map" icon={<ListOrdered size={16} color={colors.accentBright} />} onPress={big} />
        ) : !goes ? (
          <ActionButton onCard compact variant="secondary" style={styles.flex} label="Take me there" icon={<Navigation size={16} color={colors.accentBright} />} onPress={() => openMaps(mapsLink(forMaps(view.to), null))} />
        ) : null}
      </View>
      <Text style={styles.note}>{`${view.ways.length ? 'Start opens Google Maps, with live traffic and voice. ' : ''}Press and hold the map to drop a pin. Not the right place? Add the city’s name.`}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  box: { gap: spacing.md, alignSelf: 'stretch' },
  map: { borderRadius: radii.md, overflow: 'hidden', backgroundColor: '#E6ECE9' },
  ends: { gap: 8 },
  end: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotFrom: { backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: colors.textPrimary },
  dotTo: { backgroundColor: '#D9381E' },
  endWords: { flex: 1 },
  endName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  endArea: { color: colors.textMuted, fontSize: 12.5 },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  note: { color: colors.textMuted, fontSize: 12 },
});
