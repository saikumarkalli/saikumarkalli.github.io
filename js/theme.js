/* Turns weather and time of day into colours, labels and scene settings. */
(site => {
  'use strict';
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(' ')})`;

  // sky: [top, middle, horizon]; cloud: [high, low]
  // sun: [x, y] from bottom-left of the hero. At dawn and sunset it is a spot in the landscape image, beside the main peak.
  const TIMES = {
    dawn:   { sky: ['#263a66', '#4d4878', '#ffc9a3'], cloud: ['#544f80', '#dc9c98'], ground: '#1f2a49', sun: [.765, .665], disc: '#ffe2bd', night: 0 },
    day:    { sky: ['#69b1ea', '#a6d3f4', '#e8f4fa'], cloud: ['#ffffff', '#ffffff'], ground: '#2f6f73', sun: [.80, .76], disc: '#fff6d2', night: 0 },
    sunset: { sky: ['#2a1c49', '#8c3a66', '#ffab61'], cloud: ['#532b5c', '#d9655f'], ground: '#25163a', sun: [.765, .70], disc: '#ffe0a1', night: 0 },
    night:  { sky: ['#070c1f', '#131d40', '#33436f'], cloud: ['#1b2546', '#2c3a63'], ground: '#060a18', sun: [.79, .74], disc: '#e8ecff', night: 1 }
  };
  const WEATHER = {
    clear:  { cover: .34, fog: 0,   rain: 0,   snow: 0, haze: 0, air: .055, land: [1, 1, 1] },
    cloudy: { cover: .72, fog: .08, rain: 0,   snow: 0, haze: .75, air: .09, land: [.88, .92, .95], sky: ['#8fb2cb', '#b9cedb', '#e2e9ec'] },
    rain:   { cover: .86, fog: .15, rain: .7,  snow: 0, haze: .95, air: .17, land: [.50, .57, .62], sky: ['#32465a', '#486075', '#8499a8'], cloud: ['#26374a', '#5f7486'] },
    storm:  { cover: .95, fog: .12, rain: 1,   snow: 0, haze: 1,   air: .14, land: [.31, .35, .41], sky: ['#19202d', '#2b3546', '#606b78'], cloud: ['#0f151e', '#4a5666'] },
    snow:   { cover: .45, fog: .25, rain: 0,   snow: 1, haze: .95, air: .17, land: [.90, .95, 1], sky: ['#b5c6d6', '#d2dde6', '#f0f4f7'] },
    fog:    { cover: .30, fog: 1.25, rain: 0,   snow: 0, haze: .95, air: .42, land: [.80, .84, .86], sky: ['#aab8bf', '#c6cfd2', '#dfe3e2'] }
  };
  const LABEL = {
    clear: { dawn: 'Clear dawn', day: 'Clear sky', sunset: 'Clear sunset', night: 'Clear night' },
    cloudy: 'Cloudy', rain: 'Raining', storm: 'Stormy', snow: 'Snowing', fog: 'Foggy'
  };
  const HINT = {
    clear: { dawn: 'Move around and the birds follow you.', day: 'Move around to stir up the breeze.', sunset: 'Move around and the birds follow you.', night: 'Move around to join up the stars. Click for a shooting star.' },
    cloudy: 'Move around to part the clouds.', rain: 'Move around with your umbrella.',
    storm: 'Move around to light the clouds. Click for lightning.', snow: 'Move around to swirl the snow.', fog: 'Move around to clear the fog.'
  };
  const pick = (table, w, t) => typeof table[w] === 'string' ? table[w] : table[w][t];
  const touch = matchMedia('(pointer: coarse)').matches;
  function hint(weather, time) {
    const text = pick(HINT, weather, time);
    return touch ? text.replace('Move around', 'Slide a finger').replace('Click', 'Tap') : text;
  }

  // On phones a high sun or moon sits between the buttons and the peak, clear of the text.
  function discSpot(time) {
    const [x, y] = TIMES[time].sun;
    if (time === 'dawn' || time === 'sunset') { const r = landRect(); return [r.x + x * r.w, r.y + y * r.h]; }
    return innerWidth < 700 ? [.855, .515] : [x, y];
  }

  // Where the landscape image sits in the hero, as fractions from bottom-left.
  // Wide screens show all of it. Phones crop in on the main peak.
  function landRect() {
    const hero = document.getElementById('hero'), W = hero.clientWidth, H = hero.clientHeight;
    const width = Math.max(W, .52 * H * 2.4), w = width / W, h = width / 2.4 / H;
    return { x: Math.min(0, Math.max(1 - w, .5 - .645 * w)), y: Math.min(0, .68 - h), w, h };
  }

  function resolve(weather, time) {
    const T = TIMES[time], W = WEATHER[weather];
    let sky = T.sky.map(hex), cloud = T.cloud.map(hex), ground = hex(T.ground);
    if (W.sky) {
      const dim = time === 'night' && weather === 'snow' ? .42 : { day: 1, dawn: .4, sunset: .38, night: .2 }[time];
      const strength = time === 'day' ? W.haze : W.haze * .6;
      const dimmed = list => list.map(h => hex(h).map(v => v * dim));
      sky = sky.map((c, i) => mix(c, dimmed(W.sky)[i], strength));
      if (W.cloud) cloud = cloud.map((c, i) => mix(c, dimmed(W.cloud)[i], strength));
      if (!W.cloud && time !== 'day') cloud = cloud.map(c => c.map(v => v * .7));   // keeps light text readable
      if (time === 'day') ground = mix(ground, sky[1].map(v => v * .5), .7);
    }
    // Clear skies use a landscape lit from that direction; everything else uses the overcast one, tinted
    const clear = weather === 'clear', shade = clear ? [1, 1, 1] : { day: [1, 1, 1], dawn: [.60, .54, .68], sunset: [.62, .47, .56], night: [.19, .24, .36] }[time];
    const landImage = !clear ? 'overcast' : time === 'night' ? 'moonlight' : time;
    const mist = { dawn: .75, day: 0, sunset: .3, night: .25 }[time] * (clear ? 1 : .5) + W.rain * .35 + Math.min(1, W.fog) * .5;
    const darkInk = time === 'day' && weather !== 'rain' && weather !== 'storm';
    return { sky, cloud, ground, darkInk, sun: discSpot(time), disc: hex(T.disc), night: T.night, open: hex(T.sky[1]),
      sunny: 1 - W.haze * .92, cover: clear && (time === 'dawn' || time === 'sunset') ? .5 : W.cover, fog: W.fog, rain: W.rain, snow: W.snow,
      air: W.air * (time === 'night' ? .55 : 1), mist, land: W.land.map((v, i) => v * shade[i]), landImage };
  }

  site.theme = { TIMES, WEATHER, resolve, discSpot, landRect, mix, css, hint, label: (w, t) => pick(LABEL, w, t) };
})(window.site = window.site || {});
