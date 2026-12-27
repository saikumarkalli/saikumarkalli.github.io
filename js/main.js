/* Starts the page: launch screen, theme, pointer and drawing loop. */
(site => {
  'use strict';
  const { theme, moon, weather } = site;
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hero = $('hero'), view = $('view');

  const state = { weather: 'clear', time: 'sunset', place: null, temp: null, wind: .3, moon: moon.angle(new Date()), south: false, flash: 0, preview: false, searching: false };
  const pointer = { x: .62, y: .55, sx: .62, sy: .55, vx: 0, vy: 0, active: 0, engaged: 0 };
  const sky = site.createSky($('sky'), { instant: reduced, onLoad: () => { air.seed(); dirty = ready = true; since = 0; if (reduced) draw(0); } }), air = site.createAir($('air'), state, pointer);
  let target = theme.resolve('clear', 'sunset');   // where the scene is heading
  let now = structuredClone(target);               // what is on screen
  let clock = 20, still = false, dirty = true;     // still: the sky is redrawn only when it changes
  let ready = false, since = 0;                    // speed is measured once the landscape has loaded

  function draw(dt) {
    if (!still || dirty) sky.draw(clock, now, state, still ? { ...pointer, active: 0 } : pointer);
    dirty = false;
    air.draw(clock, dt, now);
  }

  function backdrop() {   // seen while the sky loads, and all the time without WebGL
    const [x, y] = target.sun, sun = !sky.live() && target.sunny > .5 && !target.night;
    view.style.background = `${sun ? `radial-gradient(circle at ${x * 100}% ${(1 - y) * 100}%, ${theme.css(target.disc)} 2rem, transparent 2.1rem),` : ''} linear-gradient(${target.sky.map(theme.css).join(',')})`;
  }
  function setScene(w, t) {
    state.weather = w; state.time = t;
    target = theme.resolve(w, t);
    const root = document.documentElement.style, dark = !target.darkInk;
    const deep = theme.css(theme.mix(target.sky[0], [.03, .03, .06], .45));
    const colours = dark
      ? { ink: '#fff4e6', 'ink-inverse': deep, paper: deep, 'paper-ink': '#f6efe6', accent: '#ffc07a' }
      : { ink: '#0c2438', 'ink-inverse': '#f3f9fc', paper: '#f3f7f9', 'paper-ink': '#0c2438', accent: '#0b5f86' };
    for (const k in colours) root.setProperty(`--${k}`, colours[k]);
    backdrop();

    const label = theme.label(w, t);
    $('report-title').textContent = state.place ? `${label} in ${state.place}` : label;
    $('temp').textContent = state.temp == null ? '' : `${Math.round(state.temp)}°`;
    $('report-hint').textContent = [
      !state.place && !state.preview && (state.searching ? 'Still looking for your location.' : 'We could not find your weather, so here is a sunset.'),
      t === 'night' && `${moon.text(state.moon)}.`,
      !reduced && theme.hint(w, t)
    ].filter(Boolean).join(' ');
    document.querySelectorAll('[data-shot]').forEach(i => { i.src = `assets/images/vault-${i.dataset.shot}-${dark ? 'dark' : 'light'}.webp`; });
    sky.show(target);
    dirty = true; if (still) now = structuredClone(target);
    air.seed();
    if (reduced) { now = structuredClone(target); draw(0); }
  }

  function showRequests(last) {
    $('log').replaceChildren(...[...weather.requests, last].map(row => {
      const li = document.createElement('li');
      li.append(...row.map(text => Object.assign(document.createElement('span'), { textContent: text })));
      return li;
    }));
  }

  function applyForecast(f) {
    Object.assign(state, { place: f.place, temp: f.temp, wind: f.wind, south: f.south, moon: moon.angle(new Date()) });
    setScene(f.weather, weather.timeOfDay(f.rise, f.set));
    showRequests(['Theme chosen', 'in browser', `${state.weather}, ${state.time}`]);
  }

  /* ---------- Launch: the sun's progress follows the real requests ---------- */
  const reveal = () => document.documentElement.classList.remove('launching');
  function progress(p, text) {
    $('arc-done').style.strokeDashoffset = 100 - p * 100;
    $('arc-sun').style.transform = `rotate(${p * 180}deg)`;
    $('launch-step').textContent = text;
  }
  async function launch() {
    const beat = reduced ? 0 : 650;
    try {
      await wait(60);
      progress(.2, 'Looking up your approximate city');
      const [place] = await Promise.all([weather.locate(), wait(beat)]);
      progress(.6, `Checking the weather in ${place.name}`);
      const [f] = await Promise.all([weather.forecast(place), wait(beat)]);
      progress(1, 'Painting your sky');
      if (!precise) applyForecast(f);
      await wait(beat);
    } catch {
      state.searching = false;
      if (!precise) { setScene('clear', 'sunset'); showRequests(['Location or weather lookup', 'no result', 'Backup theme: clear, sunset']); }
      progress(1, 'No weather found, so here is a sunset');
      await wait(reduced ? 0 : 1100);
    }
    reveal();
  }
  $('skip').onclick = reveal;   // the lookup carries on and the sky changes when it is ready

  let precise = false;
  $('precise').onclick = () => {
    const say = text => { $('precise').textContent = text; };
    if (!navigator.geolocation) return say('Location is not available in this browser');
    say('Waiting for permission');
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const f = await weather.forecast({ lat: coords.latitude, lon: coords.longitude, name: 'your area' });
        precise = true; applyForecast(f); say('Using your exact location');
      } catch { say('Weather is unavailable. Try again'); }
    }, () => say('Location was not shared. Try again'), { timeout: 10000 });
  };

  /* ---------- Pointer ---------- */
  function track(e) {
    pointer.x = e.clientX / view.clientWidth; pointer.y = 1 - e.clientY / view.clientHeight; pointer.engaged = 1;
  }
  hero.addEventListener('pointermove', track, { passive: true });
  hero.addEventListener('pointerleave', () => { pointer.engaged = 0; });
  hero.addEventListener('pointerdown', e => {
    track(e);
    if (reduced) return;
    if (state.weather === 'storm' && state.flash < .15) state.flash = 1;
    if (state.weather === 'clear' && state.time === 'night') air.shootingStar(pointer.x * view.clientWidth, (1 - pointer.y) * view.clientHeight);
  }, { passive: true });

  /* ---------- Fixed navigation ---------- */
  const header = document.querySelector('header'), links = [...header.querySelectorAll('nav a')];
  const title = document.querySelector('h1');
  let blur = 0;   // 0 at the top, 1 once the first section has arrived
  function navigation() {
    header.classList.toggle('scrolled', scrollY > 24);
    header.classList.toggle('named', title.getBoundingClientRect().bottom < header.offsetHeight);
    blur = Math.min(1, Math.max(0, scrollY / (innerHeight * .6)));
    if (still) { blur = 0; view.style.opacity = 1 - .75 * Math.min(1, scrollY / (innerHeight * .6)); return; }   // slow device: fade instead
    view.style.filter = blur ? `blur(${(blur * 16).toFixed(1)}px)` : '';
    view.style.transform = blur ? `scale(${(1 + blur * .07).toFixed(3)})` : '';   // keeps the soft edges off screen
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    let current = null;
    for (const a of links) if (document.querySelector(a.hash).getBoundingClientRect().top < innerHeight * .4) current = a;
    if (atEnd) current = links.at(-1);
    links.forEach(a => a === current ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  }
  addEventListener('scroll', navigation, { passive: true });
  navigation();

  /* ---------- Drawing loop: slower while the sky is fully blurred ---------- */
  let last = 0, raf = 0;

  /* Automatic quality: measure real speed, and simplify the sky on slow devices.
     The last step is a still sky, with rain, snow and birds still moving. */
  const LEVELS = [1.25, .8, .55, 'still'];
  let level = 0, frames = 0, before = 0, settled = false;
  function setLevel(next) {
    level = next; still = LEVELS[next] === 'still';
    if (still) { sky.settle(); now = structuredClone(target); }
    document.documentElement.classList.toggle('slow', still);
    if (still) view.style.filter = view.style.transform = '';
    navigation();
    sky.setScale(still ? 1 : LEVELS[next]);
    sky.resize(view.clientWidth, view.clientHeight); dirty = true;
    try { sessionStorage.setItem('quality', next); } catch { /* measure again next time */ }
  }
  function measure(ms, gap) {
    if (settled || !ready || !sky.live()) return;
    if (gap > 400 || !since) { since = ms + 700; frames = 0; return; }   // just started or came back
    if (ms < since) return;
    frames++;
    if (ms - since < 1500) return;
    const fps = frames * 1000 / (ms - since);
    if (level && fps < before * 1.1 && before >= 24) { setLevel(level - 1); settled = true; }   // screen is capped, not slow
    else if (fps < 40 && level < LEVELS.length - 1) { before = fps; setLevel(fps < 14 ? LEVELS.length - 1 : level + 1); }
    else settled = true;
    since = 0;
  }

  function frame(ms) {
    raf = requestAnimationFrame(frame);
    if (still && scrollY > innerHeight * .3) { last = ms; return; }
    if (blur === 1 && ms - last < 70) { since = 0; return; }
    if (!blur) measure(ms, ms - last);
    const dt = Math.min(.1, Math.max(0, (ms - last) / 1000)); last = ms; clock += dt;
    const slow = 1 - Math.exp(-dt * 2.2), quick = 1 - Math.exp(-dt * 9);
    for (const k of ['sunny', 'cover', 'fog', 'night', 'air', 'mist', 'rain', 'snow']) now[k] += (target[k] - now[k]) * slow;
    for (const k of ['sun', 'disc', 'ground', 'open', 'land']) now[k] = theme.mix(now[k], target[k], slow);
    for (const k of ['sky', 'cloud']) now[k] = now[k].map((c, i) => theme.mix(c, target[k][i], slow));
    const { sx, sy } = pointer;
    pointer.sx += (pointer.x - sx) * quick; pointer.sy += (pointer.y - sy) * quick;
    if (dt) { pointer.vx = (pointer.sx - sx) * view.clientWidth / dt; pointer.vy = (sy - pointer.sy) * view.clientHeight / dt; }
    pointer.active += (pointer.engaged - pointer.active) * slow;
    state.flash *= Math.exp(-dt * 2.4);
    draw(dt);
  }
  function play() {
    const go = !document.hidden && !reduced;
    if (go && !raf) { last = performance.now(); since = 0; raf = requestAnimationFrame(frame); }
    if (!go && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  function resize() {
    sky.resize(view.clientWidth, view.clientHeight); air.resize(view.clientWidth, view.clientHeight);
    target.sun = theme.discSpot(state.time); dirty = true;
    if (!sky.live()) backdrop();
    if (still) now.sun = target.sun;
    if (reduced) { now.sun = target.sun; draw(0); }
  }
  new ResizeObserver(resize).observe(view);
  document.addEventListener('visibilitychange', play);

  /* ---------- Start ---------- */
  site.createSystemMap?.({ box: $('nodes'), button: $('send'), text: $('map-text'), reduced });
  try { const known = +sessionStorage.getItem('quality'); if (known > 0 && known < LEVELS.length) { setLevel(known); settled = true; } } catch { /* start at full quality */ }
  resize();
  const params = new URLSearchParams(location.search), previewSky = params.get('sky');
  const recent = previewSky ? null : weather.saved();
  if (Object.hasOwn(theme.WEATHER, previewSky ?? '')) {   // ?sky=rain&time=night, see README
    state.preview = true; state.south = params.has('south');
    if (params.has('moon')) state.moon = ((+params.get('moon') || 0) % 360 + 360) % 360;
    setScene(previewSky, Object.hasOwn(theme.TIMES, params.get('time') ?? '') ? params.get('time') : 'sunset');
    showRequests(['Preview link', 'no request', `${state.weather}, ${state.time}`]);
    now = structuredClone(target); reveal();
  } else if (recent) {
    applyForecast(recent); now = structuredClone(target); reveal();
  } else {
    document.documentElement.classList.add('launching');
    state.searching = true; setScene('clear', 'sunset'); launch();
  }
  play();
})(window.site);
