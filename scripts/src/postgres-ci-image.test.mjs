import assert from "node:assert/strict";
import { test } from "node:test";
import {
  POSTGRES_CI_IMAGE,
  resolveOfficialPostgres16Manifest,
} from "./postgres-ci-image.mjs";

const expectedDigest = "sha256:ecbbbb0453093dc78b6b392958709fe7a7c631c1e860f0123ef4938c2c5246ea";

test("approved PostgreSQL CI reference pins the official 16 manifest", () => {
  assert.equal(POSTGRES_CI_IMAGE, `docker.io/library/postgres:16@${expectedDigest}`);
});

test("resolver obtains an immutable multi-platform digest from Docker Library postgres:16", async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url: String(url), options });
    if (calls.length === 1) {
      return {
        ok: true,
        json: async () => ({ token: "test-token" }),
      };
    }
    return {
      ok: true,
      headers: new Headers({
        "content-type": "application/vnd.oci.image.index.v1+json",
        "docker-content-digest": expectedDigest,
      }),
    };
  };

  const resolved = await resolveOfficialPostgres16Manifest(fetchMock);
  assert.equal(resolved.source, "docker.io/library/postgres:16");
  assert.equal(resolved.digest, expectedDigest);
  assert.equal(resolved.image, POSTGRES_CI_IMAGE);
  assert.equal(resolved.mediaType, "application/vnd.oci.image.index.v1+json");

  const authUrl = new URL(calls[0].url);
  assert.equal(authUrl.origin, "https://auth.docker.io");
  assert.equal(authUrl.searchParams.get("scope"), "repository:library/postgres:pull");
  assert.equal(calls[1].url, "https://registry-1.docker.io/v2/library/postgres/manifests/16");
  assert.equal(calls[1].options.headers.Authorization, "Bearer test-token");
  assert.match(calls[1].options.headers.Accept, /application\/vnd\.oci\.image\.index\.v1\+json/);
});

test("resolver rejects non-list manifests and malformed digests", async (t) => {
  for (const response of [
    {
      headers: new Headers({
        "content-type": "application/vnd.oci.image.manifest.v1+json",
        "docker-content-digest": expectedDigest,
      }),
      reason: /Expected a multi-platform/,
    },
    {
      headers: new Headers({
        "content-type": "application/vnd.oci.image.index.v1+json",
        "docker-content-digest": "sha256:not-a-digest",
      }),
      reason: /valid immutable manifest digest/,
    },
  ]) {
    await t.test(response.reason.toString(), async () => {
      let requestCount = 0;
      const fetchMock = async () => {
        requestCount += 1;
        return requestCount === 1
          ? { ok: true, json: async () => ({ token: "test-token" }) }
          : { ok: true, headers: response.headers };
      };

      await assert.rejects(resolveOfficialPostgres16Manifest(fetchMock), response.reason);
    });
  }
});
