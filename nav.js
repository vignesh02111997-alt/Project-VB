/* In-app navigation: OpenStreetMap tiles (Leaflet), place search (Nominatim),
   routing and turn-by-turn steps (OSRM). Everything stays inside KUV OS. */
(() => {
  const OSRM = "https://router.project-osrm.org/route/v1/driving/";
  const NOMINATIM = "https://nominatim.openstreetmap.org/search";
  let map = null, carMarker = null, routeLine = null, destMarker = null;
  let route = null, steps = [], stepIdx = 0, dest = null;
  let follow = true, offCount = 0, lastReroute = 0, spoken = {}, started = false;
  const $n = s => document.querySelector(s);
  const pref = () => ({ lang: localStorage.getItem("kuv-lang") || "ta", region: (localStorage.getItem("kuv-region") || "IN") });
  const hav = (a, b) => distanceMeters(
    { latitude: a[0], longitude: a[1] }, { latitude: b[0], longitude: b[1] });

  const ARROW = { left: "↰", "sharp left": "↰", "slight left": "↖", right: "↱", "sharp right": "↱",
    "slight right": "↗", straight: "↑", uturn: "↶" };
  function text(step) {
    const m = step.maneuver, n = step.name ? " onto " + step.name : "";
    const dir = m.modifier || "straight";
    switch (m.type) {
      case "depart": return "Head " + (step.name ? "on " + step.name : "out");
      case "arrive": return "Your destination";
      case "roundabout": case "rotary": return "At the roundabout take exit " + (m.exit || "");
      case "roundabout turn": return "At the roundabout turn " + dir + n;
      case "merge": return "Merge" + n;
      case "on ramp": return "Take the ramp" + n;
      case "off ramp": return "Take the exit" + n;
      case "fork": return "Keep " + dir + n;
      case "end of road": return "Turn " + dir + n;
      case "new name": case "continue": return dir === "straight" ? "Continue" + n : "Continue " + dir + n;
      default: return (dir === "straight" ? "Continue straight" : "Turn " + dir) + n;
    }
  }
  const arrow = s => s.maneuver.type === "arrive" ? "⚑" : /roundabout|rotary/.test(s.maneuver.type) ? "⟳" : ARROW[s.maneuver.modifier] || "↑";
  const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(1) + " km" : Math.max(10, Math.round(m / 10) * 10) + " m";
  const fmtTime = s => s >= 3600 ? Math.floor(s / 3600) + " h " + Math.round(s % 3600 / 60) + " min" : Math.max(1, Math.round(s / 60)) + " min";
  const say = t => { try { speak(t); } catch {} };
  const msg = t => { $n("#navMsg").textContent = t; };

  function init() {
    if (map) { map.invalidateSize(); return; }
    if (!window.L) { msg("Map could not load. Check your internet connection."); return; }
    map = L.map("navMap", { zoomControl: false, attributionControl: true }).setView([13.08, 80.27], 14);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    map.on("dragstart", () => { follow = false; $n("#navRecenter").hidden = false; });
    carMarker = L.circleMarker([13.08, 80.27], { radius: 9, color: "#fff", weight: 3, fillColor: "#2aa6ff", fillOpacity: 1 });
    if (lastPosition) place(lastPosition.coords, true);
    setTimeout(() => map.invalidateSize(), 200);
  }

  function place(c, jump) {
    if (!map) return;
    const ll = [c.latitude, c.longitude];
    if (!map.hasLayer(carMarker)) carMarker.addTo(map);
    carMarker.setLatLng(ll);
    if (follow || jump) map.setView(ll, jump ? 16 : Math.max(map.getZoom(), 15), { animate: !jump });
  }

  async function search() {
    const q = $n("#navQuery").value.trim();
    if (!q) return;
    msg("Searching…");
    const list = $n("#navResults"); list.innerHTML = "";
    const { lang, region } = pref();
    let url = NOMINATIM + "?format=jsonv2&limit=6&countrycodes=" + region.toLowerCase() + "&accept-language=" + lang + ",en&q=" + encodeURIComponent(q);
    if (lastPosition) {
      const { latitude: la, longitude: lo } = lastPosition.coords;
      url += `&viewbox=${lo - 1},${la + 1},${lo + 1},${la - 1}`;
    }
    try {
      const r = await (await fetch(url, { headers: { "Accept-Language": "en" } })).json();
      if (!r.length) return msg("No places found. Try a different name.");
      msg("Tap a place to start");
      r.forEach(p => {
        const b = document.createElement("button");
        b.textContent = p.display_name;
        b.onclick = () => { list.innerHTML = ""; go({ lat: +p.lat, lon: +p.lon, name: p.display_name.split(",")[0] }); };
        list.appendChild(b);
      });
    } catch { msg("Search failed. Check your internet connection."); }
  }

  async function go(d) {
    dest = d;
    if (!lastPosition) { startGPS(); return msg("Waiting for GPS… tap the place again once it locks."); }
    await compute(true);
  }

  async function compute(fit) {
    const c = lastPosition.coords;
    msg("Finding route…");
    try {
      const r = await (await fetch(`${OSRM}${c.longitude},${c.latitude};${dest.lon},${dest.lat}?overview=full&geometries=geojson&steps=true`)).json();
      if (r.code !== "Ok" || !r.routes.length) return msg("No driving route found to that place.");
      route = r.routes[0]; steps = route.legs[0].steps; stepIdx = 0; spoken = {}; offCount = 0; lastReroute = Date.now();
      if (routeLine) routeLine.remove(); if (destMarker) destMarker.remove();
      const pts = route.geometry.coordinates.map(p => [p[1], p[0]]);
      routeLine = L.polyline(pts, { color: "#2aa6ff", weight: 7, opacity: .9 }).addTo(map);
      destMarker = L.marker([dest.lat, dest.lon]).addTo(map);
      if (fit) { follow = true; $n("#navRecenter").hidden = true; map.fitBounds(routeLine.getBounds(), { padding: [30, 30] }); setTimeout(() => { if (follow) place(c, true); }, 1800); }
      $n("#navPanel").classList.add("active"); $n("#navSearch").hidden = true; $n("#navBanner").hidden = false;
      say("Route found. " + fmtDist(route.distance) + ", about " + fmtTime(route.duration));
      progress(c);
    } catch { msg("Routing failed. Check your internet connection."); }
  }

  function progress(c) {
    if (!route) return;
    const here = [c.latitude, c.longitude];
    // Off-route check against the route line.
    let min = Infinity;
    for (const p of route.geometry.coordinates) { const d = hav(here, [p[1], p[0]]); if (d < min) min = d; }
    if (min > 80) { if (++offCount >= 3 && Date.now() - lastReroute > 15000) { say("Rerouting"); offCount = 0; compute(false); return; } } else offCount = 0;
    // Advance steps when close to the next manoeuvre.
    while (stepIdx < steps.length - 1) {
      const m = steps[stepIdx + 1].maneuver.location;
      if (hav(here, [m[1], m[0]]) < 30) stepIdx++; else break;
    }
    const next = steps[Math.min(stepIdx + 1, steps.length - 1)];
    const nm = next.maneuver.location, dNext = hav(here, [nm[1], nm[0]]);
    $n("#navArrow").textContent = arrow(next);
    $n("#navDist").textContent = fmtDist(dNext);
    $n("#navText").textContent = text(next);
    for (const [lim, label] of [[250, "In 250 metres, "], [40, "Now, "]]) {
      const key = stepIdx + ":" + lim;
      if (dNext < lim && !spoken[key]) { spoken[key] = 1; say(label + text(next)); break; }
    }
    let remD = dNext, remT = steps[stepIdx].duration * (steps[stepIdx].distance ? dNext / steps[stepIdx].distance : 0);
    for (let i = stepIdx + 1; i < steps.length; i++) { remD += steps[i].distance; remT += steps[i].duration; }
    const eta = new Date(Date.now() + remT * 1000);
    $n("#navTrip").textContent = fmtDist(remD) + " · " + fmtTime(remT) + " · arrive " + eta.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (stepIdx >= steps.length - 1 || (next.maneuver.type === "arrive" && dNext < 30)) { say("You have arrived"); end("You have arrived at " + dest.name); }
  }

  function end(note) {
    route = null; steps = []; dest = null;
    if (routeLine) routeLine.remove(); if (destMarker) destMarker.remove(); routeLine = destMarker = null;
    $n("#navPanel").classList.remove("active"); $n("#navSearch").hidden = false; $n("#navBanner").hidden = true;
    $n("#navResults").innerHTML = ""; msg(note || "Search for a place to start navigating");
  }

  window.navShow = () => { init(); if (!lastPosition && !started) { started = true; startGPS(); } };
  window.navUpdate = c => { if (!map) return; place(c, false); progress(c); };
  // Suggestions while typing (Photon, built for search-as-you-type), nearest and same-country first.
  let sugTimer = 0, sugSeq = 0;
  function suggest() {
    const q = $n("#navQuery").value.trim(), box = $n("#navResults");
    clearTimeout(sugTimer);
    if (q.length < 3) { if (!dest) box.innerHTML = ""; return; }
    sugTimer = setTimeout(async () => {
      const seq = ++sugSeq, { region } = pref();
      let url = "https://photon.komoot.io/api/?limit=10&lang=en&q=" + encodeURIComponent(q);
      if (lastPosition) url += `&lat=${lastPosition.coords.latitude}&lon=${lastPosition.coords.longitude}&location_bias_scale=0.4`;
      try {
        const d = await (await fetch(url)).json();
        if (seq !== sugSeq) return;
        const items = (d.features || []).map(f => {
          const p = f.properties, [lon, lat] = f.geometry.coordinates;
          const sub = [p.street, p.district, p.city || p.county, p.state].filter(Boolean).join(", ");
          return { lat, lon, name: p.name || p.street || q, sub, home: (p.countrycode || "").toUpperCase() === region,
            d: lastPosition ? hav([lastPosition.coords.latitude, lastPosition.coords.longitude], [lat, lon]) : 0 };
        }).sort((a, b) => (b.home - a.home) || (a.d - b.d)).slice(0, 6);
        box.innerHTML = "";
        items.forEach(it => {
          const b = document.createElement("button");
          b.innerHTML = "";
          const t = document.createElement("span"); t.textContent = it.name;
          const s = document.createElement("small"); s.textContent = it.sub + (it.d ? " · " + fmtDist(it.d) : "");
          b.append(t, s);
          b.onclick = () => { box.innerHTML = ""; $n("#navQuery").value = it.name; go({ lat: it.lat, lon: it.lon, name: it.name }); };
          box.appendChild(b);
        });
      } catch {}
    }, 300);
  }

  document.addEventListener("DOMContentLoaded", () => {
    $n("#navQuery").oninput = suggest;
    $n("#navGo").onclick = search;
    $n("#navQuery").onkeydown = e => { if (e.key === "Enter") search(); };
    $n("#navEnd").onclick = () => end();
    $n("#navRecenter").onclick = () => { follow = true; $n("#navRecenter").hidden = true; if (lastPosition) place(lastPosition.coords, true); };
  });
})();
