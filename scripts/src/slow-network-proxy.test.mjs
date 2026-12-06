import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { createSlowNetworkProxy } from "../../artifacts/run-calculator/e2e/slow-network-proxy.mjs";

async function fixture(t, handler, profile) {
  const upstream = http.createServer(handler);
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const origin = `http://127.0.0.1:${upstream.address().port}`;
  const proxy = await createSlowNetworkProxy([origin], profile);
  t.after(async () => {
    await proxy.close();
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
  });
  const request = (path = "/", body) => new Promise((resolve, reject) => {
    const req = http.request(proxy.server, {
      path: origin + path,
      method: body ? "POST" : "GET",
    }, response => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on("error", reject);
    req.end(body);
  });
  return { proxy, origin, request };
}

test("inactive proxy preserves actual response status, headers and encoded bytes", async t => {
  const bytes = Buffer.from([31, 139, 8, 0, 255, 128, 0]);
  const { request } = await fixture(t, (_req, res) => {
    res.writeHead(409, { "content-type": "application/octet-stream", "x-fixture": "real" });
    res.end(bytes);
  });
  const response = await request();
  assert.equal(response.status, 409);
  assert.equal(response.headers["x-fixture"], "real");
  assert.deepEqual(response.body, bytes);
});

test("enabled proxy enforces aggregate download bandwidth across concurrent responses", async t => {
  const { proxy, request } = await fixture(t, (_req, res) => {
    res.end(Buffer.alloc(512));
  }, { latencyMs: 0, bytesPerSecond: 1024 });
  proxy.enable();
  const start = performance.now();
  const responses = await Promise.all([request(), request()]);
  assert.ok(responses.every(response => response.body.length === 512));
  assert.ok(performance.now() - start >= 950, "1024 aggregate bytes must take at least one second");
});

test("enabled proxy enforces upload bandwidth and round-trip latency", async t => {
  const { proxy, request } = await fixture(t, async (req, res) => {
    let received = 0;
    for await (const chunk of req) received += chunk.length;
    res.end(String(received));
  }, { latencyMs: 100, bytesPerSecond: 1024 });
  proxy.enable();
  const start = performance.now();
  assert.equal((await request("/", Buffer.alloc(1024))).body.toString(), "1024");
  assert.ok(performance.now() - start >= 1050);
});

test("streaming responses deliver an event without waiting for the stream to end", async t => {
  const { proxy, origin } = await fixture(t, (_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write("data: first\n\n");
  }, { latencyMs: 10, bytesPerSecond: 1024 });
  proxy.enable();
  await new Promise((resolve, reject) => {
    const req = http.get(proxy.server, { path: origin + "/events" }, res => {
      res.once("data", chunk => {
        assert.equal(chunk.toString(), "data: first\n\n");
        res.destroy();
        resolve();
      });
    });
    req.on("error", reject);
  });
});

test("proxy rejects unapproved destinations and invalid transport profiles", async t => {
  const { proxy } = await fixture(t, (_req, res) => res.end("not reached"));
  const response = await new Promise(resolve => {
    http.get(proxy.server, { path: "http://127.0.0.1:1/private" }, res => {
      res.resume();
      resolve(res.statusCode);
    });
  });
  assert.equal(response, 403);
  await assert.rejects(createSlowNetworkProxy(["https://example.com"]), /loopback/);
  await assert.rejects(createSlowNetworkProxy(["http://127.0.0.1"], { bytesPerSecond: 0 }), /Invalid/);
});
