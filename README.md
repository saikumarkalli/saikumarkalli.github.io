# saikumarkalli.github.io

Personal portfolio of Sai Kumar Kalli. The page works like a weather app: its sky matches the visitor's real weather,
time of day and moon phase, over a mountain lake that reacts to the pointer.

Plain HTML, CSS and JavaScript on GitHub Pages. No framework, no build step, no dependencies.

To run it, start a small web server in this folder and open http://localhost:5500:

```
python -m http.server 5500 --bind 127.0.0.1
```

Opening `index.html` directly also works, but browsers then block the landscape images.

## Structure

```
index.html            All page text
404.html              Page not found
css/site.css          Layout and default (sunset) colours
js/
  main.js             Startup, launch screen, pointer, drawing loop
  weather.js          Finds city and weather, saves them for 30 minutes
  theme.js            Weather and time to colours, labels and scene settings
  moon.js             Moon phase calculation
  sky.js              WebGL view: landscape, sun, moon, clouds, water, fog
  air.js              Rain, snow, stars, birds and pointer effects
  system-map.js       Interactive Warranty Vault map
assets/
  resume.pdf          Keep this name; the page links to it
  images/  fonts/
tools/landscape/      Makes the landscape images (not used by the page)
```

## Common changes

- **Text:** edit `index.html`.
- **Resume:** replace `assets/resume.pdf`.
- **Colours of a sky:** edit `TIMES` and `WEATHER` in `js/theme.js`.

## Preview any sky

Add these to the address:

| Setting | Values |
|---|---|
| `sky` | `clear`, `cloudy`, `rain`, `storm`, `snow`, `fog` |
| `time` | `dawn`, `day`, `sunset`, `night` |
| `moon` | `0` new, `90` first quarter, `180` full, `270` last quarter |
| `south` | present: moon as seen south of the equator |

Example: `index.html?sky=clear&time=night&moon=180`

## Change the landscape

The mountains, forest and lake are rendered offline, once per light condition. Edit `ground()` or `LIGHTS` in
`tools/landscape/render.mjs`, then run (needs Node and Python with Pillow, about two minutes):

```
node tools/landscape/render.mjs raw 4096
python tools/landscape/pack.py raw 4096 assets/images/landscape
```

Use a width of 1440 for quick tries, and delete `raw` afterwards.

## How the weather works

1. GeoJS estimates the city from the visitor's IP address.
2. Open-Meteo returns the weather, sunrise and sunset there.
3. If either fails, the page stays on a clear sunset.

Exact location is used only when the visitor asks for it. The font is Bricolage Grotesque, under the
[Open Font License](assets/fonts/OFL.txt).
