/**
 * Small pictures for the weather buttons: the view down a straight under each sky. Drawn here as SVG (no picture files,
 * no emoji), in the game's flat colours. `decorateWeatherPills` puts one above each button's name.
 */
let serial = 0;

// Each scene is 96 x 28 (the buttons are wide and low), horizon at y 20.
const ROAD = (road, line, grass) => `
  <rect x="0" y="20" width="96" height="8" fill="${grass}"/>
  <path d="M47 20h2l13 8H34z" fill="${road}"/>
  <path d="M47.8 21h.4l.5 1.7h-1.4zM47 24.2h2l.8 3.8h-3.6z" fill="${line}"/>`;

const SKY = (id, stops) => `
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops
    .map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`).join('')}</linearGradient></defs>
  <rect width="96" height="20" fill="url(#${id})"/>`;

// Progressively darker cloud, longer streaks and denser spray across the straight.
function rainScene(id, sky, horizon, cloud, count, length) {
  const streaks = Array.from({ length: count }, (_, i) => {
    const x = (i + 0.5) * 96 / count;
    return `M${x} ${i % 2 ? 13 : 10}l${-length / 2} ${length}`;
  }).join('');
  return `
    ${SKY(id, [[0, sky], [1, horizon]])}
    <path fill="${cloud}" d="M0 9V0h96v10q-9 2-14-3-8 5-16 0-7 5-14 1-9 5-17-1-7 4-13 0Q12 12 0 9Z"/>
    ${ROAD('#42576b', '#c6eeff', '#21494c')}
    <path d="${streaks}" stroke="#daf7ff" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M24 23h9m32 2h10m-36 1h5m7-3h3" stroke="#a4dcf9" opacity=".7"/>`;
}

const SCENES = {
  lightRain: id => rainScene(id, '#5686a6', '#90bcc6', '#c4d8e4', 6, 3),
  rain: id => rainScene(id, '#324572', '#567ea5', '#8197b6', 12, 6),
  heavyRain: id => rainScene(id, '#11182e', '#354967', '#465674', 24, 10),
  // High sun in a clear blue sky, two small clouds
  afternoon: (id) => `
    ${SKY(id, [[0, '#1f6fd0'], [1, '#a9d6f7']])}
    <circle cx="70" cy="8" r="8.5" fill="#fff6c9" opacity="0.22"/>
    <circle cx="70" cy="8" r="4.6" fill="#fff3ae"/>
    <path d="M11 13h14a3.6 3.6 0 0 0-6.2-2.3A3.6 3.6 0 0 0 12.4 11 2 2 0 0 0 11 13z" fill="#fff" opacity="0.9"/>
    <path d="M33 7.5h8a2.2 2.2 0 0 0-3.8-1.3A2.2 2.2 0 0 0 33 7.5z" fill="#fff" opacity="0.6"/>
    ${ROAD('#30343f', '#f4f6f8', '#1f7a43')}`,
  // The sun on the horizon at the end of the straight
  golden: (id) => `
    ${SKY(id, [[0, '#3a2a72'], [0.5, '#e8543c'], [1, '#ffc45c']])}
    <circle cx="48" cy="20" r="12" fill="#ffd98a" opacity="0.26"/>
    <circle cx="48" cy="20" r="6.6" fill="#fff0c0"/>
    <path d="M8 13.5h20M66 11.5h22M15 17h13M68 16h15" stroke="#ffd9a0" stroke-width="0.9" stroke-linecap="round" opacity="0.6"/>
    ${ROAD('#241a2c', '#ffcf8a', '#3a2433')}
    <path d="M47.4 20h1.2l4.4 8h-10z" fill="#ffb36a" opacity="0.3"/>`,
  // A flat grey sky under layers of cloud
  overcast: (id) => `
    ${SKY(id, [[0, '#5f6c7c'], [1, '#aeb8c3']])}
    <path d="M4 8h30a5 5 0 0 0-8.6-3.4A6.4 6.4 0 0 0 13.6 3.4 5.4 5.4 0 0 0 5.4 5.4 2.2 2.2 0 0 0 4 8z" fill="#e3e8ed"/>
    <path d="M44 12h40a5 5 0 0 0-8-3.8 7 7 0 0 0-13.2-.8 5 5 0 0 0-8.8 1.8A3.4 3.4 0 0 0 44 12z" fill="#c5cdd6"/>
    <path d="M18 16h26a3.6 3.6 0 0 0-6-2.6 5 5 0 0 0-9.4.2 3.4 3.4 0 0 0-6.2.6A2.6 2.6 0 0 0 18 16z" fill="#8d98a5"/>
    <path d="M62 17.5h20a3 3 0 0 0-5-2.1 4 4 0 0 0-7.6.2A2.8 2.8 0 0 0 62 17.5z" fill="#8d98a5" opacity="0.8"/>
    ${ROAD('#353a44', '#d5dae0', '#2f5e40')}`,
};

/** The picture for one weather, as an SVG string ('' for a weather without one). */
export function weatherArt(key) {
  const scene = SCENES[key];
  if (!scene) return '';
  return `<svg class="wx-art" viewBox="0 0 96 28" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${scene(`wx${serial++}`)}</svg>`;
}

/** Puts the picture above the name on every weather button of these rows. Safe to call again. */
export function decorateWeatherPills(rowIds) {
  for (const id of rowIds) {
    for (const btn of document.querySelectorAll(`#${id} button[data-val]`)) {
      if (btn.querySelector('.wx-art')) continue;
      const art = weatherArt(btn.dataset.val);
      if (!art) continue;
      const name = btn.textContent.replace(/^[^\p{L}]+/u, '').trim(); // (older markup had an emoji in front)
      btn.classList.add('wx-pill');
      btn.innerHTML = `${art}<span class="wx-name"></span>`;
      btn.querySelector('.wx-name').textContent = name;
    }
  }
}

/** Changes a weather button's name and keeps its picture. */
export function setWeatherPillName(btn, name) {
  if (!btn) return;
  const span = btn.querySelector('.wx-name');
  if (span) span.textContent = name;
  else btn.textContent = name;
}
