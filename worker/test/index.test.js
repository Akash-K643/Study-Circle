import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

const env = {
  APP_ORIGIN: "https://study.example",
  FIREBASE_PROJECT_ID: "study-circle-test",
};

test("study API rejects a browser origin that is not configured", async () => {
  const request = new Request("https://worker.example/api/drive/status", {
    headers: { Origin: "https://unexpected.example" },
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /origin is not allowed/i);
});

test("study API requires a Firebase bearer token", async () => {
  const request = new Request("https://worker.example/api/drive/status", {
    headers: { Origin: env.APP_ORIGIN },
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /sign in/i);
});

test("health endpoint reports readiness without a user token", async () => {
  const request = new Request("https://worker.example/health", {
    headers: { Origin: env.APP_ORIGIN },
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});
