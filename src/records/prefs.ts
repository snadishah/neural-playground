import * as v from 'valibot';

export const PACES = { slow: 3, steady: 20, max: null } as const;
export type Pace = keyof typeof PACES;
export type Theme = 'system' | 'light' | 'dark';

const count = v.fallback(v.pipe(v.number(), v.integer(), v.minValue(0)), 0);
const CountersSchema = v.object({
  journeys: count, runs: count, lessons: count, days: count,
});
/** Aggregate counts only. No content, identifiers or timestamps beyond the last active day. */
export type Counters = v.InferOutput<typeof CountersSchema>;
export const NO_COUNTS: Counters = { journeys: 0, runs: 0, lessons: 0, days: 0 };

const LessonSchema = v.object({
  step: count,
  answers: v.fallback(v.record(v.string(), v.string()), {}),
  done: v.fallback(v.boolean(), false),
});
export type LessonProgress = v.InferOutput<typeof LessonSchema>;

const PrefsSchema = v.object({
  version: v.literal(1),
  theme: v.fallback(v.picklist(['system', 'light', 'dark']), 'system'),
  pace: v.fallback(v.picklist(['slow', 'steady', 'max']), 'steady'),
  shortcuts: v.fallback(v.boolean(), true),
  /** Whether the introduction was finished or skipped. */
  introduced: v.fallback(v.boolean(), false),
  math: v.fallback(v.boolean(), false),
  lastRun: v.fallback(v.nullable(v.string()), null),
  baseline: v.fallback(v.nullable(v.string()), null),
  lastDay: v.fallback(v.nullable(v.pipe(v.string(), v.maxLength(10))), null),
  counters: v.fallback(CountersSchema, NO_COUNTS),
  lessons: v.fallback(v.record(v.string(), LessonSchema), {}),
});
export type Prefs = v.InferOutput<typeof PrefsSchema>;

export const DEFAULT_PREFS: Prefs = {
  version: 1, theme: 'system', pace: 'steady', shortcuts: true, introduced: false, math: false,
  lastRun: null, baseline: null, lastDay: null, counters: NO_COUNTS, lessons: {},
};
/** Also read by public/theme-init.js, which sets the theme before first paint. */
export const PREFS_KEY = 'neural-playground:prefs';

/** Bad fields fall back one by one; an unreadable record falls back entirely. */
export function parsePrefs(text: string | null): Prefs {
  if (text === null) return DEFAULT_PREFS;
  try {
    const result = v.safeParse(PrefsSchema, JSON.parse(text));
    return result.success ? result.output : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function loadPrefs(): Prefs {
  try {
    return parsePrefs(localStorage.getItem(PREFS_KEY));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: Prefs): boolean {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

/** Order matters: the meaningful journey is train, pause, inspect, then one step. */
export const JOURNEY = ['train', 'pause', 'inspect', 'step'] as const;
export type JourneyEvent = (typeof JOURNEY)[number];

/** Returns the new position; a value equal to JOURNEY.length means it just completed. */
export function advanceJourney(position: number, event: JourneyEvent): number {
  const at = position >= JOURNEY.length ? 0 : position;
  if (JOURNEY[at] === event) return at + 1;
  return event === 'train' ? 1 : at;
}
