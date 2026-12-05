/* Home screen: a tiny desk-bot face with time, date, weather and speed in the
   corners. The eyes follow your finger, it reacts to taps, and it falls asleep
   when nobody touches it. */
(() => {
  const $h = s => document.querySelector(s);
  const bot = $h("#bot"), milo = $h("#milo");
  let lastTouch = Date.now(), taps = [], twentyFour = false, fahrenheit = false;
  try { twentyFour = localStorage.getItem("kuv-24h") === "1"; fahrenheit = localStorage.getItem("kuv-f") === "1"; } catch {}

  // ---- name, greeting, clock, date
  const name = () => (localStorage.getItem("kuv-name") || "").trim();
  function tick() {
    const d = new Date(), h = d.getHours();
    const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: !twentyFour });
    const [clock, ap] = t.split(/\s+/);
    $h("#hTime").textContent = clock;
    $h("#hAmPm").textContent = ap || "";
    $h("#hDay").textContent = d.toLocaleDateString([], { weekday: "long" });
    $h("#hDate").textContent = d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
    const part = h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : h < 21 ? "Good evening" : "Good night";
    $h("#greeting").textContent = name() ? `${part}, ${name()}` : part;
    $h("#nameHint").hidden = !!name();
    if (Date.now() - lastTouch > 90000 && !milo.classList.contains("sleepy")) { mood("sleepy"); $h("#zzz").hidden = false; }
  }
  setInterval(tick, 1000); tick();
  window.homeTick = tick;

  // ---- weather (Open-Meteo: no key; uses GPS if available, else last known place)
  const WX = c => c === 0 ? ["☀", "Clear"] : c <= 2 ? ["⛅", "Partly cloudy"] : c === 3 ? ["☁", "Cloudy"] : c <= 48 ? ["≋", "Fog"] : c <= 57 ? ["☂", "Drizzle"] :
    c <= 67 ? ["☂", "Rain"] : c <= 77 ? ["❄", "Snow"] : c <= 82 ? ["☂", "Showers"] : c <= 86 ? ["❄", "Snow showers"] : ["⚡", "Thunderstorm"];
  let wx = null; try { wx = JSON.parse(localStorage.getItem("kuv-wx") || "null"); } catch {}
  function paintWx() {
    if (!wx) return;
    const v = fahrenheit ? wx.t * 9 / 5 + 32 : wx.t;
    const [icon, text] = WX(wx.code);
    $h("#hWxIcon").textContent = wx.day ? icon : (wx.code === 0 ? "☾" : icon);
    $h("#hTemp").textContent = Math.round(v) + "°" + (fahrenheit ? "F" : "C");
    $h("#hWx").textContent = text;
  }
  async function weather(c) {
    try {
      const r = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${c.latitude}&longitude=${c.longitude}&current=temperature_2m,weather_code,is_day&timezone=auto`)).json();
      wx = { t: r.current.temperature_2m, code: r.current.weather_code, day: !!r.current.is_day, lat: c.latitude, lon: c.longitude };
      try { localStorage.setItem("kuv-wx", JSON.stringify(wx)); } catch {}
      paintWx();
    } catch { if (!wx) $h("#hWx").textContent = "Offline"; }
  }
  function refreshWx() {
    if (typeof lastPosition !== "undefined" && lastPosition) return weather(lastPosition.coords);
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(p => weather(p.coords), () => { if (wx) weather({ latitude: wx.lat, longitude: wx.lon }); }, { timeout: 8000, maximumAge: 600000 });
    else if (wx) weather({ latitude: wx.lat, longitude: wx.lon });
  }
  paintWx(); refreshWx(); setInterval(refreshWx, 15 * 60 * 1000);

  // ---- speed corner (fed by app.js GPS updates)
  window.homeSpeed = kmh => { $h("#hSpeed").textContent = kmh; if (kmh > 5 && !milo.classList.contains("excited")) { mood("excited"); } };

  // ---- eyes follow the finger; random glances when idle
  const look = (x, y) => { milo.style.setProperty("--ex", x.toFixed(1) + "px"); milo.style.setProperty("--ey", y.toFixed(1) + "px"); };
  function follow(e) {
    const p = e.touches ? e.touches[0] : e;
    const r = milo.getBoundingClientRect();
    const dx = p.clientX - (r.left + r.width / 2), dy = p.clientY - (r.top + r.height / 2);
    const k = Math.min(1, Math.hypot(dx, dy) / 160) * 9, a = Math.atan2(dy, dx);
    look(Math.cos(a) * k, Math.sin(a) * k * .8);
  }
  function wake() {
    lastTouch = Date.now();
    if (milo.classList.contains("sleepy")) { mood("happy"); $h("#zzz").hidden = true; }
  }
  bot.addEventListener("touchstart", e => { wake(); follow(e); }, { passive: true });
  bot.addEventListener("touchmove", follow, { passive: true });
  bot.addEventListener("pointermove", e => { if (e.pointerType === "mouse") follow(e); });
  setInterval(() => {
    if (document.body.dataset.active !== "home" || Date.now() - lastTouch < 4000 || milo.classList.contains("sleepy")) return;
    look((Math.random() - .5) * 16, (Math.random() - .5) * 10);
    setTimeout(() => look(0, 0), 900 + Math.random() * 900);
  }, 3500);

  // ---- tap reactions
  function heart(x, y) {
    const h = document.createElement("span");
    h.className = "heart"; h.textContent = ["♥", "★", "♪"][Math.floor(Math.random() * 3)];
    h.style.left = x + "px"; h.style.top = y + "px"; h.style.setProperty("--dx", (Math.random() * 60 - 30) + "px");
    bot.appendChild(h); setTimeout(() => h.remove(), 1400);
  }
  const react = [
    () => { milo.classList.add("wink"); setTimeout(() => milo.classList.remove("wink"), 700); return "excited"; },
    () => "happy", () => "curious", () => "excited",
    () => { milo.classList.add("spin"); setTimeout(() => milo.classList.remove("spin"), 900); return "thinking"; }
  ];
  const lines = n => [`Hi ${n || "there"}!`, `Ready when you are${n ? ", " + n : ""}.`, "Let's go!", `Nice to see you${n ? ", " + n : ""}.`, "Wheee!"];
  let holdTimer = 0, held = false;
  milo.onpointerdown = () => { held = false; holdTimer = setTimeout(() => { held = true; mood("sleepy"); $h("#zzz").hidden = false; }, 900); };
  milo.onpointerup = milo.onpointerleave = () => clearTimeout(holdTimer);
  milo.onclick = e => {
    if (held) return;
    wake(); const now = Date.now();
    taps = taps.filter(t => now - t < 1500); taps.push(now);
    const r = milo.getBoundingClientRect(), b = bot.getBoundingClientRect();
    heart(r.left - b.left + r.width / 2, r.top - b.top + 10);
    let m, say;
    if (taps.length >= 5) { milo.classList.add("spin"); setTimeout(() => milo.classList.remove("spin"), 900); m = "thinking"; say = "Whoa, I'm dizzy!"; taps = []; }
    else { const i = Math.floor(Math.random() * react.length); m = react[i](); say = lines(name())[i]; }
    mood(m); speak(say);
    $h("#botSay").textContent = say; $h("#botSay").classList.add("show");
    setTimeout(() => { $h("#botSay").classList.remove("show"); mood("happy"); }, 2200);
  };

  // ---- corner taps
  $h("#cTime").onclick = () => { twentyFour = !twentyFour; try { localStorage.setItem("kuv-24h", twentyFour ? "1" : "0"); } catch {} tick(); };
  $h("#cWx").onclick = () => { fahrenheit = !fahrenheit; try { localStorage.setItem("kuv-f", fahrenheit ? "1" : "0"); } catch {} paintWx(); refreshWx(); };
  $h("#cDate").onclick = () => { speak(new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })); };
  $h("#cSpeed").onclick = () => show("drive");
  $h("#nameHint").onclick = () => show("settings");
})();
