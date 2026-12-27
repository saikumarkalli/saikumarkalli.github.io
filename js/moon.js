/* Moon phase for any date, calculated in the browser. */
(site => {
  'use strict';
  // Angle of the moon ahead of the sun: 0 new, 90 first quarter, 180 full, 270 last quarter.
  // Main periodic terms from Meeus, Astronomical Algorithms, ch. 48.
  function moonAngle(date) {
    const T = (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525, sin = deg => Math.sin(deg * Math.PI / 180);
    const D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T, N = 134.9633964 + 477198.8675055 * T;
    const a = D + 6.289 * sin(N) - 2.1 * sin(M) + 1.274 * sin(2 * D - N) + .658 * sin(2 * D) + .214 * sin(2 * N) + .11 * sin(D);
    return ((a % 360) + 360) % 360;
  }
  const moonLit = a => (1 - Math.cos(a * Math.PI / 180)) / 2;
  function moonName(a) {
    const near = c => Math.abs(((a - c + 540) % 360) - 180) < 6.1;   // about half a day either side
    return near(0) ? 'New moon' : near(90) ? 'First quarter' : near(180) ? 'Full moon' : near(270) ? 'Last quarter'
      : a < 90 ? 'Waxing crescent' : a < 180 ? 'Waxing gibbous' : a < 270 ? 'Waning gibbous' : 'Waning crescent';
  }
  const moonText = a => `${moonName(a)}, ${Math.round(moonLit(a) * 100)}% lit`;

  site.moon = { angle: moonAngle, lit: moonLit, text: moonText };
})(window.site = window.site || {});
