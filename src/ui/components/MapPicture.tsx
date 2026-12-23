import React, { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Polyline } from 'react-native-svg';
import { lineOn, type Look, type MapPoint, spotOn, tilesFor, type Way } from '../../web/route';
import { webPicture } from '../../web/webPicture';
import { Text } from '../Text';

const BLUE = '#1F6FEB';
const EDGE = '#0B3F96';
const GREY = '#7C8E8B';
const PIN = '#D9381E';
const MINE = '#6D3FC0';
const drop = (left: number, top: number) => `M${left} ${top} c-3 -9 -11 -13 -11 -22 a11 11 0 1 1 22 0 c0 9 -8 13 -11 22 z`;

const MapTile = memo(({ url, left, top, size }: { url: string; left: number; top: number; size: number }) => (
  // A hair bigger, or thin lines show between them.
  <Image source={webPicture(url)} fadeDuration={0} accessibilityIgnoresInvertColors style={{ position: 'absolute', left, top, width: size + 0.6, height: size + 0.6 }} />
));

interface MapPictureProps {
  look: Look;
  width: number;
  height: number;
  ways: Way[];
  /** The way to show in blue; the others are grey. */
  how?: Way['how'];
  from?: MapPoint;
  to: MapPoint;
  /** A turn to point at. */
  at?: { lat: number; lng: number } | null;
  /** Put there with a finger. */
  pin?: { lat: number; lng: number } | null;
}

/** The map with the way drawn on it. Works out nothing about the user: it only shows the places asked for. */
export const MapPicture: React.FC<MapPictureProps> = ({ look, width, height, ways, how, from, to, at, pin }) => {
  if (width < 1 || height < 1) return null;
  const main = ways.find(w => w.how === how) ?? ways[0];
  const others = ways.filter(w => w !== main);
  const spot = (p: { lat: number; lng: number }) => spotOn(look, width, height, p.lat, p.lng);
  const end = spot(to);
  const start = from ? spot(from) : null;
  const turn = at ? spot(at) : null;
  const mine = pin ? spot(pin) : null;
  return (
    // Touches go to what is around it: their place is told from the corner of the map, not of a tile.
    <View style={[styles.map, { width, height }]} pointerEvents="none">
      {/* A rough one first, so that there is something while the sharp one loads. */}
      {tilesFor(look, width, height, -2).map(t => <MapTile key={`far ${t.key}`} url={t.url} left={t.left} top={t.top} size={t.size} />)}
      {tilesFor(look, width, height).map(t => <MapTile key={t.key} url={t.url} left={t.left} top={t.top} size={t.size} />)}
      <Svg width={width} height={height} style={styles.over} pointerEvents="none">
        {others.map(w => (
          <Polyline key={w.how} points={lineOn(w.line, look, width, height)} fill="none" stroke={GREY} strokeWidth={5} strokeOpacity={0.75} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={w.how === 'foot' ? '1,9' : undefined} />
        ))}
        {main ? (
          <>
            <Polyline points={lineOn(main.line, look, width, height)} fill="none" stroke={main.how === 'foot' ? '#FFFFFF' : EDGE} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
            <Polyline points={lineOn(main.line, look, width, height)} fill="none" stroke={BLUE} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={main.how === 'foot' ? '1,10' : undefined} />
          </>
        ) : null}
        {start ? <Circle cx={start.left} cy={start.top} r={7} fill="#FFFFFF" stroke="#10201E" strokeWidth={4} /> : null}
        {turn ? <Circle cx={turn.left} cy={turn.top} r={9} fill="#FFFFFF" stroke={BLUE} strokeWidth={5} /> : null}
        <Path
          d={drop(end.left, end.top)}
          fill={PIN}
          stroke="#FFFFFF"
          strokeWidth={1.5}
        />
        <Circle cx={end.left} cy={end.top - 22} r={4} fill="#FFFFFF" />
        {mine ? (
          <>
            <Path d={drop(mine.left, mine.top)} fill={MINE} stroke="#FFFFFF" strokeWidth={1.5} />
            <Circle cx={mine.left} cy={mine.top - 22} r={4} fill="#FFFFFF" />
          </>
        ) : null}
      </Svg>
      <View style={styles.credit} pointerEvents="none">
        <Text style={styles.creditText}>© OpenStreetMap</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  map: { overflow: 'hidden', backgroundColor: '#E6ECE9' },
  over: { position: 'absolute', left: 0, top: 0 },
  credit: { position: 'absolute', right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.82)', paddingHorizontal: 5, paddingVertical: 1, borderTopLeftRadius: 5 },
  creditText: { color: '#3B4F4C', fontSize: 10 },
});
