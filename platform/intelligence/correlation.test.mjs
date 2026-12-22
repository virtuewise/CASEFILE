import assert from "node:assert/strict";
import test from "node:test";
import { suggestCorrelations } from "./correlation.mjs";

const item = (id, sourceId, title, tags = ["ransomware"], publishedAt = "2026-12-20T00:00:00.000Z") => ({
  id, sourceId, title, tags, publishedAt,
});

test("suggests conservative cross-source matches with explicit human-review boundaries", () => {
  const suggestions = suggestCorrelations([
    item("a", "source-a", "Ransomware gang targets regional hospital network"),
    item("b", "source-b", "Regional hospital network targeted by ransomware gang"),
  ]);
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].relationship, "potentially-related");
  assert.equal(suggestions[0].assessment, "unverified");
  assert.equal(suggestions[0].attributionEstablished, false);
  assert.equal(suggestions[0].sourceIds.length, 2);
  assert.ok(suggestions[0].similarityScore >= 50);
});

test("does not correlate items from the same source or without shared topic tags", () => {
  const suggestions = suggestCorrelations([
    item("a", "source-a", "Ransomware gang targets regional hospital network"),
    item("b", "source-a", "Regional hospital network targeted by ransomware gang"),
    item("c", "source-c", "Regional hospital network targeted by ransomware gang", ["phishing"]),
  ]);
  assert.equal(suggestions.length, 0);
});

test("rejects candidates with insufficient title overlap or distant publication dates", () => {
  const suggestions = suggestCorrelations([
    item("a", "source-a", "Ransomware gang targets regional hospital network", ["ransomware"], "2026-01-01T00:00:00.000Z"),
    item("b", "source-b", "Ransomware gang targets regional hospital network", ["ransomware"], "2026-12-20T00:00:00.000Z"),
    item("c", "source-c", "A completely unrelated phishing report about stolen accounts", ["ransomware"], "2026-12-20T00:00:00.000Z"),
  ]);
  assert.equal(suggestions.length, 0);
});

test("returns stable ordering and identifiers regardless of input order", () => {
  const first = item("a", "source-a", "Ransomware gang targets regional hospital network");
  const second = item("b", "source-b", "Regional hospital network targeted by ransomware gang");
  const third = item("c", "source-c", "Ransomware gang targets regional hospital systems");
  const forward = suggestCorrelations([first, second, third]);
  const reverse = suggestCorrelations([third, second, first]);
  assert.deepEqual(forward, reverse);
});

test("validates input records and bounded options", () => {
  assert.throws(() => suggestCorrelations(null), /array/);
  assert.throws(() => suggestCorrelations([item("a", "source-a", "Valid title"), item("a", "source-b", "Duplicate ID")]), /unique ID/);
  assert.throws(() => suggestCorrelations([], { maxItems: 501 }), /maxItems/);
  assert.throws(() => suggestCorrelations([], { maxSuggestions: 1001 }), /maxSuggestions/);
  assert.throws(() => suggestCorrelations(Array.from({ length: 3 }, (_, index) => item(String(index), "source", "Valid title")), { maxItems: 2 }), /input limit/);
});

test("retains valid relationships when shared title terms are frequent across the dataset", () => {
  const records = [
    item("a", "source-a", "Ransomware gang targets regional hospital north"),
    item("b", "source-b", "Ransomware gang targets regional hospital south"),
    item("c", "source-c", "Ransomware gang targets regional hospital east"),
    item("d", "source-d", "Ransomware gang targets regional hospital west"),
  ];
  const suggestions = suggestCorrelations(records);
  assert.equal(suggestions.length, 6);
  assert.deepEqual(
    suggestions.map((suggestion) => suggestion.itemIds),
    [
      ["a", "b"], ["a", "c"], ["a", "d"],
      ["b", "c"], ["b", "d"], ["c", "d"],
    ],
  );
});
