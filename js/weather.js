/* Finds the visitor's approximate city, then its weather. Results are reused for 30 minutes. */
(site => {
  'use strict';
  const KEY = 'forecast', MAX_AGE = 30 * 60 * 1000;
  const requests = [];   // shown in "How this page knows your weather"

  async function getJSON(url, ms) {
    const c = new AbortController(), timer = setTimeout(() => c.abort(), ms), start = performance.now();
    try {
      const r = await fetch(url, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { data: await r.json(), took: `${Math.round(performance.now() - start)} ms` };
    } finally { clearTimeout(timer); }
  }

  async function locate() {
    const { data, took } = await getJSON('https://get.geojs.io/v1/ip/geo.json', 2500);
    const lat = parseFloat(data.latitude), lon = parseFloat(data.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('No coordinates');
    const name = data.city || data.region || data.country || 'your area';
    requests.push(['GET get.geojs.io/v1/ip/geo.json', took, `City: ${name}`]);
    return { lat, lon, name };
  }

  function kind(code) {   // WMO weather codes
    if (code >= 95) return 'storm';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 51) return 'rain';
    if (code === 45 || code === 48) return 'fog';
    return code >= 2 ? 'cloudy' : 'clear';
  }

  function timeOfDay(rise, set, now = Date.now() / 1000) {
    if (Math.abs(now - rise) < 45 * 60) return 'dawn';
    if (Math.abs(now - set) < 60 * 60) return 'sunset';
    return now > rise && now < set ? 'day' : 'night';
  }

  async function forecast(place) {
    // One decimal place is about 11 km: enough for weather, and no more precise than needed.
    const { data, took } = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat.toFixed(1)}&longitude=${place.lon.toFixed(1)}`
      + '&current=temperature_2m,weather_code,wind_speed_10m&daily=sunrise,sunset&timeformat=unixtime&timezone=auto&forecast_days=1', 3000);
    const c = data.current;
    requests.push(['GET api.open-meteo.com/v1/forecast', took, `Weather code ${c.weather_code}, wind ${c.wind_speed_10m} km/h`]);
    const result = {
      place: place.name, south: place.lat < 0, weather: kind(c.weather_code), temp: c.temperature_2m,
      wind: Math.min(1, c.wind_speed_10m / 40), rise: data.daily.sunrise[0], set: data.daily.sunset[0], at: Date.now()
    };
    try { localStorage.setItem(KEY, JSON.stringify(result)); } catch { /* storage blocked: fetch again next time */ }
    return result;
  }

  function saved() {
    try {
      const f = JSON.parse(localStorage.getItem(KEY));
      const age = Date.now() - f.at;
      if (!(age >= 0 && age < MAX_AGE) || !site.theme.WEATHER[f.weather]) return null;
      requests.push(['Saved forecast', 'no request', `${Math.round(age / 60000)} min old, ${f.place}`]);
      return f;
    } catch { return null; }
  }

  site.weather = { locate, forecast, saved, timeOfDay, requests };
})(window.site = window.site || {});
