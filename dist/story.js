const chapters = Array.from(document.querySelectorAll(".chapter"));
const railLinks = document.querySelectorAll(".story-rail a");
const stage = document.querySelector(".stage");
const motion = matchMedia("(min-width: 900px) and (prefers-reduced-motion: no-preference)");
// Each beat plays its steps on a timer once it settles, instead of following the scroll position.
const stepDelays = [450, 1150];
const calm = matchMedia("(prefers-reduced-motion: no-preference)");
const idleDelay = 1500;
let frame = 0;
let timers = [];
let idleTimer = 0;

function playSteps() {
  timers.forEach(clearTimeout);
  stage.dataset.step = 0;
  timers = stepDelays.map((delay, index) => setTimeout(() => (stage.dataset.step = index + 1), delay));
}

function updateStage() {
  frame = 0;
  const focus = innerHeight * 0.52;
  const next = chapters.findIndex((chapter) => chapter.getBoundingClientRect().bottom > focus);
  const index = next < 0 ? chapters.length - 1 : next;
  const beat = String(index + 1);
  if (stage.dataset.beat === beat) return;
  stage.dataset.beat = beat;
  railLinks.forEach((link, linkIndex) => {
    if (linkIndex === index) link.setAttribute("aria-current", "step");
    else link.removeAttribute("aria-current");
  });
  playSteps();
}

function scheduleStage() {
  if (motion.matches && !frame) frame = requestAnimationFrame(updateStage);
}

function syncMotion() {
  document.documentElement.classList.toggle("motion-ready", motion.matches);
  if (!motion.matches) {
    timers.forEach(clearTimeout);
    delete stage.dataset.beat;
  }
  scheduleStage();
}

// Light looping motion once scrolling stops; off while scrolling, in hidden tabs, and for reduced motion.
function setIdle(idle) {
  document.documentElement.classList.toggle("is-idle", idle);
}

function waitForIdle() {
  clearTimeout(idleTimer);
  setIdle(false);
  if (calm.matches && document.visibilityState === "visible") idleTimer = setTimeout(() => setIdle(true), idleDelay);
}

motion.addEventListener("change", syncMotion);
calm.addEventListener("change", waitForIdle);
document.addEventListener("visibilitychange", waitForIdle);
addEventListener("resize", scheduleStage);
addEventListener("scroll", () => {
  scheduleStage();
  waitForIdle();
}, { passive: true });
syncMotion();
waitForIdle();
