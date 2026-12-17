import http from "node:http";
import { Transform, pipeline } from "node:stream";

// Test-only HTTP transport for engines without Chromium's CDP throttling.
// Raw encoded bytes, including streaming responses, share one rate per
// direction. Unlike route.fetch()/fulfill(), this does not buffer SSE, disable
// browser caches, bypass service workers, or change application responses.
export async function createSlowNetworkProxy(origins, {
  latencyMs = 400,
  bytesPerSecond = Math.round(500 * 1024 / 8),
} = {}) {
  const allowed = new Map(origins.map((origin) => {
    const url = new URL(origin);
    if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      throw new Error("Slow-network fixtures require explicitly allowed loopback HTTP origins.");
    }
    if (url.username || url.password) {
      throw new Error("Slow-network fixtures cannot use origins with credentials.");
    }
    return [url.origin, {
      hostname: url.hostname === "[::1]" ? "::1" : url.hostname,
      port: url.port ? Number(url.port) : 80,
      host: url.host,
    }];
  }));
  if (!Number.isFinite(latencyMs) || latencyMs < 0 ||
      !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
    throw new Error("Invalid test network profile.");
  }
  let enabled = false;
  const sockets = new Set();
  const requests = new Set();
  const upload = { next: 0 };
  const download = { next: 0 };
  function throttle(channel) {
    let timer;
    return new Transform({
      transform(chunk, _encoding, callback) {
        if (!enabled) return callback(null, chunk);
        const now = performance.now();
        channel.next = Math.max(now, channel.next) + chunk.length / bytesPerSecond * 1000;
        timer = setTimeout(() => callback(null, chunk), channel.next - now);
      },
      destroy(error, callback) {
        clearTimeout(timer);
        callback(error);
      },
    });
  }
  const delay = () => new Promise((resolve) =>
    setTimeout(resolve, enabled ? latencyMs / 2 : 0));
  const server = http.createServer(async (request, response) => {
    let target;
    let upstreamOrigin;
    try {
      target = new URL(request.url);
      upstreamOrigin = allowed.get(target.origin);
      if (!upstreamOrigin) throw new Error("Origin not allowed");
    } catch {
      response.writeHead(403).end("Origin not allowed by isolated test proxy.");
      return;
    }
    await delay();
    if (request.destroyed || response.destroyed) return;
    const upstream = http.request({
      hostname: upstreamOrigin.hostname,
      port: upstreamOrigin.port,
      path: `${target.pathname}${target.search}`,
      method: request.method,
      headers: { ...request.headers, host: upstreamOrigin.host },
    }, async (received) => {
      await delay();
      if (response.destroyed) return received.destroy();
      response.writeHead(received.statusCode ?? 502, received.headers);
      response.flushHeaders();
      pipeline(received, throttle(download), response, () => {});
    });
    requests.add(upstream);
    upstream.on("close", () => requests.delete(upstream));
    upstream.on("error", () => {
      if (response.destroyed || response.writableEnded) return;
      if (response.headersSent) return response.destroy();
      response.writeHead(502);
      response.end("Isolated test proxy upstream failed.");
    });
    response.on("close", () => upstream.destroy());
    pipeline(request, throttle(upload), upstream, () => {});
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  // This fixture cannot tunnel external HTTPS or reach other local services.
  server.on("connect", (_request, socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    server: `http://127.0.0.1:${server.address().port}`,
    enable() { enabled = true; upload.next = 0; download.next = 0; },
    disable() { enabled = false; },
    async close() {
      for (const request of requests) request.destroy();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
