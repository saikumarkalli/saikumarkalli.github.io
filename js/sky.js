/* The view: a pre-rendered landscape with live sky, light, water and weather, combined in one WebGL shader.
   The landscape images come from tools/landscape. */
(site => {
  'use strict';
  const FRAG = `
  precision highp float;
  uniform vec2 res, mouse, sun; uniform float t, active, cover, fog, night, sunny, flash, wind, moon, lit, south;
  uniform vec3 s0, s1, s2, c0, c1, disc, open;
  float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a*n(p); p = p*2.03 + 17.; a *= .5; } return v; }
  uniform sampler2D landA, landB, masks;
  uniform vec4 rect; uniform vec3 landTint; uniform float blend, land, air, mist, rain, snow;
  // Layers stacked in one image: 0 land, 1 water, 2 distance, 3 where snow settles
  float layer(vec2 q, float i){ return texture2D(masks, vec2(q.x, (3. - i + clamp(q.y, .002, .998)) / 4.)).r; }

  void main(){
    vec2 uv = gl_FragCoord.xy / res; float asp = res.x / res.y;
    vec2 p = vec2(uv.x * asp, uv.y), m = vec2(mouse.x * asp, mouse.y), s = vec2(sun.x * asp, sun.y);
    s += (m - s) * .035 * active;
    float near = exp(-dot(p-m, p-m) * 14.) * active;
    float drift = t * (.008 + wind * .03);

    /* Landscape lookup. Nearer things shift more with the pointer, which gives depth. */
    vec2 g = (uv - rect.xy) / rect.zw;
    float inside = land * step(g.y, .995), horizon = rect.y + .28 * rect.w;
    float dist = layer(g, 2.);
    g.x -= (mouse.x - .5) * active * .010 * (1. - smoothstep(0., .6, dist));
    float water = layer(g, 1.) * inside, depth = clamp((.28 - g.y) / .28, 0., 1.);
    vec2 wave = vec2(0);
    if (water > .5) {
      float far = .03 / (.28 - g.y + .004);              // rows bunch up towards the far shore
      float rough = .5 + wind + rain * 1.2 + near * 1.5;
      vec2 w = vec2(g.x * 26. * (1. + far), far * 34.);
      wave = vec2(n(w + vec2(t * .5, t * 1.1)) - .5, n(w * 1.7 + vec2(-t * .7, t * 1.6)) - .5) * vec2(.010, .022) * rough * depth;
      if (layer(g + wave, 1.) > .9) g += wave;
    }
    float cover0 = layer(g, 0.) * inside; dist = layer(g, 2.);

    /* Sky. Water shows the sky mirrored around the far shore. */
    float y = water > .5 ? 2. * horizon - uv.y + wave.y : uv.y;
    vec2 sp = vec2(p.x + wave.x, y);
    float yy = clamp((y - horizon) / (1. - horizon), 0., 1.);
    vec3 base = yy > .45 ? mix(s1, s0, smoothstep(.45, 1., yy)) : mix(s2, s1, smoothstep(-.06, .45, yy)), col = base;
    float d = length(sp - s);
    col = 1. - (1. - col) * (1. - disc * (exp(-d*5.) * .5 + exp(-d*16.) * .4) * sunny * mix(1., .08 + .34 * lit, night));
    float body = smoothstep(.040, .037, d);
    float show = smoothstep(.2, .9, sunny);
    col = mix(col, disc, body * show * (1. - night));
    // Moon: a lit sphere, so every phase has the right terminator. Turned 180 degrees south of the equator.
    vec2 b = (sp - s) / .066; float r2 = dot(b, b);
    if (night > .01 && r2 < 1.1) {
      vec2 u = mat2(.94, .34, -.34, .94) * b * (1. - 2. * south);
      vec3 nrm = vec3(u, sqrt(max(0., 1. - r2)));
      float light = smoothstep(-.03, .16, dot(nrm, vec3(sin(moon), 0., -cos(moon))));
      float seas = smoothstep(.42, .66, fbm(u * 1.7 + 4.2)), craters = fbm(u * 7. + 9.);
      vec3 face = vec3(.97, .96, .91) * (1. - .3 * seas) * (.86 + .24 * craters) * (.8 + .2 * nrm.z);
      vec3 moonCol = mix(col * .8 + vec3(.035, .042, .06) * (1. - .4 * seas), face, light);
      col = mix(col, moonCol, smoothstep(1.03, .97, sqrt(r2)) * show * night);
    }
    // Clouds, brighter on the side facing the sun
    float f = 0.;
    if (cover0 < .99) {
      vec2 q = vec2(p.x * 1.15 + drift, yy * 3.4 + 1.);
      float warp = fbm(q * 1.4 - drift) * .8;
      f = fbm(q + warp);
      float toSun = fbm(q + warp + normalize(s - sp + .001) * vec2(.09, .16));
      float edge = mix(.76, .28, cover);
      float cl = smoothstep(edge, edge + .26, f) * smoothstep(.0, .22, yy) * (1. - near * .9);
      vec3 cc = mix(c1, c0, smoothstep(.05, .55, yy)) * (.86 + .2 * f + clamp((f - toSun) * 1.6, -.14, .22));
      col = mix(col, cc, cl * mix(.62, .9, smoothstep(.3, .7, cover)));
    }
    // Storm light: a soft glow inside the cloud, never a full-screen flash
    vec3 bolt = vec3(.55, .62, .8) * flash * exp(-dot(p-m, p-m) * 5.);
    col += (vec3(.55, .62, .8) * near * .3 * step(.8, cover) + bolt * .55) * (.3 + f) * (1. - water * .5);

    /* Land: finished image, then weather on top */
    if (inside > 0. && cover0 > .01) {
      vec3 k = mix(texture2D(landA, g).rgb, texture2D(landB, g).rgb, blend) * landTint;
      k *= mix(1., .30 + .70 * lit, night * show);
      vec2 where = vec2((g.x - .5) * dist * 9., dist * 7.);
      k *= 1. - .34 * (1. - night) * smoothstep(.2, .7, sunny + .25) * smoothstep(.46, .66, fbm(where * .8 + vec2(drift * 6., 3.)));   // cloud shadows
      k = mix(k, s2 * (.80 + .2 * layer(g, 3.)), layer(g, 3.) * snow * .82);
      k *= 1. - rain * .16;
      k += bolt * (.25 + k);
      vec3 haze = mix(s2, s1, .30);
      k = mix(k, haze, 1. - exp(-dist * 16. * air));
      // Mist lies low over the lake and in the valleys
      float bank = smoothstep(.56, .26, water > .5 ? .56 - g.y : g.y) * smoothstep(.10, .34, dist);
      float puff = fbm(vec2(g.x * 5. - drift * 3., g.y * 13. + t * .012));
      k = mix(k, haze, clamp(mist * bank * smoothstep(.30, .72, puff) * 1.25, 0., .92) * (1. - near * .8));
      col = mix(col, k, cover0);
    }
    if (water > .5) {
      col = mix(col, s1 * landTint * .30, .20 + .25 * depth * depth);
      // Glitter below a low sun or the moon
      float path = exp(-pow((p.x - s.x) / (.035 + .16 * depth), 2.));
      float spark = smoothstep(.74, .95, n(vec2(g.x * 330., g.y * 1050. + t * 2.6)) * .8 + .32 * n(vec2(g.x * 70. - t, g.y * 240. + t * 1.7)));
      float low = smoothstep(.62, .45, s.y);
      col += disc * path * spark * show * mix(.85 * low, .6 * lit, night) * step(.25, land);
    }

    /* Fog fills the scene, and the pointer clears it */
    float fg = fog * (.5 + .75 * fbm(vec2(p.x * 1.6 - drift * 2., uv.y * 2.4 + t * .015))) * mix(1., .35 + dist * 1.9, cover0);
    col = mix(col, mix(s2, s1, .6), clamp(fg, 0., .94) * (1. - near * .95) * smoothstep(1.15, .1, uv.y));
    // Parting cloud or fog shows clear sky behind it
    float gap = near * max(clamp(fog, 0., 1.) * .85, .45 * step(.6, cover) * step(cover, .8));
    col = mix(col, open, gap * (1. - cover0) * (1. - water));
    col += (h(gl_FragCoord.xy) - .5) / 128.;
    gl_FragColor = vec4(col, 1.);
  }`;

  site.createSky = function (canvas, { instant, onLoad }) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
    let loc = null;
    function setupGL() {
      const shader = (type, src) => {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }'));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog); gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(prog, 'a');
      gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      loc = {};
      for (const k of ['res', 'mouse', 'sun', 't', 'active', 'cover', 'fog', 'night', 'sunny', 'flash', 'wind', 'moon', 'lit', 'south', 's0', 's1', 's2', 'c0', 'c1', 'disc', 'open',
        'landA', 'landB', 'masks', 'rect', 'landTint', 'blend', 'land', 'air', 'mist', 'rain', 'snow'])
        loc[k] = gl.getUniformLocation(prog, k);
    }
    try { if (gl) setupGL(); } catch (e) { console.warn('Sky shader unavailable, using the CSS gradient.', e); loc = null; }
    if (!loc) canvas.hidden = true;
    canvas.addEventListener('webglcontextlost', () => { loc = null; canvas.hidden = true; });

    /* Landscape images load on demand. A new one fades in over the one before. */
    const textures = {}, slots = { a: null, b: null, blend: 0, land: 0 };
    let wanted = null, masks = null, lastT = 0;
    async function load(name) {
      const image = new Image();
      image.src = `assets/images/landscape/${name}.webp`;
      await image.decode();
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      for (const [k, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']])
        gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]);
      return { texture, image };
    }
    const once = name => textures[name] ??= load(name);
    // Height of the ridge at each column, so stars stay behind the mountains
    function readSkyline(image) {
      const w = 256, h = 107, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
      x.drawImage(image, 0, 0, image.width, image.height / 4, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data;
      site.skyline = Array.from({ length: w }, (_, i) => { let j = 0; while (j < h && d[(j * w + i) * 4] < 60) j++; return 1 - j / h; });
    }
    async function show(name) {
      if (!loc || name === wanted) return;
      wanted = name;
      try {
        const [next, mask] = await Promise.all([once(name), once('masks')]);
        if (!masks) { masks = mask.texture; readSkyline(mask.image); }
        if (name !== wanted) return;
        if (!slots.a || instant) Object.assign(slots, { a: next.texture, b: next.texture, blend: 0, land: instant ? 1 : slots.land });
        else Object.assign(slots, { a: slots.blend > .5 ? slots.b : slots.a, b: next.texture, blend: 0 });
        onLoad();
      } catch (e) { console.warn('Landscape unavailable. Open the page through a web server.', e); }
    }

    return {
      show,
      resize(w, h) {
        const scale = Math.min(devicePixelRatio || 1, 1.25);
        canvas.width = w * scale; canvas.height = h * scale;
        if (loc) gl.viewport(0, 0, canvas.width, canvas.height);
      },
      draw(t, scene, state, pointer) {
        if (!loc) return;
        gl.uniform2f(loc.res, canvas.width, canvas.height);
        gl.uniform2f(loc.mouse, pointer.sx, pointer.sy);
        gl.uniform2f(loc.sun, ...scene.sun);
        const numbers = {
          t, active: pointer.active, flash: state.flash, wind: state.wind,
          moon: state.moon * Math.PI / 180, lit: site.moon.lit(state.moon), south: state.south ? 1 : 0,
          sunny: scene.sunny, cover: scene.cover, fog: scene.fog, night: scene.night
        };
        const dt = Math.min(.1, Math.max(0, t - lastT)); lastT = t;
        if (slots.a) slots.land = Math.min(1, slots.land + dt / .9);
        if (slots.b !== slots.a) slots.blend = Math.min(1, slots.blend + dt / 1.6);
        const r = site.theme.landRect();
        gl.uniform4f(loc.rect, r.x, r.y, r.w, r.h);
        Object.assign(numbers, { blend: slots.blend, land: slots.land, air: scene.air, mist: scene.mist, rain: scene.rain, snow: scene.snow });
        [['landA', slots.a], ['landB', slots.b], ['masks', masks]].forEach(([k, texture], i) => {
          gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(loc[k], i);
        });
        gl.uniform3fv(loc.landTint, scene.land);
        for (const k in numbers) gl.uniform1f(loc[k], numbers[k]);
        scene.sky.forEach((c, i) => gl.uniform3fv(loc['s' + i], c));
        scene.cloud.forEach((c, i) => gl.uniform3fv(loc['c' + i], c));
        for (const k of ['disc', 'open']) gl.uniform3fv(loc[k], scene[k]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  };
})(window.site = window.site || {});
