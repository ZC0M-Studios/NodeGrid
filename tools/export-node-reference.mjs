// @anchor(ref) #23 50603fa4-9951-454c-a74c-984806bcfd4a | Node reference exporter | Regenerates the AI node reference files from NODE_DEFS.
// Dev-only headless exporter for the AI node reference (not loaded by index.html).
// Boots the plain scripts in a vm context and writes the JSON + Markdown files.
// Run: node tools/export-node-reference.mjs [--out DIR]
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const SCRIPTS = [
  "util.js",
  "chart-spec.js",
  "variables.js",
  "nodes.js",
  "functions.js",
  "persist.js",
  "node-reference.js",
];

function parseArgs(argv) {
  let outDir = ROOT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out" && argv[i + 1]) outDir = path.resolve(argv[++i]);
  }
  return { outDir };
}

const { outDir } = parseArgs(process.argv.slice(2));
const context = vm.createContext({ console });
for (const file of SCRIPTS) {
  const full = path.join(ROOT, "src", "js", file);
  vm.runInContext(fs.readFileSync(full, "utf8"), context, { filename: file });
}

const json = vm.runInContext("nodeReferenceJSONText()", context);
const markdown = vm.runInContext("buildNodeReferenceMarkdown()", context);
const reference = JSON.parse(json);

fs.mkdirSync(outDir, { recursive: true });
const jsonPath = path.join(outDir, "nodegroid-node-reference.json");
const markdownPath = path.join(outDir, "nodegroid-node-reference.md");
fs.writeFileSync(jsonPath, json + "\n", "utf8");
fs.writeFileSync(markdownPath, markdown, "utf8");

console.log(`Wrote ${reference.nodeTypes.length} node types`);
console.log(jsonPath);
console.log(markdownPath);
