const chapters = Array.from(document.querySelectorAll(".chapter"));
const railLinks = document.querySelectorAll(".story-rail a");
const stage = document.querySelector(".stage");
const motion = matchMedia("(min-width: 900px) and (prefers-reduced-motion: no-preference)");
let frame = 0;

function updateStage() {
  frame = 0;
  const focus = innerHeight * 0.52;
  const next = chapters.findIndex((chapter) => chapter.getBoundingClientRect().bottom > focus);
  const index = next < 0 ? chapters.length - 1 : next;
  const rect = chapters[index].getBoundingClientRect();
  const progress = (focus - rect.top) / rect.height;
  stage.dataset.beat = index + 1;
  railLinks.forEach((link, linkIndex) => {
    if (linkIndex === index) link.setAttribute("aria-current", "step");
    else link.removeAttribute("aria-current");
  });
  stage.dataset.step = progress < 0.29 ? 0 : progress < 0.61 ? 1 : 2;
}

function scheduleStage() {
  if (motion.matches && !frame) frame = requestAnimationFrame(updateStage);
}

function syncMotion() {
  document.documentElement.classList.toggle("motion-ready", motion.matches);
  scheduleStage();
}

motion.addEventListener("change", syncMotion);
addEventListener("resize", scheduleStage);
addEventListener("scroll", scheduleStage, { passive: true });
syncMotion();
