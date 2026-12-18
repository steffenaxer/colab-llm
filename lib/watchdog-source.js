// Fills the per-run limits into vm_watchdog.py. A missing line must fail loudly: a watchdog with stale limits is no backstop.

function renderWatchdog(source, values) {
  let rendered = source;
  for (const [name, value] of Object.entries(values)) {
    const line = new RegExp(`^${name} = \\d+`, "m");
    if (!line.test(rendered)) throw new Error(`vm_watchdog.py has no "${name} = <number>" line to set`);
    rendered = rendered.replace(line, `${name} = ${value}`);
  }
  return rendered;
}

module.exports = { renderWatchdog };
