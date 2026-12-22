/**
 * Read-only inventory across explicitly configured model runtimes.
 *
 * This registry never discovers arbitrary network endpoints, downloads models,
 * infers licensing, or treats availability as safety approval.
 */

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function freezeModel(runtimeId, modelId) {
  return Object.freeze({
    id: modelId,
    runtimeId,
    key: `${runtimeId}:${modelId}`,
    safetyStatus: "not-evaluated",
    licenseStatus: "unknown",
  });
}

export function createModelFleetRegistry({ runtimes, clock = () => new Date().toISOString() }) {
  if (!isRecord(runtimes) || Object.keys(runtimes).length === 0) {
    throw new TypeError("at least one configured runtime is required");
  }
  if (typeof clock !== "function") {
    throw new TypeError("clock must be a function");
  }

  const entries = Object.entries(runtimes).map(([runtimeId, adapter]) => {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(runtimeId)) {
      throw new TypeError("runtime identifiers must be stable safe identifiers");
    }
    if (!adapter || typeof adapter.listModels !== "function") {
      throw new TypeError(`runtime ${runtimeId} must provide listModels()`);
    }
    return [runtimeId, adapter];
  });

  return Object.freeze({
    async inspect() {
      const observedAt = clock();
      if (typeof observedAt !== "string" || !Number.isFinite(Date.parse(observedAt))) {
        throw new TypeError("clock must return a valid timestamp");
      }

      const results = await Promise.all(entries.map(async ([runtimeId, adapter]) => {
        try {
          const discovered = await adapter.listModels();
          if (!Array.isArray(discovered)) {
            throw new TypeError("invalid model catalogue");
          }
          if (discovered.some((id) =>
            typeof id !== "string" || id.trim() === "" || id.length > 256,
          )) {
            throw new TypeError("invalid model identifier in catalogue");
          }
          const modelIds = [...new Set(discovered)].sort();
          return Object.freeze({
            runtimeId,
            status: "available",
            modelCount: modelIds.length,
            models: Object.freeze(modelIds.map((id) => freezeModel(runtimeId, id))),
            errorCode: null,
          });
        } catch {
          return Object.freeze({
            runtimeId,
            status: "unavailable",
            modelCount: 0,
            models: Object.freeze([]),
            errorCode: "model-catalogue-unavailable",
          });
        }
      }));

      const models = results.flatMap((result) => result.models);
      return Object.freeze({
        schemaVersion: 1,
        observedAt: new Date(observedAt).toISOString(),
        status: results.every((result) => result.status === "available")
          ? "available"
          : results.some((result) => result.status === "available")
            ? "partial"
            : "unavailable",
        runtimeCount: results.length,
        availableRuntimeCount: results.filter((result) => result.status === "available").length,
        modelCount: models.length,
        runtimes: Object.freeze(results),
        models: Object.freeze(models),
      });
    },
  });
}
