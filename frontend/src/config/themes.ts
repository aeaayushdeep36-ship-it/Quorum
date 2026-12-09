import type { SelectableThemeId } from '../shared/types';

export const AGENT_ASSETS = {
  mastermind: '/assets/aistudio/Mastermind_2769acbc.png',
  workhorse: '/assets/aistudio/Worker_6cd9ef15.png',
  devils_advocate: '/assets/aistudio/Devil_s_Advocate_c65d9865.png',
} as const;

export interface AgentMeta {
  id: 'mastermind' | 'workhorse' | 'devils_advocate';
  name: string;
  role: string;
  tagline: string;
  image: string;
  solidVar: string;
  bgVar: string;
  inkVar: string;
  borderVar: string;
  processDetail: string;
}

export const AGENTS: AgentMeta[] = [
  {
    id: 'mastermind',
    name: 'Mastermind',
    role: 'Planner & Architect',
    tagline: 'Maps the dependency task graph before any number is written.',
    image: AGENT_ASSETS.mastermind,
    solidVar: 'var(--agent-mastermind-solid)',
    bgVar: 'var(--agent-mastermind-bg)',
    inkVar: 'var(--agent-mastermind-ink)',
    borderVar: 'var(--agent-mastermind-border)',
    processDetail:
      'Breaks your event brief into Wave 1 (Budget + Schedule) and Wave 2 (Backward-Planned Checklist) with domain-specific instructions.',
  },
  {
    id: 'workhorse',
    name: 'Workhorse',
    role: 'Parallel Builder',
    tagline: 'Executes independent waves in parallel and patches only failing tasks.',
    image: AGENT_ASSETS.workhorse,
    solidVar: 'var(--agent-workhorse-solid)',
    bgVar: 'var(--agent-workhorse-bg)',
    inkVar: 'var(--agent-workhorse-ink)',
    borderVar: 'var(--agent-workhorse-border)',
    processDetail:
      'Generates strict INR line items, venue-safe timelines, and dated vendor checklists—then revises targeted tasks across up to 3 rounds.',
  },
  {
    id: 'devils_advocate',
    name: "Devil's Advocate",
    role: 'Two-Layer Risk Auditor',
    tagline: 'Combines zero-hallucination code checks with domain risk auditing.',
    image: AGENT_ASSETS.devils_advocate,
    solidVar: 'var(--agent-critic-solid)',
    bgVar: 'var(--agent-critic-bg)',
    inkVar: 'var(--agent-critic-ink)',
    borderVar: 'var(--agent-critic-border)',
    processDetail:
      'Layer 1 checks math, overlaps, and past deadlines in pure code. Layer 2 hunts for missing NOCs, generators, power strips, and lead-time traps.',
  },
];

export interface ThemeConfig {
  id: SelectableThemeId;
  label: string;
  mood: string;
  summary: string;
  hints: string[];
  featured?: boolean;
  swatchPrimaryVar: string;
  swatchAccentVar: string;
  swatchCanvasVar: string;
  sample: {
    eventType: string;
    daysOut: number;
    budgetInr: number;
    guestCount: number;
    notes: string;
  };
  greetings: {
    mastermind: string;
    workhorse: string;
    devils_advocate: string;
  };
}

export const THEMES: ThemeConfig[] = [
  {
    id: 'cultural',
    label: 'Cultural Fest',
    mood: 'Marigold & Vermilion',
    summary: 'Outdoor stages, live bands, campus permissions, and crowd flow.',
    hints: ['Stage & PA rig', 'Outdoor sound NOC', 'Generator backup'],
    featured: true,
    swatchPrimaryVar: 'var(--swatch-cultural-primary)',
    swatchAccentVar: 'var(--swatch-cultural-accent)',
    swatchCanvasVar: 'var(--swatch-cultural-canvas)',
    sample: {
      eventType: 'Annual Cultural Fest',
      daysOut: 45,
      budgetInr: 50000,
      guestCount: 250,
      notes: 'Outdoor stage, live band, veg snacks',
    },
    greetings: {
      mastermind:
        'A cultural fest lives or dies by stage turnaround buffers and campus permission lead times.',
      workhorse:
        'Give me the crowd size and INR cap—I will balance stage production, catering, and decor cleanly.',
      devils_advocate:
        'I am already checking for generator backup, sound curfew NOCs, and realistic ₹/head catering math.',
    },
  },
  {
    id: 'techfest',
    label: 'Techfest / Hackathon',
    mood: 'Klein Cobalt & Acid Lime',
    summary: '24-hour power strips, high-density Wi-Fi, judging waves, and prizes.',
    hints: ['Power strips & UPS', 'Overnight security', 'Midnight fuel'],
    featured: true,
    swatchPrimaryVar: 'var(--swatch-techfest-primary)',
    swatchAccentVar: 'var(--swatch-techfest-accent)',
    swatchCanvasVar: 'var(--swatch-techfest-canvas)',
    sample: {
      eventType: '24-Hour Campus Hackathon',
      daysOut: 30,
      budgetInr: 60000,
      guestCount: 150,
      notes: '24-hour overnight, 30 teams, midnight snacks, demo judging',
    },
    greetings: {
      mastermind:
        'Hackathons demand wave-synced judging blocks and zero Wi-Fi or power distribution bottlenecks.',
      workhorse:
        'Ready to allocate prize pools, extension hardware, mentor hospitality, and 24-hour sustenance.',
      devils_advocate:
        'Overnight build? I will immediately flag missing extension boards, backup routers, and night security.',
    },
  },
  {
    id: 'workshop',
    label: 'Workshop / Seminar',
    mood: 'Botanical Emerald & Ochre',
    summary: 'Hands-on session kits, projector redundancy, and speaker hospitality.',
    hints: ['AV & mic check', 'Participant kits', 'High tea'],
    swatchPrimaryVar: 'var(--swatch-workshop-primary)',
    swatchAccentVar: 'var(--swatch-workshop-accent)',
    swatchCanvasVar: 'var(--swatch-workshop-canvas)',
    sample: {
      eventType: 'Design Systems Workshop',
      daysOut: 18,
      budgetInr: 25000,
      guestCount: 60,
      notes: 'College seminar hall, hands-on session, tea and snacks',
    },
    greetings: {
      mastermind:
        'Crisp hands-on learning blocks with dedicated buffer windows for live debugging and Q&A.',
      workhorse:
        'I will split printed workbooks, AV rentals, speaker honoraria, and refreshment breaks.',
      devils_advocate:
        'No workshop survives a dead HDMI adapter or missing backup lapel mic—I audit every tech fallback.',
    },
  },
  {
    id: 'sports',
    label: 'Sports Meet',
    mood: 'Track Crimson & Solar Gold',
    summary: 'Parallel match fixtures, hydration stations, referees, and medical standby.',
    hints: ['First-aid standby', 'Hydration & ORS', 'Shade canopies'],
    swatchPrimaryVar: 'var(--swatch-sports-primary)',
    swatchAccentVar: 'var(--swatch-sports-accent)',
    swatchCanvasVar: 'var(--swatch-sports-canvas)',
    sample: {
      eventType: 'Inter-College Athletics Meet',
      daysOut: 25,
      budgetInr: 45000,
      guestCount: 200,
      notes: 'Outdoor ground, morning start, trophies and hydration stations',
    },
    greetings: {
      mastermind:
        'Heat windows and non-overlapping ground fixtures will anchor the entire day schedule.',
      workhorse:
        'Ready to budget referees, field markings, trophies, canopy shade, and electrolyte stations.',
      devils_advocate:
        'Outdoor athletics without ORS hydration, shade tents, and a medical standby point will not pass.',
    },
  },
  {
    id: 'freshers',
    label: 'Freshers Party',
    mood: 'Tangerine Pop & Berry',
    summary: 'Icebreakers, DJ lighting, check-in queues, and welcome hampers.',
    hints: ['DJ & lighting', 'Entry wristbands', 'Photo backdrop'],
    swatchPrimaryVar: 'var(--swatch-freshers-primary)',
    swatchAccentVar: 'var(--swatch-freshers-accent)',
    swatchCanvasVar: 'var(--swatch-freshers-canvas)',
    sample: {
      eventType: 'Department Freshers Night',
      daysOut: 21,
      budgetInr: 40000,
      guestCount: 140,
      notes: 'Indoor auditorium, DJ night, veg dinner buffet',
    },
    greetings: {
      mastermind:
        'High-energy pacing with fast wristband check-in and smooth transition into dinner and music.',
      workhorse:
        'I will split DJ rig, lighting, buffet counters, photo backdrop, and welcome keepsakes.',
      devils_advocate:
        'I will audit entry queue bottlenecks, indoor sound curfews, and safe post-event dispersal.',
    },
  },
  {
    id: 'farewell',
    label: 'Farewell',
    mood: 'Champagne Blush & Mulberry',
    summary: 'Tribute reels, printed keepsakes, formal dinner, and citations.',
    hints: ['Tribute AV reel', 'Printed mementos', 'Formal dinner'],
    swatchPrimaryVar: 'var(--swatch-farewell-primary)',
    swatchAccentVar: 'var(--swatch-farewell-accent)',
    swatchCanvasVar: 'var(--swatch-farewell-canvas)',
    sample: {
      eventType: 'Senior Batch Farewell',
      daysOut: 28,
      budgetInr: 55000,
      guestCount: 120,
      notes: 'Formal dinner, custom printed mementos, tribute video screening',
    },
    greetings: {
      mastermind:
        'We will pace speeches, awards, and formal dinner so the evening feels warm and unhurried.',
      workhorse:
        'Keepsake mementos, photographer, floral decor, and catering split coming right up.',
      devils_advocate:
        'I will verify memento printing lead times and mandatory AV rehearsal slots before doors open.',
    },
  },
  {
    id: 'birthday',
    label: 'Birthday',
    mood: 'Confetti Berry & Cerulean',
    summary: 'Custom cake lead times, terrace decor, playlists, and intimate hosting.',
    hints: ['Cake lead time', 'Decor & lighting', 'Return favors'],
    swatchPrimaryVar: 'var(--swatch-birthday-primary)',
    swatchAccentVar: 'var(--swatch-birthday-accent)',
    swatchCanvasVar: 'var(--swatch-birthday-canvas)',
    sample: {
      eventType: '21st Birthday Celebration',
      daysOut: 3,
      budgetInr: 15000,
      guestCount: 35,
      notes: 'Terrace dinner, custom cake, acoustic playlist, string lights',
    },
    greetings: {
      mastermind:
        'Even short-notice celebrations work smoothly when backward deadlines are crystal clear.',
      workhorse:
        'Share the date, budget, and headcount—I will handle cake, food, decor, and buffer math.',
      devils_advocate:
        'Under 5 days away? I will compress the checklist to today/tomorrow and flag custom bakery lead-time risks.',
    },
  },
  {
    id: 'custom',
    label: 'Something Else',
    mood: 'Seafoam Paper & Teal',
    summary: 'Alumni mixers, indie demo days, community meetups, or any custom format.',
    hints: ['Bespoke task graph', 'Custom INR split', 'Tailored risk audit'],
    swatchPrimaryVar: 'var(--swatch-custom-primary)',
    swatchAccentVar: 'var(--swatch-custom-accent)',
    swatchCanvasVar: 'var(--swatch-custom-canvas)',
    sample: {
      eventType: 'Indie Builders Demo Evening',
      daysOut: 14,
      budgetInr: 30000,
      guestCount: 80,
      notes: 'Co-working rooftop, 8 lightning demos, coffee and finger food',
    },
    greetings: {
      mastermind:
        'Tell me what you are creating and I will architect a bespoke dependency graph from scratch.',
      workhorse:
        'Any format, any guest count—strict integer INR math and conflict-free venue blocks.',
      devils_advocate:
        'Unconventional events hide unexpected blind spots. Let me stress-test your plan.',
    },
  },
];

export interface DemoScenario {
  id: string;
  label: string;
  subtitle: string;
  themeId: SelectableThemeId;
  eventType: string;
  daysOut: number;
  budgetInr: number;
  guestCount: number;
  notes: string;
  auditHighlight: string;
}

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'cultural-trap',
    label: 'Cultural Fest Budget Trap',
    subtitle: '45 days out · ₹50,000 · 250 guests',
    themeId: 'cultural',
    eventType: 'Annual Cultural Fest',
    daysOut: 45,
    budgetInr: 50000,
    guestCount: 250,
    notes: 'Outdoor stage, live band, veg snacks',
    auditHighlight: 'Catches 12% budget overflow, 30-min stage overlap, missing generator & sound NOC.',
  },
  {
    id: 'birthday-compression',
    label: 'Short-Notice Birthday',
    subtitle: '3 days out · ₹15,000 · 35 guests',
    themeId: 'birthday',
    eventType: '21st Birthday Celebration',
    daysOut: 3,
    budgetInr: 15000,
    guestCount: 35,
    notes: 'Terrace dinner, custom cake, acoustic playlist',
    auditHighlight: 'Compresses checklist to today/tomorrow and surfaces custom cake lead-time warning.',
  },
  {
    id: 'techfest-overnight',
    label: 'Techfest 24h Hackathon Audit',
    subtitle: '30 days out · ₹60,000 · 150 hackers',
    themeId: 'techfest',
    eventType: '24-Hour Campus Hackathon',
    daysOut: 30,
    budgetInr: 60000,
    guestCount: 150,
    notes: '24-hour overnight, 30 teams, midnight snacks',
    auditHighlight: 'Catches missing overnight security, extension boards, and midnight snack funding.',
  },
];

export function getThemeConfig(id: SelectableThemeId): ThemeConfig {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
