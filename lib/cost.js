// Cost rules: nothing may run the included compute units to zero, so nothing can be billed on top.

const MIN_BALANCE_UNITS = 100;
const MAX_HOURS = 8;

// Upper bounds in compute units per hour, only for GPUs with 24 GB or more.
// L4 is measured (2.73); the others come from a third-party blog and are unverified.
const GPU_RATE_UPPER = { L4: 5, G4: 11, A100: 15, H100: 18 };

function assertGpusAllowed(gpus) {
  for (const gpu of gpus) {
    if (!Object.hasOwn(GPU_RATE_UPPER, gpu)) throw new Error(`OC_COLAB_GPU: ${gpu} is not a 24 GB+ GPU (${Object.keys(GPU_RATE_UPPER).join(", ")})`);
  }
}

function parseBalance(usageOutput) {
  return Number(/balance:\s*([\d.]+)/i.exec(usageOutput)?.[1]);
}

// Hours a session on this GPU may run so that the balance stays above the reserve; throws if not even one hour fits.
function maxHoursFor(gpu, balance) {
  assertGpusAllowed([gpu]);
  const affordable = (balance - MIN_BALANCE_UNITS) / GPU_RATE_UPPER[gpu];
  if (!(affordable >= 1)) {
    throw new Error(`Balance ${balance} units cannot pay one hour of ${gpu} above the ${MIN_BALANCE_UNITS} unit reserve; not starting. Nothing is bought automatically.`);
  }
  return Math.min(MAX_HOURS, Math.floor(affordable));
}

module.exports = { MIN_BALANCE_UNITS, MAX_HOURS, assertGpusAllowed, parseBalance, maxHoursFor };
