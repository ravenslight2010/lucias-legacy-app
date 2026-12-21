import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REGISTRY = "https://registry-1.docker.io";
const AUTH_SERVICE = "registry.docker.io";
const REPOSITORY = "library/postgres";
const TAG = "16";
const ACCEPTED_MEDIA_TYPES = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
];
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

export const POSTGRES_CI_IMAGE =
  "docker.io/library/postgres:16@sha256:ecbbbb0453093dc78b6b392958709fe7a7c631c1e860f0123ef4938c2c5246ea";

/**
 * Resolve the official PostgreSQL 16 multi-platform manifest through Docker Hub.
 * The returned digest is suitable for review before updating CI references.
 */
export async function resolveOfficialPostgres16Manifest(fetchImpl = fetch) {
  const tokenUrl = new URL("https://auth.docker.io/token");
  tokenUrl.searchParams.set("service", AUTH_SERVICE);
  tokenUrl.searchParams.set("scope", `repository:${REPOSITORY}:pull`);

  const tokenResponse = await fetchImpl(tokenUrl);
  if (!tokenResponse.ok) {
    throw new Error(`Docker Hub token request failed with HTTP ${tokenResponse.status}`);
  }
  const tokenPayload = await tokenResponse.json();
  if (typeof tokenPayload.token !== "string" || tokenPayload.token.length === 0) {
    throw new Error("Docker Hub token response did not include a bearer token");
  }

  const manifestUrl = `${REGISTRY}/v2/${REPOSITORY}/manifests/${TAG}`;
  const manifestResponse = await fetchImpl(manifestUrl, {
    headers: {
      Authorization: `Bearer ${tokenPayload.token}`,
      Accept: ACCEPTED_MEDIA_TYPES.join(", "),
    },
  });
  if (!manifestResponse.ok) {
    throw new Error(`Official PostgreSQL 16 manifest request failed with HTTP ${manifestResponse.status}`);
  }

  const mediaType = manifestResponse.headers.get("content-type")?.split(";")[0]?.trim();
  if (!ACCEPTED_MEDIA_TYPES.includes(mediaType)) {
    throw new Error(`Expected a multi-platform PostgreSQL manifest list, received ${mediaType ?? "no media type"}`);
  }
  const digest = manifestResponse.headers.get("docker-content-digest");
  if (!digest || !DIGEST_PATTERN.test(digest)) {
    throw new Error("Docker Hub did not return a valid immutable manifest digest");
  }

  return {
    source: `docker.io/${REPOSITORY}:${TAG}`,
    digest,
    image: `docker.io/${REPOSITORY}:${TAG}@${digest}`,
    mediaType,
  };
}

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== "--resolve") {
    throw new Error("Usage: node scripts/src/postgres-ci-image.mjs --resolve");
  }

  const manifest = await resolveOfficialPostgres16Manifest();
  console.log(`Verified official Docker Library source: ${manifest.source}`);
  console.log(`Manifest media type: ${manifest.mediaType}`);
  console.log(`Approved-reference candidate: ${manifest.image}`);
  console.log("Review the digest, then update POSTGRES_CI_IMAGE and all PostgreSQL workflow references together.");
  console.log("Run node --test scripts/src/ci-workflows.test.mjs before merging the update.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
