// Pure edits of the opencode configuration: a "colab" provider that copies the local "strata" provider behind the tunnel,
// and the default model switched to it for the length of a session.

const COLAB_PREFIX = "colab/";

function requireStrataProvider(config) {
  const models = config.providers?.strata?.models;
  if (!models || Object.keys(models).length === 0) throw new Error('opencode config has no "strata" provider with a model to copy');
}

// Returns a new config; the caller keeps config.model (see savedDefault) to restore.
function withColabProvider(config, { baseURL, apiKey, servedModel }) {
  requireStrataProvider(config);
  const provider = structuredClone(config.providers.strata);
  provider.name = "Colab (Strata Qwen4)";
  provider.settings = { ...provider.settings, baseURL, apiKey };
  for (const model of Object.values(provider.models)) model.modelID = servedModel;
  return {
    ...config,
    providers: { ...config.providers, colab: provider },
    model: `${COLAB_PREFIX}${Object.keys(provider.models)[0]}`,  // the TUI has no model flag
  };
}

const isColabModel = model => String(model).startsWith(COLAB_PREFIX);

// A config without a default model is a valid state; it is saved as null and restored by removing the key.
const savedDefault = config => JSON.stringify({ model: config.model ?? null });

// Takes the colab provider out again and puts the saved default back, but only while the colab model is still the default
// (the user may have changed it since).
function withDefaultRestored(config, saved) {
  const { colab: _gone, ...providers } = config.providers ?? {};
  const cleaned = { ...config, providers };
  if (!isColabModel(config.model)) return cleaned;
  const { model } = JSON.parse(saved);
  if (model !== null) return { ...cleaned, model };  // keeps the key where it was
  delete cleaned.model;
  return cleaned;
}

module.exports = { withColabProvider, withDefaultRestored, savedDefault, isColabModel, requireStrataProvider };
