/* Rain, snow, stars, birds and seeds, all reacting to the pointer. */
(site => {
  'use strict';
  site.createAir = function (canvas, state, pointer) {
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, drops = [], flakes = [], stars = [], birds = [], seeds = [], splashes = [], meteors = [];
    const R = (a, b) => a + Math.random() * (b - a);
    const fill = (count, make) => Array.from({ length: Math.round(count) }, make);
    function ridge(x) {   // top of the mountains at this point, as a fraction of the hero
      if (!site.skyline) return .62;
      const r = site.theme.landRect(), i = Math.floor((x - r.x) / r.w * site.skyline.length);
      return r.y + r.h * (site.skyline[Math.max(0, Math.min(site.skyline.length - 1, i))]);
    }
    function seed() {
      const area = Math.min(1.4, W * H / 1.3e6), s = state, clear = s.weather === 'clear';
      const w = site.theme.WEATHER[s.weather];
      drops = fill(w.rain * 620 * area, () => ({ x: R(-100, W + 100), y: R(-H, H), z: R(.45, 1) }));
      flakes = fill(w.snow * 260 * area, () => ({ x: R(0, W), y: R(0, H), z: R(.3, 1), a: R(0, 6.3), vx: 0, vy: 0 }));
      // Bright moonlight hides faint stars, so a new moon has the richest sky.
      const starCount = s.time !== 'night' ? 0 : clear ? 430 - 230 * site.moon.lit(s.moon) : s.weather === 'cloudy' ? 60 : 0;
      const [dx, dy] = site.theme.discSpot('night'), mx = dx * W, my = (1 - dy) * H;
      stars = fill(starCount * area, () => ({ x: R(0, W), y: R(0, H * .76), r: .4 + Math.pow(Math.random(), 3) * 1.6, a: R(0, 6.3), c: ['#fff', '#cfdcff', '#ffe9cf'][Math.floor(R(0, 3))] }))
        .filter(p => Math.hypot(p.x - mx, p.y - my) > H * .11 && 1 - p.y / H > ridge(p.x / W) + .01);
      meteors = [];
      birds = fill(clear && (s.time === 'sunset' || s.time === 'dawn') ? 20 : 0, () => ({ x: R(W * .5, W), y: R(H * .2, H * .5), vx: R(-40, 40), vy: R(-20, 20), a: R(0, 6.3), z: R(.6, 1.1) }));
      seeds = fill(clear && s.time === 'day' ? 60 * area : 0, () => ({ x: R(0, W), y: R(0, H), z: R(.4, 1), a: R(0, 6.3), vx: 0, vy: 0 }));
      splashes = [];
    }
    function draw(t, dt, scene) {
      ctx.clearRect(0, 0, W, H);
      const mx = pointer.sx * W, my = (1 - pointer.sy) * H, on = pointer.active;
      const wind = 25 + state.wind * 150;

      if (stars.length) {
        for (const s of stars) { ctx.fillStyle = s.c; ctx.globalAlpha = .55 + .4 * Math.sin(t * 1.4 + s.a); ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill(); }
        const close = stars.filter(s => Math.hypot(s.x - mx, s.y - my) < 190);
        ctx.strokeStyle = '#cfdcff'; ctx.lineWidth = 1;
        for (let i = 0; i < close.length; i++) for (let j = i + 1; j < close.length; j++) {
          const d = Math.hypot(close[i].x - close[j].x, close[i].y - close[j].y);
          if (d < 105) { ctx.globalAlpha = on * (1 - d / 105) * .8; ctx.beginPath(); ctx.moveTo(close[i].x, close[i].y); ctx.lineTo(close[j].x, close[j].y); ctx.stroke(); }
        }
      }

      meteors = meteors.filter(m => (m.life -= dt) > 0);
      for (const m of meteors) {
        m.x += m.vx * dt; m.y += m.vy * dt;
        const tail = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * .16, m.y - m.vy * .16);
        tail.addColorStop(0, '#fff'); tail.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = Math.min(1, m.life * 2.5); ctx.strokeStyle = tail; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - m.vx * .16, m.y - m.vy * .16); ctx.stroke();
      }

      if (birds.length) {
        ctx.strokeStyle = site.theme.css(scene.ground); ctx.lineCap = 'round'; ctx.globalAlpha = .9;
        const tx = on > .1 ? mx : W * (.68 + .14 * Math.sin(t * .22)), ty = on > .1 ? my : H * (.36 + .1 * Math.sin(t * .37));
        for (const b of birds) {
          let ax = (tx - b.x) * .55 + Math.sin(t + b.a * 3) * 50, ay = (ty - b.y) * .55 + Math.cos(t * 1.2 + b.a * 2) * 40;
          for (const o of birds) if (o !== b) { const dx = b.x - o.x, dy = b.y - o.y, d2 = dx * dx + dy * dy; if (d2 < 2500) { ax += dx * 5; ay += dy * 5; } }
          b.vx += ax * dt; b.vy += ay * dt;
          const v = Math.hypot(b.vx, b.vy) || 1, lim = Math.min(210, Math.max(60, v));
          b.vx *= lim / v; b.vy *= lim / v; b.x += b.vx * dt; b.y += b.vy * dt;
          const flap = Math.sin(t * 9 + b.a) * 5 * b.z, w = 9 * b.z;
          ctx.lineWidth = 2 * b.z; ctx.beginPath(); ctx.moveTo(b.x - w, b.y - flap);
          ctx.quadraticCurveTo(b.x - w * .4, b.y - 3, b.x, b.y); ctx.quadraticCurveTo(b.x + w * .4, b.y - 3, b.x + w, b.y - flap); ctx.stroke();
        }
      }

      // Seeds and snow share one motion: pushed by pointer speed, then settling back.
      for (const [list, fall] of [[seeds, 6], [flakes, 48]]) for (const f of list) {
        const dx = f.x - mx, dy = f.y - my, d = Math.hypot(dx, dy) || 1;
        if (d < 200) {
          const k = (1 - d / 200) * on;
          f.vx += (pointer.vx * .9 - dy / d * 260 + dx / d * 90) * k * dt * 3;
          f.vy += (pointer.vy * .9 + dx / d * 260 + dy / d * 90) * k * dt * 3;
        }
        f.vx *= Math.exp(-dt * 1.7); f.vy *= Math.exp(-dt * 1.7);
        f.x += (f.vx + wind * .5 * f.z + Math.sin(t + f.a) * 14) * dt; f.y += (f.vy + fall * f.z) * dt;
        if (f.y > H + 8) { f.y = -8; f.x = R(0, W); } if (f.y < -60) f.y = H;
        if (f.x > W + 8) f.x = -8; if (f.x < -8) f.x = W + 8;
        ctx.globalAlpha = .4 + f.z * .55; ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(f.x, f.y, list === seeds ? 1.2 + f.z * 1.6 : 1 + f.z * 3, 0, 7); ctx.fill();
      }

      if (drops.length) {
        const umbrella = state.weather === 'rain' && on > .1, rad = 74;
        const slant = wind * .9 + (state.weather === 'storm' ? (pointer.sx - .5) * 700 * on : 0);
        ctx.strokeStyle = '#dce9f5'; ctx.lineWidth = 1.2; ctx.globalAlpha = .42; ctx.beginPath();
        for (const d of drops) {
          const vy = 950 * d.z, py = d.y;
          d.y += vy * dt; d.x += slant * d.z * dt;
          if (umbrella) {
            const off = d.x - mx;
            if (Math.abs(off) < rad) {
              const roof = my - Math.sqrt(rad * rad - off * off) * .72;
              if (py <= roof && d.y > roof) { splashes.push({ x: d.x, y: roof, vx: off * 1.4 + R(-25, 25), vy: R(-90, -30), life: .4 }); d.y = R(-160, 0); d.x = R(-100, W + 100); continue; }
              if (d.y > roof && d.y < H) continue;      // dry under the canopy
            }
          }
          if (d.y > H) { d.y = R(-160, 0); d.x = R(-100 - Math.max(0, slant * .8), W + 100 - Math.min(0, slant * .8)); }
          ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - slant * .022 * d.z, d.y - 21 * d.z);
        }
        ctx.stroke();
        ctx.fillStyle = '#e8f2fa';
        splashes = splashes.filter(s => (s.life -= dt) > 0);
        for (const s of splashes) { s.vy += 420 * dt; s.x += s.vx * dt; s.y += s.vy * dt; ctx.globalAlpha = s.life * 2; ctx.fillRect(s.x, s.y, 2, 2); }
        if (umbrella) {
          ctx.globalAlpha = on; ctx.save(); ctx.translate(mx, my); ctx.rotate(Math.max(-.2, Math.min(.2, pointer.vx * .00025)));
          ctx.fillStyle = '#f2a65a'; ctx.beginPath(); ctx.ellipse(0, 0, rad, rad * .72, 0, Math.PI, 0);
          for (let i = 0; i < 4; i++) { const x = rad - (i + .5) * rad / 2; ctx.quadraticCurveTo(x, -11, rad - (i + 1) * rad / 2, 0); }
          ctx.fill();
          ctx.strokeStyle = '#fff0dc'; ctx.lineWidth = 3; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(0, 46); ctx.arc(-7, 46, 7, 0, Math.PI); ctx.stroke(); ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    }

    return {
      seed, draw,
      resize(w, h) {
        W = w; H = h;
        const dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = W * dpr; canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        seed();
      },
      shootingStar(x, y) {
        if (meteors.length < 3) meteors.push({ x, y, vx: R(-900, -650), vy: R(260, 380), life: .9 });
      }
    };
  };
})(window.site = window.site || {});
