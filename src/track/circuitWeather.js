// The weather on each circuit: its own (see trackRegistry.js), until the player picks another one for it.
import { rainAmount } from './rain.js';
import { getTrackCatalogEntry } from './trackRegistry.js';

const KEY = 'f1_gn_weather_v1';

function picked() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export function circuitWeather(trackId) {
  const own = getTrackCatalogEntry(trackId).weather;
  const pick = picked()[trackId];
  return ['afternoon', 'golden', 'overcast'].includes(pick) || rainAmount(pick) > 0 ? pick : own;
}

/** Every circuit back to its own weather. */
export function forgetWeather() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // storage unavailable
  }
}

export function rememberWeather(trackId, weather) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...picked(), [trackId]: weather }));
  } catch {
    // storage unavailable
  }
}
