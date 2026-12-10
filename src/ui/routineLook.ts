import {
  Sparkles,
  Sunrise,
  Target,
  WandSparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import type { TintName } from './theme';

const LOOKS: Record<string, { icon: LucideIcon; tint: TintName }> = {
  assistant: { icon: Sparkles, tint: 'teal' },
  morning_brief: { icon: Sunrise, tint: 'amber' },
  focus_mode: { icon: Target, tint: 'pink' },
  quick_responder: { icon: Zap, tint: 'blue' },
};

/** Icon and colour for a routine; custom ones share a violet wand. */
export function routineLook(id: string): { icon: LucideIcon; tint: TintName } {
  return LOOKS[id] ?? { icon: WandSparkles, tint: 'violet' };
}
