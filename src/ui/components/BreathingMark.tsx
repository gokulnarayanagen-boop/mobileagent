import React, { useEffect, useId, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { palette } from '../theme';

export type BreathingMarkState =
  | 'idle'
  | 'thinking'
  | 'acting'
  | 'listening'
  | 'speaking';

interface BreathingMarkProps {
  state?: BreathingMarkState;
  size?: number;
  /** Set false for static avatars (no loops running). */
  animated?: boolean;
}

const EQ_BARS = [0.45, 0.8, 1, 0.7, 0.92, 0.55];

/**
 * The agent's Midnight orb: a lit mint-to-teal core inside two quiet rings.
 * The rings breathe slowly at rest, an arc orbits while the agent works,
 * and the core becomes a small equalizer while listening or speaking.
 */
export const BreathingMark: React.FC<BreathingMarkProps> = ({
  state = 'idle',
  size = 112,
  animated = true,
}) => {
  const breath = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const wave = useRef(new Animated.Value(0)).current;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  const busy = state === 'thinking' || state === 'acting';
  const audio = state === 'listening' || state === 'speaking';

  useEffect(() => {
    if (!animated) {
      return;
    }
    const breathMs = busy ? 900 : audio ? 1100 : 2800;
    const loops: Animated.CompositeAnimation[] = [
      Animated.loop(
        Animated.sequence([
          Animated.timing(breath, {
            toValue: 1,
            duration: breathMs,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(breath, {
            toValue: 0,
            duration: breathMs,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ]),
      ),
    ];
    if (busy) {
      spin.setValue(0);
      loops.push(
        Animated.loop(
          Animated.timing(spin, {
            toValue: 1,
            duration: 1400,
            easing: Easing.linear,
            useNativeDriver: true,
          }),
        ),
      );
    }
    if (audio) {
      loops.push(
        Animated.loop(
          Animated.sequence([
            Animated.timing(wave, {
              toValue: 1,
              duration: state === 'speaking' ? 300 : 380,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(wave, {
              toValue: 0,
              duration: state === 'speaking' ? 300 : 380,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
        ),
      );
    }
    loops.forEach(l => l.start());
    return () => loops.forEach(l => l.stop());
  }, [animated, audio, breath, busy, spin, state, wave]);

  const outerScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: [0.97, busy || audio ? 1.06 : 1.02],
  });
  const outerOpacity = breath.interpolate({
    inputRange: [0, 1],
    outputRange: [0.7, 1],
  });
  const innerScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: [1, busy || audio ? 1.04 : 1.015],
  });
  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const c = size / 2;
  const inner = size * 0.75;
  const core = size * 0.536;
  const outerStroke = Math.max(1, size * 0.0134);
  const arcR = c - outerStroke;
  const arcCirc = 2 * Math.PI * arcR;
  const ringsVisible = size >= 48;
  // Whole-dp core inside a 1dp margin: Android sizes the SVG canvas to whole
  // dp, so a fractional core (104 * 0.536 = 55.7) got its right and bottom
  // edges shaved off.
  const coreBox = Math.round(ringsVisible ? core : size);
  const svgBox = coreBox + 2;

  return (
    <View
      style={[styles.wrap, { width: size, height: size }]}
      pointerEvents="none">
      {ringsVisible ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.center,
            { opacity: outerOpacity, transform: [{ scale: outerScale }] },
          ]}>
          <View
            style={{
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: outerStroke,
              borderColor: busy || audio
                ? 'rgba(45, 212, 191, 0.34)'
                : 'rgba(45, 212, 191, 0.22)',
            }}
          />
        </Animated.View>
      ) : null}

      {ringsVisible && busy ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
          <Svg width={size} height={size}>
            <Circle
              cx={c}
              cy={c}
              r={arcR}
              stroke={palette.teal300}
              strokeWidth={outerStroke + 0.8}
              strokeLinecap="round"
              strokeDasharray={`${arcCirc * 0.18} ${arcCirc}`}
              fill="none"
            />
          </Svg>
        </Animated.View>
      ) : null}

      {ringsVisible ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.center,
            { transform: [{ scale: innerScale }] },
          ]}>
          <View
            style={{
              width: inner,
              height: inner,
              borderRadius: inner / 2,
              borderWidth: 1,
              borderColor: 'rgba(45, 212, 191, 0.12)',
            }}
          />
        </Animated.View>
      ) : null}

      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Svg width={svgBox} height={svgBox}>
          <Defs>
            <RadialGradient
              id={`core${uid}`}
              cx="35%"
              cy="30%"
              r="75%"
              fx="35%"
              fy="30%">
              <Stop offset="0" stopColor={palette.mint50} />
              <Stop offset="0.32" stopColor={palette.teal300} />
              <Stop offset="0.72" stopColor={palette.teal600} />
              <Stop offset="1" stopColor={palette.teal900} />
            </RadialGradient>
          </Defs>
          <Circle
            cx={svgBox / 2}
            cy={svgBox / 2}
            r={coreBox / 2}
            fill={`url(#core${uid})`}
          />
        </Svg>
        {audio && ringsVisible ? (
          <View style={[StyleSheet.absoluteFill, styles.center]}>
            <View style={styles.eqRow}>
              {EQ_BARS.map((mult, idx) => {
                const scaleY = wave.interpolate({
                  inputRange: [0, 1],
                  outputRange: idx % 2 === 0 ? [0.35, mult] : [mult, 0.4],
                });
                return (
                  <Animated.View
                    key={idx}
                    style={[
                      styles.eqBar,
                      {
                        height: core * 0.5,
                        width: Math.max(2.5, core * 0.055),
                        transform: [{ scaleY }],
                      },
                    ]}
                  />
                );
              })}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  eqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  eqBar: {
    borderRadius: 999,
    backgroundColor: 'rgba(4, 47, 43, 0.78)',
  },
});
