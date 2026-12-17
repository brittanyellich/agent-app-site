// Without this script every layer is shown in full. With it, the stack becomes a vertical tab list.
const explorer = document.querySelector(".layer-explorer");
const stack = explorer.querySelector(".layer-stack");
const details = explorer.querySelector(".layer-details");
const tabs = Array.from(stack.querySelectorAll('[role="tab"]'));
const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));
let selected = 0;

const navigation = document.createElement("div");
navigation.className = "layer-navigation";
const previous = document.createElement("button");
const next = document.createElement("button");
previous.type = next.type = "button";
previous.className = "previous-layer";
next.className = "next-layer";
previous.textContent = "Layer above";
next.textContent = "Layer below";
navigation.append(previous, next);
details.append(navigation);

function selectLayer(index, focusTab = false) {
  selected = index;
  tabs.forEach((tab, position) => {
    const active = position === index;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    panels[position].hidden = !active;
  });
  previous.disabled = index === 0;
  next.disabled = index === tabs.length - 1;
  if (focusTab) tabs[index].focus();
}

panels.forEach((panel, index) => {
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", tabs[index].id);
  panel.tabIndex = 0;
});

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectLayer(index));
  tab.addEventListener("keydown", (event) => {
    const last = tabs.length - 1;
    const target = {
      ArrowDown: Math.min(index + 1, last),
      ArrowRight: Math.min(index + 1, last),
      ArrowUp: Math.max(index - 1, 0),
      ArrowLeft: Math.max(index - 1, 0),
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    selectLayer(target, true);
  });
});

for (const [button, step] of [[previous, -1], [next, 1]]) {
  button.addEventListener("click", () => {
    selectLayer(selected + step);
    if (button.disabled) (button === previous ? next : previous).focus();
  });
}

selectLayer(0);
stack.hidden = false;
document.querySelector(".layer-instruction").hidden = false;
explorer.classList.add("is-interactive");
