const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);

let state = JSON.parse(localStorage.kuv || "{}");
let active = "home";
let start = Date.now();
let lastPosition = null;
let distanceReference = null;
let totalDistance = 0;
let watchId = null;

function save() {
  localStorage.kuv = JSON.stringify(state);
}

function show(name) {
  active = name;
  document.body.dataset.active = name;

  $$(".screen").forEach(screen => {
    screen.classList.toggle(
      "active",
      screen.dataset.screen === name
    );
  });

  if (name === "navigation" && window.navShow) {
    navShow();
  }

  if (name === "spotifyme") {
    const frame = $("#spotifymeFrame");
    if (!frame.getAttribute("src")) frame.src = "spotifyme/index.html";
  }

  if (name === "music") {
    mood("excited");
  } else if (name === "navigation") {
    mood("curious");
  } else {
    mood("happy");
  }
}

const MOODS = [
  "happy",
  "excited",
  "curious",
  "thinking",
  "sleepy"
];

function mood(name) {
  [$("#milo"), $("#miloLarge")].forEach(element => {
    if (element) {
      // Keep base classes such as "milo" and "miloLarge";
      // only swap the mood class.
      element.classList.remove(...MOODS);
      element.classList.add(name);
    }
  });
}

function speak(text) {
  if (
    state.speech !== false &&
    "speechSynthesis" in window
  ) {
    speechSynthesis.cancel();

    speechSynthesis.speak(
      new SpeechSynthesisUtterance(text)
    );
  }
}

function reactToMilo() {
  const moods = [
    "happy",
    "excited",
    "curious",
    "thinking"
  ];

  const selected =
    moods[Math.floor(Math.random() * moods.length)];

  mood(selected);
  speak(localStorage.getItem("kuv-name") ? "Hello " + localStorage.getItem("kuv-name") : "Hello");

  setTimeout(() => {
    mood("happy");
  }, 2500);
}

function updateClock() {
  const date = new Date();

  $("#clock").textContent =
    date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit"
    });
}

function distanceMeters(a, b) {
  const R = 6371000;
  const rad = d => (d * Math.PI) / 180;

  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(h));
}

function updateGPS(position) {
  const coords = position.coords;

  lastPosition = position;

  $("#location").textContent =
    `${coords.latitude.toFixed(5)}, ` +
    `${coords.longitude.toFixed(5)} · ` +
    `±${Math.round(coords.accuracy)}m`;

  $("#accuracy").textContent =
    `${Math.round(coords.accuracy)}m`;

  if (window.navUpdate) {
    navUpdate(coords);
  }

  // coords.speed is null when the device can't report it
  // (and `null >= 0` is true in JS), so check the type.
  const hasSpeed =
    typeof coords.speed === "number" &&
    Number.isFinite(coords.speed) &&
    coords.speed >= 0;

  $("#speed").textContent =
    hasSpeed ? Math.round(coords.speed * 3.6) : 0;

  if (window.homeSpeed) {
    homeSpeed(hasSpeed ? Math.round(coords.speed * 3.6) : 0);
  }

  // Distance: real distance between consecutive fixes,
  // ignoring movement smaller than the GPS accuracy (jitter).
  if (!distanceReference) {
    distanceReference = coords;
  } else {
    const moved = distanceMeters(distanceReference, coords);

    const noise = Math.max(
      coords.accuracy || 0,
      distanceReference.accuracy || 0,
      5
    );

    if (moved > noise) {
      totalDistance += moved / 1000;
      distanceReference = coords;
    }
    // Otherwise keep the old reference so slow movement
    // still accumulates instead of being thrown away.
  }

  $("#distance").textContent =
    totalDistance.toFixed(2);

  $("#status").textContent =
    `Ready for the road · GPS locked (±${Math.round(coords.accuracy)}m)`;
}

function startGPS() {
  if (!navigator.geolocation) {
    alert("GPS unavailable");
    return;
  }

  if (watchId !== null) {
    return;
  }

  watchId = navigator.geolocation.watchPosition(
    updateGPS,
    () => {
      $("#location").textContent =
        "GPS permission denied or unavailable";
    },
    {
      enableHighAccuracy: true,
      maximumAge: 2000,
      timeout: 10000
    }
  );

  mood("curious");
  speak("GPS started");
}

$$("[data-go]").forEach(button => {
  button.onclick = () => {
    show(button.dataset.go);
  };
});

$$("[data-mood]").forEach(button => {
  button.onclick = () => {
    const selectedMood = button.dataset.mood;

    mood(selectedMood);
    speak(`Milo is ${selectedMood}`);
  };
});

$("#milo").onclick = reactToMilo;
$("#miloLarge").onclick = reactToMilo;

$("#installHelp").onclick = () => {
  $("#help").showModal();
};

$("#closeHelp").onclick = () => {
  $("#help").close();
};

$("#userName").value = localStorage.getItem("kuv-name") || "";
$("#userName").oninput = e => {
  localStorage.setItem("kuv-name", e.target.value.trim());
  if (window.homeTick) homeTick();
};

// Language and region (shared with the nav search and spotifyme).
$("#prefLang").value = localStorage.getItem("kuv-lang") || "ta";
$("#prefRegion").value = localStorage.getItem("kuv-region") || "IN";
$("#prefLang").onchange = e => localStorage.setItem("kuv-lang", e.target.value);
$("#prefRegion").onchange = e => localStorage.setItem("kuv-region", e.target.value);

$("#speech").checked =
  state.speech !== false;

$("#speech").onchange = event => {
  state.speech = event.target.checked;
  save();
};

$("#reset").onclick = async () => {
  if (!confirm("Delete all saved songs and app data?")) {
    return;
  }

  localStorage.removeItem("kuv");

  try {
    await dbClear();
  } catch (error) {
    console.warn("Could not clear saved songs", error);
  }

  location.reload();
};

/* ---------- Music library & player ----------
   Songs you add are stored on this phone (IndexedDB), so the
   playlist is still here after closing the app, even offline. */

const DB_NAME = "kuv-os";
const SONGS = "songs";

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      request.result.createObjectStore(SONGS, {
        keyPath: "id",
        autoIncrement: true
      });
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbRun(mode, work) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(SONGS, mode);
    const request = work(tx.objectStore(SONGS));

    tx.oncomplete = () => {
      db.close();
      resolve(request ? request.result : undefined);
    };

    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  }));
}

const dbAll = () => dbRun("readonly", store => store.getAll());
const dbAdd = song => dbRun("readwrite", store => store.add(song));
const dbDelete = id => dbRun("readwrite", store => store.delete(id));
const dbClear = () => dbRun("readwrite", store => store.clear());

const audio = $("#audio");

let playlist = [];
let current = -1;
let currentUrl = null;
let backStack = [];
let seeking = false;

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }

  const whole = Math.floor(seconds);

  return `${Math.floor(whole / 60)}:` +
    `${String(whole % 60).padStart(2, "0")}`;
}

function songTitle(file) {
  return file.name.replace(/\.[^.]+$/, "");
}

function isAudioFile(file) {
  return (
    file.type.startsWith("audio/") ||
    /\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff?)$/i.test(file.name)
  );
}

function renderPlaylist() {
  const list = $("#playlist");
  list.textContent = "";

  if (!playlist.length) {
    const empty = document.createElement("li");
    empty.className = "empty muted";
    empty.textContent = "No songs saved yet";
    list.append(empty);
    return;
  }

  playlist.forEach((song, index) => {
    const item = document.createElement("li");
    item.className =
      "track" + (index === current ? " active" : "");

    const main = document.createElement("button");
    main.className = "track-main";
    main.textContent = `${index + 1}. ${song.title}`;
    main.onclick = () => playIndex(index);

    const remove = document.createElement("button");
    remove.className = "track-del";
    remove.setAttribute("aria-label", `Remove ${song.title}`);
    remove.textContent = "✕";
    remove.onclick = () => removeSong(index);

    item.append(main, remove);
    list.append(item);
  });

  const activeItem = list.querySelector(".active");

  if (activeItem) {
    activeItem.scrollIntoView({ block: "nearest" });
  }
}

function updateMediaSession(song) {
  if (
    !("mediaSession" in navigator) ||
    typeof MediaMetadata === "undefined"
  ) {
    return;
  }

  navigator.mediaSession.metadata = song
    ? new MediaMetadata({
        title: song.title,
        artist: "KUV OS",
        album: "My songs"
      })
    : null;
}

function updateNowPlaying() {
  const song = playlist[current];

  $("#track").textContent =
    song ? song.title : "No songs yet";

  $("#trackSub").textContent = song
    ? `Song ${current + 1} of ${playlist.length}`
    : "Tap “Add songs” to pick music from this phone";

  $("#nowTitle").textContent =
    song ? song.title : "Nothing playing";

  $("#nowbar").hidden = !song;

  $("#seek").max = 0;
  $("#seek").value = 0;
  $("#timeNow").textContent = "0:00";
  $("#timeTotal").textContent = "0:00";

  updateMediaSession(song);
}

function updatePlayButtons() {
  const icon = audio.paused ? "▶" : "⏸";

  $("#play").textContent = icon;
  $("#nowPlay").textContent = icon;

  if ("mediaSession" in navigator) {
    navigator.mediaSession.playbackState =
      audio.paused ? "paused" : "playing";
  }
}

function refreshModeButtons() {
  const shuffle = state.shuffle === true;
  const repeat = state.repeat || "off";

  $("#shuffle").setAttribute("aria-pressed", String(shuffle));

  $("#repeat").setAttribute("aria-pressed", String(repeat !== "off"));
  $("#repeat").setAttribute("aria-label", `Repeat: ${repeat}`);
  $("#repeat").textContent = repeat === "one" ? "⟳¹" : "⟳";
}

function clearPlayer() {
  audio.pause();
  audio.removeAttribute("src");
  audio.load();

  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
    currentUrl = null;
  }

  current = -1;
  backStack = [];

  updateNowPlaying();
  updatePlayButtons();
}

function loadTrack(index, autoplay) {
  if (!playlist.length) {
    clearPlayer();
    return;
  }

  current = (index + playlist.length) % playlist.length;

  const song = playlist[current];

  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
  }

  currentUrl = URL.createObjectURL(song.blob);
  audio.src = currentUrl;

  state.lastSong = song.id;
  save();

  updateNowPlaying();
  renderPlaylist();

  if (autoplay) {
    audio.play().catch(updatePlayButtons);
  }
}

function playIndex(index) {
  if (current >= 0 && index !== current) {
    backStack.push(current);
    backStack = backStack.slice(-50);
  }

  loadTrack(index, true);
}

function nextTrack() {
  if (!playlist.length) {
    return;
  }

  let index = current + 1;

  if (state.shuffle === true && playlist.length > 1) {
    do {
      index = Math.floor(Math.random() * playlist.length);
    } while (index === current);
  }

  playIndex(index);
}

function previousTrack() {
  if (!playlist.length) {
    return;
  }

  // Like a car stereo: restart the song first, go back second.
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }

  if (backStack.length) {
    loadTrack(backStack.pop(), true);
    return;
  }

  loadTrack(current - 1, true);
}

function togglePlay() {
  if (!playlist.length) {
    show("music");
    $("#audioFile").click();
    return;
  }

  if (current < 0) {
    loadTrack(0, true);
    return;
  }

  if (audio.paused) {
    audio.play().catch(() => {
      alert("Could not play this song");
    });
  } else {
    audio.pause();
  }
}

async function addFiles(files) {
  const chosen = Array.from(files).filter(isAudioFile);

  if (!chosen.length) {
    alert("No audio files were selected");
    return;
  }

  const wasEmpty = playlist.length === 0;
  let added = 0;

  for (const file of chosen) {
    const title = songTitle(file);

    const duplicate = playlist.some(
      song =>
        song.title === title &&
        song.blob.size === file.size
    );

    if (duplicate) {
      continue;
    }

    const record = { title, blob: file };

    try {
      record.id = await dbAdd(record);
    } catch (error) {
      console.warn("Could not save song", error);
      alert(
        `Could not save “${title}”. ` +
        "The phone may be out of storage."
      );
      break;
    }

    playlist.push(record);
    added++;
  }

  if (added && navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  renderPlaylist();

  if (wasEmpty && playlist.length) {
    loadTrack(0, true);
  } else {
    updateNowPlaying();
    // updateNowPlaying() resets the seek display; restore it.
    syncSeek();
  }
}

async function removeSong(index) {
  const song = playlist[index];

  if (!song) {
    return;
  }

  try {
    await dbDelete(song.id);
  } catch (error) {
    console.warn("Could not remove song", error);
    return;
  }

  const wasPlaying = !audio.paused;

  playlist.splice(index, 1);

  backStack = backStack
    .filter(i => i !== index)
    .map(i => (i > index ? i - 1 : i));

  if (!playlist.length) {
    clearPlayer();
    renderPlaylist();
    return;
  }

  if (index === current) {
    loadTrack(Math.min(index, playlist.length - 1), wasPlaying);
  } else {
    if (index < current) {
      current--;
    }

    updateNowPlaying();
    syncSeek();
    renderPlaylist();
  }
}

function syncSeek() {
  const duration = audio.duration;

  $("#seek").max =
    Number.isFinite(duration) ? Math.ceil(duration) : 0;

  $("#seek").value = Math.floor(audio.currentTime || 0);

  $("#timeNow").textContent = formatTime(audio.currentTime);
  $("#timeTotal").textContent = formatTime(duration);
}

$("#audioFile").onchange = event => {
  addFiles(event.target.files).finally(() => {
    // Allow picking the same file again later.
    event.target.value = "";
  });
};

$("#play").onclick = togglePlay;
$("#nowPlay").onclick = togglePlay;
$("#next").onclick = nextTrack;
$("#nowNext").onclick = nextTrack;
$("#prev").onclick = previousTrack;
$("#nowPrev").onclick = previousTrack;
$("#nowOpen").onclick = () => show("music");

$("#shuffle").onclick = () => {
  state.shuffle = state.shuffle !== true;
  save();
  refreshModeButtons();
};

$("#repeat").onclick = () => {
  const order = ["off", "all", "one"];
  const next =
    order[(order.indexOf(state.repeat || "off") + 1) % 3];

  state.repeat = next;
  save();
  refreshModeButtons();
};

$("#seek").addEventListener("input", () => {
  seeking = true;
  $("#timeNow").textContent =
    formatTime(Number($("#seek").value));
});

$("#seek").addEventListener("change", () => {
  audio.currentTime = Number($("#seek").value);
  seeking = false;
});

audio.addEventListener("loadedmetadata", syncSeek);

audio.addEventListener("timeupdate", () => {
  if (!seeking) {
    syncSeek();
  }
});

audio.addEventListener("play", updatePlayButtons);
audio.addEventListener("pause", updatePlayButtons);

audio.addEventListener("ended", () => {
  if (state.repeat === "one") {
    audio.currentTime = 0;
    audio.play().catch(updatePlayButtons);
    return;
  }

  const lastInOrder =
    state.shuffle !== true &&
    current === playlist.length - 1;

  if (lastInOrder && state.repeat !== "all") {
    audio.currentTime = 0;
    updatePlayButtons();
    return;
  }

  nextTrack();
});

audio.addEventListener("error", () => {
  // A corrupt or unsupported file: skip it instead of stalling.
  if (audio.src && playlist.length > 1) {
    nextTrack();
  }
});

// Lock-screen and Bluetooth/steering-wheel style controls.
if ("mediaSession" in navigator) {
  const actions = {
    play: () => audio.play().catch(() => {}),
    pause: () => audio.pause(),
    previoustrack: previousTrack,
    nexttrack: nextTrack,
    seekto: details => {
      if (details.seekTime != null) {
        audio.currentTime = details.seekTime;
      }
    }
  };

  Object.entries(actions).forEach(([action, handler]) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch (error) {
      // Not every browser supports every action.
    }
  });
}

async function initMusic() {
  try {
    playlist = await dbAll();
  } catch (error) {
    console.warn("Could not open saved songs", error);
    playlist = [];
  }

  const savedIndex = playlist.findIndex(
    song => song.id === state.lastSong
  );

  if (playlist.length) {
    loadTrack(savedIndex >= 0 ? savedIndex : 0, false);
  } else {
    renderPlaylist();
    updateNowPlaying();
  }

  refreshModeButtons();
  updatePlayButtons();
}

initMusic();

/* ---------- Keep the screen on (it's a dashboard) ---------- */

let wakeLock = null;

async function keepAwake() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");

      wakeLock.addEventListener("release", () => {
        wakeLock = null;
      });
    }
  } catch (error) {
    wakeLock = null;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    keepAwake();
  }
});

keepAwake();

$("#saavn").onclick = () => {
  window.open(
    "https://www.jiosaavn.com/",
    "_blank"
  );
};

$("#gps").onclick = startGPS;

setInterval(updateClock, 1000);
updateClock();

setInterval(() => {
  if (
    active !== "home" &&
    active !== "companion"
  ) {
    return;
  }

  const moods = [
    "happy",
    "sleepy",
    "curious",
    "thinking"
  ];

  const selected =
    moods[Math.floor(Math.random() * moods.length)];

  mood(selected);

  setTimeout(() => {
    mood("happy");
  }, 3000);
}, 15000);

setInterval(() => {
  const seconds =
    Math.floor((Date.now() - start) / 1000);

  $("#duration").textContent =
    `${String(Math.floor(seconds / 60)).padStart(2, "0")}:` +
    `${String(seconds % 60).padStart(2, "0")}`;
}, 1000);

let touchStartX = 0;
let swipeBlocked = false;

document.addEventListener("touchstart", event => {
  touchStartX = event.touches[0].clientX;

  // Dragging the seek bar must not switch screens.
  swipeBlocked = Boolean(
    event.target.closest &&
    event.target.closest('input[type="range"]')
  );
});

document.addEventListener("touchend", event => {
  if (swipeBlocked) {
    swipeBlocked = false;
    return;
  }

  const difference =
    event.changedTouches[0].clientX - touchStartX;

  if (Math.abs(difference) < 70) {
    return;
  }

  const screens = [
    "home",
    "music",
    "navigation",
    "drive",
    "companion",
    "settings"
  ];

  const currentIndex =
    screens.indexOf(active);

  if (currentIndex < 0) {
    return;
  }

  const nextIndex =
    (
      currentIndex +
      (difference < 0 ? 1 : 5)
    ) % screens.length;

  show(screens[nextIndex]);
});

/* ---------- Bass visualizer ---------- */
// Reads the playing song's sound with the Web Audio analyser and
// makes the album art pulse with the bass, with bars along the bottom.
let vizCtx = null, analyser = null, vizData = null, vizRaf = 0, smoothBass = 0;

function setupViz() {
  if (vizCtx) {
    if (vizCtx.state === "suspended") vizCtx.resume();
    return;
  }

  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;

  try {
    vizCtx = new AC();
    const source = vizCtx.createMediaElementSource(audio);
    analyser = vizCtx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.75;
    vizData = new Uint8Array(analyser.frequencyBinCount);
    source.connect(analyser);
    analyser.connect(vizCtx.destination);
  } catch {
    vizCtx = null;
    analyser = null;
  }
}

function drawViz() {
  vizRaf = requestAnimationFrame(drawViz);

  if (!analyser || audio.paused || document.body.dataset.active !== "music") {
    return;
  }

  analyser.getByteFrequencyData(vizData);

  // Bass = the lowest few bins (roughly 0-350 Hz).
  let bass = 0;
  for (let i = 0; i < 5; i++) bass += vizData[i];
  bass = bass / 5 / 255;

  smoothBass += (bass - smoothBass) * 0.4;

  const album = $("#albumArt");
  album.style.setProperty("--bass", (1 + smoothBass * 0.12).toFixed(3));
  album.style.setProperty("--glow", smoothBass.toFixed(3));

  const canvas = $("#viz");
  const g = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height, bars = 16;
  const bw = w / bars;

  g.clearRect(0, 0, w, h);
  g.fillStyle = "#ffffffcc";

  for (let i = 0; i < bars; i++) {
    const v = vizData[i * 2] / 255;
    const bh = Math.max(3, v * h * 0.55);
    g.fillRect(i * bw + 3, h - bh, bw - 6, bh);
  }
}

audio.addEventListener("play", () => {
  setupViz();
  if (!vizRaf) drawViz();
});

audio.addEventListener("pause", () => {
  const album = $("#albumArt");
  album.style.setProperty("--bass", "1");
  album.style.setProperty("--glow", "0");
  const g = $("#viz").getContext("2d");
  g.clearRect(0, 0, 168, 168);
});

/* ---------- Updates ---------- */

// Shown in Settings so you can tell which build is running.
// Change it together with CACHE_NAME in sw.js on each release.
const APP_VERSION = "v15 · 5 Dec 2026";

$("#version").textContent = `KUV OS ${APP_VERSION}`;

async function forceUpdate() {
  try {
    if ("serviceWorker" in navigator) {
      const registrations =
        await navigator.serviceWorker.getRegistrations();

      await Promise.all(registrations.map(r => r.unregister()));
    }

    if ("caches" in window) {
      const keys = await caches.keys();

      await Promise.all(keys.map(key => caches.delete(key)));
    }
  } catch (error) {
    console.warn("Update cleanup failed", error);
  }

  location.reload();
}

$("#update").onclick = forceUpdate;

if ("serviceWorker" in navigator) {
  // If a new version takes over while the app is open,
  // reload once so the new version is what's on screen.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Never cut off a song that is playing; the new version
    // then simply shows up the next time the app is opened.
    if (hadController && !reloaded && audio.paused) {
      reloaded = true;
      location.reload();
    }
  });

  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then(registration => registration.update())
    .catch(error => {
      console.warn("Service worker registration failed", error);
    });
}

show("home");
