import Bonjour from "bonjour-service";
import { logger } from "./logger";

export function startLocalHttpsAdvertisement(mode = process.env.LUCIA_HOST_CERTIFICATE_MODE) {
  if (mode !== "local") return undefined;

  const bonjour = new Bonjour({}, (error: unknown) => {
    logger.warn(
      { event: "local_https_advertisement", outcome: "degraded", errorCode: "mdns_error" },
      "Local HTTPS name advertisement failed",
    );
    // Do not log raw mDNS payloads or request-derived values.
    void error;
  });
  const service = bonjour.publish({
    name: "Lucia Legacy",
    type: "https",
    protocol: "tcp",
    port: 443,
    host: "lucia.local",
    disableIPv6: true,
    txt: { path: "/", tls: "internal" },
  });
  logger.info(
    { event: "local_https_advertisement", outcome: "success", hostname: "lucia.local", port: 443 },
    "Advertised the local HTTPS address",
  );

  return () => {
    service.stop(() => bonjour.destroy());
  };
}
