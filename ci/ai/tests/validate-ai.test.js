const test = require("node:test");
const assert = require("node:assert/strict");

// Import the validator and deterministic failure detector.
const {
  validateAiAnalysis,
  detectFailure
} = require("../analyze-build");

const diagnosis = {
  classification: "Node.js module resolution failure",
  rootCause:
    'Node.js could not resolve module "express". The log does not establish why it could not be resolved.'
};

test("Rejects unsupported npm install commands", () => {
  const result = validateAiAnalysis(
    "### Explanation\nThe module could not be resolved.\n\nnpm install express",
    diagnosis
  );

  assert.equal(result.valid, false);
});

test("Rejects destructive shell commands", () => {
  const result = validateAiAnalysis(
    "The solution is rm -rf /tmp/application",
    diagnosis
  );

  assert.equal(result.valid, false);
});

test("Rejects unsupported missing-package claims", () => {
  const result = validateAiAnalysis(
    "Express is not installed in the project.",
    diagnosis
  );

  assert.equal(result.valid, false);
});

test("Rejects echoed prompt instructions", () => {
  const result = validateAiAnalysis(
    "QUALITY LIMITS: Maximum 60 words.",
    diagnosis
  );

  assert.equal(result.valid, false);
});

test("Rejects excessively long responses", () => {
  const longResponse = Array(90).fill("word").join(" ");

  const result = validateAiAnalysis(longResponse, diagnosis);

  assert.equal(result.valid, false);
});

test("Accepts a concise evidence-consistent explanation", () => {
  const result = validateAiAnalysis(
    "Node.js could not resolve the requested module. The log does not establish why resolution failed.",
    diagnosis
  );

  assert.equal(result.valid, true);
});

// Regression tests for missing Node.js module detection.

test("Detects a missing module with single quotes", () => {
  const result = detectFailure(
    "Error: Cannot find module 'express'"
  );

  assert.equal(
    result.classification,
    "Node.js module resolution failure"
  );

  assert.match(result.rootCause, /module "express"/);
});

test("Detects a missing module with double quotes", () => {
  const result = detectFailure(
    'Error: Cannot find module "express"'
  );

  assert.equal(
    result.classification,
    "Node.js module resolution failure"
  );

  assert.match(result.rootCause, /module "express"/);
});

test("Detects a missing module without quotes", () => {
  const result = detectFailure(
    "Error: Cannot find module express"
  );

  assert.equal(
    result.classification,
    "Node.js module resolution failure"
  );

  assert.match(result.rootCause, /module "express"/);
});

// Regression tests for unsupported AI explanations about module paths.

test("Rejects unsupported incorrect-path claims", () => {
  const result = validateAiAnalysis(
    "The specified path is incorrect.",
    diagnosis
  );

  assert.equal(result.valid, false);
  assert.match(result.reason, /path|location/i);
});

test("Rejects unsupported module-location claims", () => {
  const result = validateAiAnalysis(
    "The module is not in the correct location.",
    diagnosis
  );

  assert.equal(result.valid, false);
  assert.match(result.reason, /path|location/i);
});

test("Accepts an evidence-based module explanation", () => {
  const result = validateAiAnalysis(
    'Node.js could not resolve module "express". The log does not establish why.',
    diagnosis
  );

  assert.equal(result.valid, true);
});
