// Lightweight static track catalog with Vite code-split dynamic loaders!
// Each circuit's GPS sample array & metadata lives in its own separate chunk loaded ONLY when selected.

export const TRACK_CATALOG = [
  {
    id: 'interlagos',
    weather: 'golden',
    shortName: 'INTERLAGOS',
    name: 'Autódromo José Carlos Pace',
    gpName: 'SÃO PAULO GP',
    country: 'Brazil',
    flag: '🇧🇷',
    lengthKm: '4.309 km',
    turns: 15,
    direction: 'CCW',
    elevationDeltaM: 43,
    comingSoon: false,
    load: () => import('./interlagosData.js').then((m) => m.TRACK_DEF || m.default),
  },
  {
    id: 'imola',
    weather: 'afternoon',
    shortName: 'IMOLA',
    name: 'Autodromo Enzo e Dino Ferrari',
    gpName: 'EMILIA-ROMAGNA GP',
    country: 'Italy',
    flag: '🇮🇹',
    lengthKm: '4.909 km',
    turns: 19,
    direction: 'CCW',
    elevationDeltaM: 33,
    comingSoon: false,
    load: () => import('./imolaData.js').then((m) => m.TRACK_DEF || m.default),
  },
  {
    id: 'silverstone',
    weather: 'overcast',
    shortName: 'SILVERSTONE',
    name: 'Silverstone Circuit',
    gpName: 'BRITISH GP',
    country: 'United Kingdom',
    flag: '🇬🇧',
    lengthKm: '5.891 km',
    turns: 18,
    direction: 'CW',
    elevationDeltaM: 11,
    comingSoon: false,
    load: () => import('./silverstoneData.js').then((m) => m.TRACK_DEF || m.default),
  },
  {
    id: 'monza',
    weather: 'golden',
    shortName: 'MONZA',
    name: 'Autodromo Nazionale Monza',
    gpName: 'ITALIAN GP',
    country: 'Italy',
    flag: '🇮🇹',
    lengthKm: '5.793 km',
    turns: 11,
    direction: 'CW',
    elevationDeltaM: 12,
    comingSoon: false,
    load: () => import('./monzaData.js').then((m) => m.TRACK_DEF || m.default),
  },
  {
    id: 'monaco',
    weather: 'afternoon',
    shortName: 'MONACO',
    name: 'Circuit de Monaco',
    gpName: 'MONACO GP',
    country: 'Monaco',
    flag: '🇲🇨',
    lengthKm: '3.337 km',
    turns: 19,
    direction: 'CW',
    elevationDeltaM: 42,
    comingSoon: false,
    load: () => import('./monacoData.js').then((m) => m.TRACK_DEF || m.default),
  },
  {
    id: 'spa',
    weather: 'afternoon',
    shortName: 'SPA',
    name: 'Circuit de Spa-Francorchamps',
    gpName: 'BELGIAN GP',
    country: 'Belgium',
    flag: '🇧🇪',
    lengthKm: '7.004 km',
    turns: 19,
    direction: 'CW',
    elevationDeltaM: 102,
    comingSoon: false,
    load: () => import('./spaData.js').then((m) => m.TRACK_DEF || m.default),
  },
];

const _loadedCache = new Map();

export function getTrackCatalogEntry(trackId) {
  return TRACK_CATALOG.find((t) => t.id === trackId && !t.comingSoon) || TRACK_CATALOG[0];
}

export async function loadTrackDefinition(trackId = 'interlagos') {
  const entry = getTrackCatalogEntry(trackId);
  if (_loadedCache.has(entry.id)) {
    return _loadedCache.get(entry.id);
  }
  const def = await entry.load();
  _loadedCache.set(entry.id, def);
  return def;
}
