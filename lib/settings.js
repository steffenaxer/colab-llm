// Settings from the environment, validated before anything runs. Pure, so a wrong value is caught by a test and not by a GPU bill.
const { assertGpusAllowed } = require("./cost");

const DEFAULT_IDLE_MINUTES = 20;

function parseSettings(env) {
  const gpus = (env.OC_COLAB_GPU || "L4").split(",");
  assertGpusAllowed(gpus);

  const context = env.OC_COLAB_CONTEXT || "64k";
  if (!/^\d+k?$/.test(context)) throw new Error(`OC_COLAB_CONTEXT must look like 64k, got ${context}`);

  const warmRaw = env.OC_COLAB_WARM_MINUTES;
  const warmMinutes = warmRaw === undefined || warmRaw === "" ? 0 : Number(warmRaw);
  if (!Number.isInteger(warmMinutes) || warmMinutes < 0) throw new Error(`OC_COLAB_WARM_MINUTES must be a whole number of minutes, got ${warmRaw}`);

  return {
    gpus,
    context,
    warmMinutes,
    keep: env.OC_COLAB_KEEP === "1",  // only an explicit 1: "0" or "false" must not leave a GPU allocated
    idleMinutes: warmMinutes || DEFAULT_IDLE_MINUTES,
  };
}

module.exports = { parseSettings };
