/**
 * Configurazione centrale, definizioni attività, piani settimanali e limiti di validazione.
 * Preserva fedelmente i testi, i colori e l'ordine della baseline (D1, D2, D4).
 */

export const SCHEMA_VERSION = 2;

export const STORAGE_KEYS = Object.freeze({
  META: 'yago_meta',
  SETTINGS: 'yago_settings',
  ACTIVE_TIMER: 'yago_active_timer',
  HISTORY: 'yago_history',
  WEEK_PREFIX: 'yago_week_',
  LEGACY_SETTINGS: 'ys',
  LEGACY_WEEK_PREFIX: 'yw',
});

export const DAYS = Object.freeze(['LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB', 'DOM']);
export const DAY_NAMES = Object.freeze([
  'Lunedì',
  'Martedì',
  'Mercoledì',
  'Giovedì',
  'Venerdì',
  'Sabato',
  'Domenica',
]);

export const DAY_COLORS = Object.freeze([
  '#FF6B6B',
  '#FF9F45',
  '#F5B700',
  '#4CBB6E',
  '#4D96FF',
  '#4D96FF',
  '#9B5DE5',
]);

export const COLORS = Object.freeze({
  DARK: '#2B2D42',
  WHITE: '#fff',
});

export const DEFAULT_SETTINGS = Object.freeze({
  sw: 60,   // Minuti Switch, missione completa
  red: 30,  // Minuti Switch, missione non completa
  all: 60,  // Minuti domenica con tutte le stelle
  jp: 5,    // Minuti pausa Jolly
  jn: 2,    // Gettoni Jolly al giorno
});

export const SETTINGS_LIMITS = Object.freeze({
  sw: { min: 5, max: 180, label: 'Minuti Switch, missione completa' },
  red: { min: 0, max: 180, label: 'Minuti Switch, missione non completa' },
  all: { min: 0, max: 180, label: 'Minuti domenica con tutte le stelle' },
  jp: { min: 1, max: 30, label: 'Minuti pausa Jolly' },
  jn: { min: 0, max: 10, label: 'Gettoni Jolly al giorno' },
});

/** Finestra di grazia in secondi per annullare un Jolly (Decisione D3). */
export const JOLLY_GRACE_SECONDS = 10;

/** Soglia avviso prima della fine della sessione Switch (5 minuti). */
export const SWITCH_WARNING_SECONDS = 300;

/** Stelle serali (lunedì–venerdì): 4 stelle/giorno = 20 stelle max, 25 min extra max. */
export const STAR_POINTS = Object.freeze([2, 1, 1, 1]);
export const STAR_LABELS = Object.freeze([
  'Spengo la Switch senza litigare',
  'Mattina e scuola senza parolacce',
  'Pomeriggio e sera senza parolacce',
  'Non chiedo tempo in più per la Switch',
]);

export const MAX_WEEKLY_STARS = STAR_POINTS.length * 5; // 20
export const MAX_WEEKLY_EXTRA_MINUTES =
  STAR_POINTS.reduce((sum, p) => sum + p, 0) * 5; // 25

function makeActivity(id, l, x, c, p, tc, extra = {}) {
  return Object.freeze({ id, l, x, c, p, tc, ...extra });
}

export const ACTIVITIES = Object.freeze({
  MAT: makeActivity('mat', 'MATTINO', 'Mi lavo, mi vesto, faccio colazione', '#F5B700', '#FFF8DC', COLORS.DARK),
  POM: makeActivity('pom', 'POMERIGGIO', 'Merenda e 15 minuti di relax libero (no schermi)', '#FF9F45', '#FFF1E0', COLORS.DARK),
  TOR: makeActivity('tor', 'APPENA TORNO', 'Controllo di avere lo zaino e la merenda', '#4CBB6E', '#E8F7EC', COLORS.WHITE),
  BLO: makeActivity('blo', 'BLOCCO GIOCHI', 'Timer 10 minuti. Metto a posto i giochi sul pavimento', '#2EC4B6', '#E0F7F5', COLORS.WHITE, { tm: 600 }),
  PRE: makeActivity('pre', 'PREPARAZIONE', 'Timer 5 minuti. Preparo lo zaino', '#4D96FF', '#E8F1FF', COLORS.WHITE, { tm: 300 }),
  RIC: makeActivity('ric', 'RICOMPENSA!', 'Tempo di SWITCH', '#FF5A5F', '#FFECEC', COLORS.WHITE, { sw: true }),
  AVV: makeActivity('avv', 'AVVISO', 'Salvo e spengo al suono', '#9B5DE5', '#F3EBFF', COLORS.WHITE),
  SE1: makeActivity('se1', 'SERA', 'Doccia/pigiama, cena, lavare i denti', '#D6336C', '#FFE8F0', COLORS.WHITE),
  SE2: makeActivity('se2', 'SERA', 'Momento calmo e nanna', '#5C4DB1', '#ECE9FA', COLORS.WHITE),
  POMC: makeActivity('pom', 'POMERIGGIO COMPITI', 'Faccio i compiti e comincio il riordino dello zaino', '#FF9F45', '#FFF1E0', COLORS.DARK),
  POMS: makeActivity('tor', 'POMERIGGIO SCOUT', 'Preparo lo zaino scout e vado agli scout', '#4CBB6E', '#E8F7EC', COLORS.WHITE),
  ORG: makeActivity('tor', 'ORGANIZZO DOMANI', 'Finire i compiti e preparo lo zaino per domani', '#4CBB6E', '#E8F7EC', COLORS.WHITE),
  RICD: makeActivity('ric', 'RICOMPENSA!', 'Gioco con i minuti guadagnati durante la settimana', '#FF5A5F', '#FFECEC', COLORS.WHITE, { sw: true }),
});

/**
 * Ordine attività feriali preservato come da Decisione D4:
 * POMERIGGIO prima di APPENA TORNO.
 */
const WEEKDAY_ACTIVITIES = Object.freeze([
  ACTIVITIES.MAT,
  ACTIVITIES.POM,
  ACTIVITIES.TOR,
  ACTIVITIES.BLO,
  ACTIVITIES.PRE,
  ACTIVITIES.RIC,
  ACTIVITIES.AVV,
  ACTIVITIES.SE1,
  ACTIVITIES.SE2,
]);

const SATURDAY_ACTIVITIES = Object.freeze([
  ACTIVITIES.MAT,
  ACTIVITIES.POMC,
  ACTIVITIES.POMS,
  ACTIVITIES.BLO,
  ACTIVITIES.RIC,
  ACTIVITIES.AVV,
  ACTIVITIES.SE1,
  ACTIVITIES.SE2,
]);

const SUNDAY_ACTIVITIES = Object.freeze([
  ACTIVITIES.MAT,
  ACTIVITIES.POM,
  ACTIVITIES.ORG,
  ACTIVITIES.BLO,
  ACTIVITIES.RICD,
  ACTIVITIES.AVV,
  ACTIVITIES.SE1,
  ACTIVITIES.SE2,
]);

/**
 * Piani settimanali (indice 0 = Lunedì ... 6 = Domenica).
 *
 * Regole di sblocco approvate:
 * - D1 (Lun-Ven): solo BLOCCO GIOCHI ('blo') + PREPARAZIONE ('pre').
 * - Sabato: POMERIGGIO COMPITI ('pom') + POMERIGGIO SCOUT ('tor').
 * - D2 (Domenica): nessun prerequisito extra; i minuti già guadagnati sono utilizzabili.
 */
export const WEEKLY_PLAN = Object.freeze([
  WEEKDAY_ACTIVITIES,
  WEEKDAY_ACTIVITIES,
  WEEKDAY_ACTIVITIES,
  WEEKDAY_ACTIVITIES,
  WEEKDAY_ACTIVITIES,
  SATURDAY_ACTIVITIES,
  SUNDAY_ACTIVITIES,
]);

export const UNLOCK_REQUIRED_IDS = Object.freeze([
  Object.freeze(['blo', 'pre']), // Lunedì (D1)
  Object.freeze(['blo', 'pre']), // Martedì (D1)
  Object.freeze(['blo', 'pre']), // Mercoledì (D1)
  Object.freeze(['blo', 'pre']), // Giovedì (D1)
  Object.freeze(['blo', 'pre']), // Venerdì (D1)
  Object.freeze(['pom', 'tor']), // Sabato (Compiti e Scout)
  Object.freeze([]),             // Domenica (D2: minuti già guadagnati sempre utilizzabili)
]);

/** Formatta una durata in minuti in italiano naturale (es. 60 -> "1 ora", 45 -> "45 minuti"). */
export function formatMinutesLabel(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m === 60) return '1 ora';
  if (m === 1) return '1 minuto';
  return `${m} minuti`;
}

/** Intestazione descrittiva del giorno, sempre allineata alle regole e ai parametri correnti. */
export function getDayHeader(dayIndex, settings = DEFAULT_SETTINGS) {
  const fullLabel = formatMinutesLabel(settings.sw);
  if (dayIndex < 5) {
    return `Da lunedì a venerdì: completo Blocco Giochi e Preparazione zaino per sbloccare ${fullLabel} di Switch!`;
  }
  if (dayIndex === 5) {
    return `Sabato: completo compiti e scout per sbloccare ${fullLabel} di Switch!`;
  }
  return 'Domenica: i minuti guadagnati con le stelle in settimana sono già pronti da usare per la Switch!';
}
