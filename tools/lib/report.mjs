// Console rendering shared by every workspace command.
const ansi = (code, text) => `\u001b[${code}m${text}\u001b[0m`;
const useColor = !!process.stdout.isTTY && !process.env.NO_COLOR;

function paint(code, text) {
  return useColor ? ansi(code, text) : String(text);
}

export const color = {
  red: (s) => paint("31", s),
  green: (s) => paint("32", s),
  yellow: (s) => paint("33", s),
  blue: (s) => paint("34", s),
  magenta: (s) => paint("35", s),
  cyan: (s) => paint("36", s),
  dim: (s) => paint("2", s),
  bold: (s) => paint("1", s),
};

export const marks = {
  ok: color.green("✓"),
  warn: color.yellow("!"),
  error: color.red("✗"),
  info: color.cyan("›"),
  fix: color.magenta("✎"),
};

export function heading(text) {
  console.log("\n" + color.bold(color.cyan(text)));
}

export function info(text) {
  console.log(`${marks.info} ${text}`);
}

export function ok(text) {
  console.log(`${marks.ok} ${text}`);
}

export function warn(text) {
  console.log(`${marks.warn} ${color.yellow(text)}`);
}

export function error(text) {
  console.error(`${marks.error} ${color.red(text)}`);
}

export function fix(text) {
  console.log(`${marks.fix} ${text}`);
}

export function detail(text) {
  console.log("  " + color.dim(text));
}

export function table(headers, rows) {
  const all = [headers, ...rows.map((row) => row.map((cell) => String(cell)))];
  const widths = headers.map((_, index) =>
    Math.max(
      ...all.map((row) =>
        row[index] === undefined || row[index] === null ? 0 : String(row[index]).length,
      ),
    ),
  );
  const render = (row) =>
    row
      .map((cell, index) =>
        (cell === undefined || cell === null ? "" : String(cell)).padEnd(widths[index]),
      )
      .join("  ")
      .trimEnd();
  console.log(render(headers));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) console.log(render(row));
}

export function printList(title, items, render = (item) => String(item)) {
  if (!items || items.length === 0) return;
  heading(`${title} (${items.length})`);
  for (const item of items) console.log(`  ${render(item)}`);
}

export function summarize(title, results, options = {}) {
  const errors = results.errors || [];
  const warnings = results.warnings || [];
  const fixes = results.fixes || [];
  const strict = !!options.strict;

  if (fixes.length > 0) {
    heading(`${title} — updated ${fixes.length}`);
    for (const item of fixes) fix(item);
  }

  if (warnings.length > 0) {
    heading(`${title} — warnings (${warnings.length})`);
    for (const item of warnings) warn(item);
  }

  if (errors.length > 0) {
    heading(`${title} — errors (${errors.length})`);
    for (const item of errors) error(item);
  }

  const failed = errors.length > 0 || (strict && warnings.length > 0);
  if (failed) {
    console.log(`\n${marks.error} ${title}: FAILED`);
  } else {
    console.log(`\n${marks.ok} ${title}: OK`);
  }
  return failed ? 1 : 0;
}

export function printJson(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

export function banner(text) {
  console.log(color.bold(color.cyan(text)));
}

export function countLabel(count, singular, plural = singular + "s") {
  return `${count} ${count === 1 ? singular : plural}`;
}
