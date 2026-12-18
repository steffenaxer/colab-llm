const test = require("node:test");
const assert = require("node:assert/strict");
const { withColabProvider, withDefaultRestored, savedDefault, isColabModel, requireStrataProvider } = require("../lib/opencode-config");

const config = () => ({
  model: "strata/qwen4",
  providers: {
    strata: { name: "Local Strata", settings: { baseURL: "http://127.0.0.1:8081/v1", apiKey: "local", timeout: false }, models: { qwen4: { modelID: "x", variants: [{ id: "low" }] } } },
    local: { name: "other" },
  },
});
const colab = { baseURL: "http://127.0.0.1:18000/v1", apiKey: "k", servedModel: "qwen4-35b-a3b-ud-q4_k_xl" };

test("withColabProvider copies the strata provider behind the tunnel and leaves the input untouched", () => {
  const input = config();
  const output = withColabProvider(input, colab);
  assert.equal(output.model, "colab/qwen4");
  assert.equal(output.providers.colab.settings.baseURL, colab.baseURL);
  assert.equal(output.providers.colab.settings.apiKey, "k");
  assert.equal(output.providers.colab.settings.timeout, false);  // other settings carry over
  assert.equal(output.providers.colab.models.qwen4.modelID, colab.servedModel);
  assert.deepEqual(output.providers.colab.models.qwen4.variants, [{ id: "low" }]);
  assert.deepEqual(input, config());  // pure
  assert.equal(input.providers.strata.models.qwen4.modelID, "x");  // the copy is deep
});

test("a strata provider with a model is required", () => {
  assert.throws(() => withColabProvider({ providers: {} }, colab), /no "strata" provider/);
  assert.throws(() => requireStrataProvider({}), /no "strata" provider/);
  assert.throws(() => requireStrataProvider({ providers: { strata: { settings: {} } } }), /no "strata" provider/);
  assert.throws(() => requireStrataProvider({ providers: { strata: { models: {} } } }), /no "strata" provider/);
});

test("withDefaultRestored puts the saved default back while the colab model is still the default", () => {
  const original = config();
  const switched = withColabProvider(original, colab);
  assert.deepEqual(withDefaultRestored(switched, savedDefault(original)).model, "strata/qwen4");
  assert.deepEqual(Object.keys(withDefaultRestored(switched, savedDefault(original))), Object.keys(original));  // the key stays where it was
});

test("withDefaultRestored leaves a default the user changed meanwhile alone, but still removes the colab provider", () => {
  const changedByUser = { ...withColabProvider(config(), colab), model: "local/other" };
  const restored = withDefaultRestored(changedByUser, savedDefault(config()));
  assert.equal(restored.model, "local/other");
  assert.ok(!("colab" in restored.providers));
});

test("withDefaultRestored brings back exactly the original config and is idempotent", () => {
  const original = config();
  const once = withDefaultRestored(withColabProvider(original, colab), savedDefault(original));
  assert.deepEqual(once, original);
  assert.deepEqual(withDefaultRestored(once, savedDefault(original)), original);
});

test("a config without a default model round-trips without inventing one", () => {
  const { model: _removed, ...noModel } = config();
  assert.equal(savedDefault(noModel), '{"model":null}');
  const restored = withDefaultRestored(withColabProvider(noModel, colab), savedDefault(noModel));
  assert.ok(!("model" in restored));
});

test("isColabModel", () => {
  assert.ok(isColabModel("colab/qwen4"));
  assert.ok(!isColabModel("strata/qwen4"));
  assert.ok(!isColabModel(undefined));
});
