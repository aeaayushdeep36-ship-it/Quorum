import type { THEME_IDS } from './constants';

export type ThemeId = (typeof THEME_IDS)[number];

export interface ThemeHints {
  label: string;
  /** Logistics a plan for this kind of event must not forget. */
  requiredLogistics: readonly string[];
  /** Typical share of the budget per category, in percent (guidance only). */
  typicalBudgetPercent: Readonly<Record<string, number>>;
  /** Risks the Devil's Advocate should probe first. */
  riskFocus: readonly string[];
}

export const THEME_HINTS: Readonly<Record<ThemeId, ThemeHints>> = {
  cultural: {
    label: 'Cultural Fest',
    requiredLogistics: [
      'stage, sound and lighting',
      'permissions from college/authorities and sound permission',
      'security and crowd control',
      'sponsor outreach',
      'green rooms and performer coordination',
    ],
    typicalBudgetPercent: { venue: 15, sound_lights: 25, food: 20, decor: 10, safety: 8, other: 7 },
    riskFocus: [
      'power backup / generator',
      'weather for outdoor stages',
      'noise permissions',
      'crowd safety',
    ],
  },
  techfest: {
    label: 'Techfest / Hackathon',
    requiredLogistics: [
      'reliable Wi-Fi and internet backup',
      'power strips and extension boards',
      'judges and mentors',
      'prizes and swag',
      'registration and volunteer desk',
    ],
    typicalBudgetPercent: {
      venue: 15,
      food: 30,
      prizes: 20,
      logistics: 15,
      marketing: 5,
      other: 5,
    },
    riskFocus: ['overnight security', 'power backup', 'food at odd hours', 'network congestion'],
  },
  workshop: {
    label: 'Workshop / Seminar',
    requiredLogistics: [
      'speaker confirmation and travel',
      'projector, mics and AV check',
      'attendee registration and certificates',
      'printed material or digital handouts',
    ],
    typicalBudgetPercent: { venue: 20, food: 25, logistics: 20, marketing: 10, other: 10 },
    riskFocus: ['speaker no-show', 'AV failure', 'registration overflow'],
  },
  sports: {
    label: 'Sports Meet',
    requiredLogistics: [
      'ground booking and marking',
      'referees and scorers',
      'first aid and medical support',
      'equipment, trophies and medals',
      'drinking water and refreshments',
    ],
    typicalBudgetPercent: { venue: 15, prizes: 25, safety: 10, food: 20, logistics: 15, other: 5 },
    riskFocus: ['injuries and first aid', 'weather and heat', 'fixture clashes'],
  },
  freshers: {
    label: 'Freshers Party',
    requiredLogistics: [
      'venue and permissions',
      'DJ / music and sound',
      'host and games',
      'food and beverages',
      'photography',
    ],
    typicalBudgetPercent: { venue: 20, food: 30, sound_lights: 20, decor: 10, other: 10 },
    riskFocus: ['crowd and safety', 'noise limits', 'food headcount accuracy'],
  },
  farewell: {
    label: 'Farewell',
    requiredLogistics: [
      'venue and seating',
      'memento / gifts',
      'photo and video',
      'speeches and program flow',
      'food and cake',
    ],
    typicalBudgetPercent: { venue: 20, food: 30, decor: 10, other: 25 },
    riskFocus: ['program overrun', 'catering quantity', 'AV for slideshow'],
  },
  birthday: {
    label: 'Birthday',
    requiredLogistics: [
      'venue booking',
      'custom cake with lead time',
      'decorations',
      'food and drinks',
      'music and games',
    ],
    typicalBudgetPercent: { venue: 25, food: 35, decor: 15, other: 15 },
    riskFocus: [
      'custom cake and venue lead times',
      'headcount changes',
      'weather for outdoor venues',
    ],
  },
  custom: {
    label: 'Custom Event',
    requiredLogistics: [
      'venue and permissions',
      'food and refreshments',
      'logistics and volunteers',
    ],
    typicalBudgetPercent: { venue: 25, food: 30, logistics: 15, other: 15 },
    riskFocus: ['missing permissions', 'first aid', 'power backup', 'vendor lead times'],
  },
};
