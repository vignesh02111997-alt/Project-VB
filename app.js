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

  $$(".screen").forEach(screen => {
    screen.classList.toggle(
      "active",
      screen.dataset.screen === name
    );
  });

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
  speak("Hello driver");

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

  const hour = date.getHours();

  $("#greeting").textContent =
    `${hour < 12
      ? "Good morning"
      : hour < 18
        ? "Good afternoon"
        : "Good evening"}, driver`;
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

let lastMapCenter = null;

function updateEmbeddedMap(latitude, longitude) {
  // Reloading the iframe on every GPS fix makes the map flash,
  // so only refresh it after moving ~50 m.
  if (
    lastMapCenter &&
    distanceMeters(lastMapCenter, { latitude, longitude }) < 50
  ) {
    return;
  }

  lastMapCenter = { latitude, longitude };

  const delta = 0.01;

  const left = longitude - delta;
  const right = longitude + delta;
  const top = latitude + delta;
  const bottom = latitude - delta;

  $("#mapFrame").src =
    "https://www.openstreetmap.org/export/embed.html" +
    `?bbox=${left},${bottom},${right},${top}` +
    `&layer=mapnik&marker=${latitude},${longitude}`;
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

  updateEmbeddedMap(
    coords.latitude,
    coords.longitude
  );

  // coords.speed is null when the device can't report it
  // (and `null >= 0` is true in JS), so check the type.
  const hasSpeed =
    typeof coords.speed === "number" &&
    Number.isFinite(coords.speed) &&
    coords.speed >= 0;

  $("#speed").textContent =
    hasSpeed ? Math.round(coords.speed * 3.6) : 0;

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

$("#speech").checked =
  state.speech !== false;

$("#speech").onchange = event => {
  state.speech = event.target.checked;
  save();
};

$("#reset").onclick = () => {
  localStorage.removeItem("kuv");
  location.reload();
};

$("#audioFile").onchange = event => {
  const file = event.target.files[0];

  if (!file) {
    return;
  }

  $("#track").textContent = file.name;
  $("#audio").src = URL.createObjectURL(file);

  mood("excited");
  speak("Music selected");
};

$("#play").onclick = () => {
  const audio = $("#audio");

  if (!audio.src) {
    alert("Choose a local audio file first");
    return;
  }

  if (audio.paused) {
    audio.play().catch(() => {
      alert("Could not play this audio file");
    });
  } else {
    audio.pause();
  }
};

$("#saavn").onclick = () => {
  window.open(
    "https://www.jiosaavn.com/",
    "_blank"
  );
};

$("#youtube").onclick = () => {
  window.open(
    "https://music.youtube.com/",
    "_blank"
  );
};

$("#gps").onclick = startGPS;
$("#gpsMap").onclick = startGPS;

$("#maps").onclick = () => {
  if (!lastPosition) {
    alert("Start GPS first");
    return;
  }

  const coords = lastPosition.coords;

  window.open(
    `https://maps.apple.com/?ll=${coords.latitude},${coords.longitude}`,
    "_blank"
  );
};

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

document.addEventListener("touchstart", event => {
  touchStartX = event.touches[0].clientX;
});

document.addEventListener("touchend", event => {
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

  const nextIndex =
    (
      currentIndex +
      (difference < 0 ? 1 : 5)
    ) % screens.length;

  show(screens[nextIndex]);
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("./sw.js")
    .catch(error => {
      console.warn("Service worker registration failed", error);
    });
}

show("home");
