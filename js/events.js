/**
 * Central event delegation. Markup declares behaviour with data attributes instead of
 * inline on* handlers, so handlers no longer need to be exposed on `window`:
 *   data-action="fn" data-args='["x"]'   click -> fn("x")
 *   data-backdrop                        (with data-action) only fires when the element itself is clicked
 *   data-input-action="fn"               input  -> fn(element.value)
 *   data-change-action="fn"              change -> fn(element.value)
 *   data-submit-action="fn"              submit -> fn(event)   (default prevented)
 */
const registry = Object.create(null);

export function registerActions(map) {
  Object.assign(registry, map);
}

function run(name, args, el) {
  const fn = registry[name];
  if (typeof fn !== "function") {
    console.warn(`[events] No handler registered for "${name}"`, el);
    return;
  }
  try {
    const result = fn(...args);
    if (result && typeof result.catch === "function") {
      result.catch((err) => console.error(`[events] "${name}" failed:`, err));
    }
  } catch (err) {
    console.error(`[events] "${name}" failed:`, err);
  }
}

function parseArgs(el) {
  if (!el.dataset.args) return [];
  try {
    const parsed = JSON.parse(el.dataset.args);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (e) {
    console.warn("[events] Invalid data-args", el.dataset.args);
    return [];
  }
}

export function initEventDelegation(root = document) {
  root.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    if (el.hasAttribute("data-backdrop") && e.target !== el) return;
    run(el.dataset.action, parseArgs(el), el);
  });
  root.addEventListener("input", (e) => {
    const el = e.target.closest("[data-input-action]");
    if (el) run(el.dataset.inputAction, [el.value], el);
  });
  root.addEventListener("change", (e) => {
    const el = e.target.closest("[data-change-action]");
    if (el) run(el.dataset.changeAction, [el.type === "checkbox" ? el.checked : el.value], el);
  });
  root.addEventListener("submit", (e) => {
    const el = e.target.closest("[data-submit-action]");
    if (!el) return;
    e.preventDefault();
    run(el.dataset.submitAction, [e], el);
  });
}
