// What to do with the runtime when a run ends. Pure, so the money-relevant decision is unit tested.

// "keep": leave it allocated on purpose (measuring); "warm": leave it for a quick reconnect; "release": stop it.
function releaseAction({ keep, warmMinutes, serving, forceRelease }) {
  if (keep) return "keep";
  if (warmMinutes > 0 && serving && !forceRelease) return "warm";
  return "release";
}

module.exports = { releaseAction };
