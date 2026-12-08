// Verifies every data-action / data-*-action in the markup has a registered handler
// (replaces the old inline onclick="..." handlers, which failed silently at click time).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

const sources = [join(root, "index.html"), ...walk(join(root, "js")).filter((f) => f.endsWith(".js") && !f.endsWith("events.js"))];
const used = new Map();
for (const file of sources) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/data-(?:input-|change-|submit-)?action="([A-Za-z0-9_]+)"/g)) {
    if (!used.has(m[1])) used.set(m[1], file.replace(root, ""));
  }
  const inline = text.match(/\bon(click|input|change|submit)=/g);
  if (inline) { console.error(`FAIL inline handler left in ${file.replace(root, "")}`); process.exitCode = 1; }
}

const app = readFileSync(join(root, "js/app.js"), "utf8");
const block = app.slice(app.indexOf("registerActions({") + 17, app.indexOf("});", app.indexOf("registerActions({")));
const registered = new Set(
  block.split(",").map((s) => s.trim().split(":")[0].trim()).filter(Boolean)
);

let missing = 0;
for (const [name, file] of used) {
  if (!registered.has(name)) { console.error(`FAIL "${name}" (used in ${file}) is not registered`); missing++; }
}
for (const name of registered) {
  if (!used.has(name)) console.warn(`note: "${name}" is registered but not used in markup`);
}
if (missing) process.exitCode = 1;
else console.log(`OK: ${used.size} actions used, all registered`);
