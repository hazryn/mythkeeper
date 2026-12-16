import type { Component } from 'vue';
import { BicepsFlexed, Brain, Drama, Eye, HeartPulse, Zap } from 'lucide-vue-next';

/** One icon for each of the six attributes, the same in every world (the keys are the engine's; only the names differ, Refleks in Kalvera, Zręczność in Eryndor). */
export const ATTRIBUTE_ICONS: Record<string, Component> = {
  str: BicepsFlexed,
  agi: Zap,
  end: HeartPulse,
  wit: Brain,
  per: Eye,
  cha: Drama,
};
