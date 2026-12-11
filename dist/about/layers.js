const explorer = document.querySelector(".layer-explorer");
const controls = explorer.querySelector(".layer-controls");
const details = explorer.querySelector(".layer-details");
const buttons = Array.from(controls.querySelectorAll(".layer-choice"));
const panels = buttons.map((button) => document.getElementById(button.getAttribute("aria-controls")));
const desktop = matchMedia("(min-width: 800px)");
let selected = 0;

for (const [index, panel] of panels.entries()) {
  const navigation = document.createElement("nav");
  navigation.className = "layer-navigation";
  navigation.setAttribute("aria-label", "Adjacent layers");
  for (const [offset, label] of [[-1, "Layer above"], [1, "Layer below"]]) {
    const target = index + offset;
    if (!buttons[target]) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = offset < 0 ? "previous-layer" : "next-layer";
    button.textContent = label;
    button.addEventListener("click", () => selectLayer(target, true));
    navigation.append(button);
  }
  panel.append(navigation);
}

function selectLayer(index, moveFocus = false) {
  selected = index;
  for (const [position, panel] of panels.entries()) {
    const active = position === index;
    const button = buttons[position];
    button.setAttribute("aria-pressed", String(active));
    panel.hidden = !active;
    if (desktop.matches) details.append(panel);
    else button.after(panel);
  }
  if (moveFocus) buttons[index].focus();
}

buttons.forEach((button, index) => button.addEventListener("click", () => selectLayer(index)));
desktop.addEventListener("change", () => selectLayer(selected));
selectLayer(0);
controls.hidden = false;
document.querySelector(".layer-instruction").hidden = false;
explorer.classList.add("is-interactive");
