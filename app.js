const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);

let state = JSON.parse(localStorage.kuv || "{}");
let active = "home";
let start = Date.now();
let lastPosition = null;
let totalDistance = 0;

function show(name) {
  active = name;

  $$(".screen").forEach(screen => {
    screen.classList.toggle(
      "active",
      screen.dataset.screen === name
    );
  });

  if (name === "music") mood("excited");
  else if (name === "navigation") mood("curious");
  else mood("happy");
}

function mood(name) {
  [$("#milo"), $("#miloLarge")].forEach(element => {
    if (element) element.className = `milo ${name}`;
  });
}

function speak(text) {
  if (state.speech !== false && "speechSynthesis" in window) {
    speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }
}

function save() {
  localStorage.kuv = JSON.stringify(state);
}

$$("[data-go]").forEach(button => {
  button.onclick = () => show(button.dataset.go);
});

$$("[data-mood]").forEach(button => {
  button.onclick = () => {
    const selectedMood = button.dataset.mood;
    mood(selectedMood);
    speak(`Milo is ${selectedMood}`);
  };
});

function updateClock() {
  const now = new Date();

  $("#clock").textContent = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  const hour = now.getHours();

  $("#greeting").textContent =
    `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, driver`;
}

setInterval(updateClock, 1000);
updateClock();

$("#installHelp").onclick = () => $("#help").showModal();
$("#closeHelp").onclick = () => $("#help").close();

$("#speech").checked = state.speech !== false;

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

  if (!file) return;

  $("#track").textContent = file.name;
  $("#audio").src = URL.createObjectURL(file);
  mood("excited");
};

$("#play").onclick = () => {
  const audio = $("#audio");

  if (audio.paused) audio.play();
  else audio.pause();
};

$("#spotify").onclick = () => {
  window.open("https://open.spotify.com", "_blank");
};

$("#maps").onclick = () => {
  if (lastPosition) {
    const { latitude, longitude } = lastPosition.coords;

    location.href =
      `https://maps.apple.com/?ll=${latitude},${longitude}`;
    return;
  }

  navigator.geolocation.getCurrentPosition(
    position => {
      const { latitude, longitude } = position.coords;

      location.href =
        `https://maps.apple.com/?ll=${latitude},${longitude}`;
    },
    () => alert("Allow Location in Settings")
  );
};

function updateGPS(position) {
  lastPosition = position;

  const coords = position.coords;

  $("#location").textContent =
    `${coords.latitude.toFixed(5)}, ` +
    `${coords.longitude.toFixed(5)} · ±${Math.round(coords.accuracy)}m`;

  $("#accuracy").textContent =
    `${Math.round(coords.accuracy)}m`;

  if (coords.speed >= 0) {
    $("#speed").textContent =
      Math.round(coords.speed * 3.6);
  }

  if (coords.speed >= 0) {
    totalDistance += coords.speed * 0.001;
  }

  $("#distance").textContent = totalDistance.toFixed(2);
}

$("#gps").onclick = () => {
  if (!navigator.geolocation) {
    alert("GPS unavailable");
    return;
  }

  navigator.geolocation.watchPosition(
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
};

setInterval(() => {
  const seconds = Math.floor((Date.now() - start) / 1000);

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

  if (Math.abs(difference) < 70) return;

  const screens = [
    "home",
    "music",
    "navigation",
    "drive",
    "companion",
    "settings"
  ];

  const currentIndex = screens.indexOf(active);
  const nextIndex =
    (currentIndex + (difference < 0 ? 1 : 5)) % screens.length;

  show(screens[nextIndex]);
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js");
}

show("home");
