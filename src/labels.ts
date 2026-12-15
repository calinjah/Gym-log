import type { Equipment, Level, Pattern, Section } from './types'

export const PATTERN_LABELS: Record<Pattern, string> = {
  warmup: 'Warm-up',
  skill: 'Skill',
  squat: 'Squat',
  lunge: 'Lunge / single leg',
  hinge: 'Hinge (hips)',
  hpush: 'Horizontal push',
  vpush: 'Vertical push / dip',
  hpull: 'Horizontal pull (row)',
  vpull: 'Vertical pull',
  core: 'Core',
  stretch: 'Stretch',
  sideDelt: 'Side shoulders',
  calves: 'Calves',
}

export const SECTION_LABELS: Record<Section, string> = {
  warmup: 'Warm-up',
  skill: 'Skill',
  rampUp: 'Ramp-up',
  accessory: 'Accessories',
  core: 'Core',
  stretch: 'Stretch',
}

export const EQUIPMENT_LABELS: Record<Equipment, string> = {
  bar: 'Pull-up bar',
  rings: 'Rings',
  dip: 'Dip bars',
  band: 'Bands',
  barbell: 'Barbell & rack',
  dumbbells: 'Dumbbells',
  bench: 'Bench',
  cable: 'Cable machine',
  machines: 'Weight machines',
  kettlebell: 'Kettlebell',
}

export const LEVEL_LABELS: Record<Level, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}
