// On narrow screens the main nav becomes a drawer behind a menu button.
const header = document.querySelector("body > header");
const nav = header?.querySelector("nav");

if (header && nav) {
  const narrow = matchMedia("(max-width: 700px)");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nav-toggle";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", (nav.id ||= "main-nav"));
  button.innerHTML = '<span class="nav-toggle-icon" aria-hidden="true"></span><span class="nav-toggle-label">Menu</span>';
  const backdrop = document.createElement("div");
  backdrop.className = "nav-backdrop";
  header.append(button, backdrop);
  const outside = () => [...document.body.children].filter((node) => node !== header && node.tagName !== "SCRIPT");

  function setOpen(open, { restoreFocus = true } = {}) {
    header.classList.toggle("nav-open", open);
    button.setAttribute("aria-expanded", String(open));
    button.querySelector(".nav-toggle-label").textContent = open ? "Close menu" : "Menu";
    document.documentElement.classList.toggle("nav-locked", open);
    for (const node of outside()) node.inert = open;
    if (open) nav.querySelector("a")?.focus();
    else if (restoreFocus) button.focus();
  }

  function sync() {
    header.classList.toggle("nav-drawer", narrow.matches);
    if (!narrow.matches && header.classList.contains("nav-open")) setOpen(false, { restoreFocus: false });
  }

  button.addEventListener("click", () => setOpen(!header.classList.contains("nav-open")));
  backdrop.addEventListener("click", () => setOpen(false));
  nav.addEventListener("click", (event) => {
    if (event.target.closest("a") && header.classList.contains("nav-open")) setOpen(false, { restoreFocus: false });
  });
  header.addEventListener("keydown", (event) => {
    if (!header.classList.contains("nav-open")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Tab") {
      event.preventDefault();
      const stops = [button, ...nav.querySelectorAll("a")];
      const index = stops.indexOf(document.activeElement);
      const step = event.shiftKey ? -1 : 1;
      stops[(index + step + stops.length) % stops.length].focus();
    }
  });
  narrow.addEventListener("change", sync);
  sync();
}
