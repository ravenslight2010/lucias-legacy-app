import { beforeEach, describe, expect, it, vi } from "vitest";

const { publish, destroy, BonjourMock } = vi.hoisted(() => {
  const publish = vi.fn(() => ({ stop: vi.fn((callback?: () => void) => callback?.()) }));
  const destroy = vi.fn();
  const BonjourMock = vi.fn(function BonjourMock() {
    return { publish, destroy };
  });
  return { publish, destroy, BonjourMock };
});

vi.mock("bonjour-service", () => ({
  default: BonjourMock,
}));

describe("local HTTPS address advertisement", () => {
  beforeEach(() => {
    publish.mockClear();
    destroy.mockClear();
  });

  it("does not advertise the optional local name in domain mode", async () => {
    const { startLocalHttpsAdvertisement } = await import("./localHttpsAdvertisement");
    expect(startLocalHttpsAdvertisement("domain")).toBeUndefined();
    expect(publish).not.toHaveBeenCalled();
  });

  it("advertises lucia.local over HTTPS only in local-CA mode", async () => {
    const { startLocalHttpsAdvertisement } = await import("./localHttpsAdvertisement");
    const stop = startLocalHttpsAdvertisement("local");
    expect(publish).toHaveBeenCalledWith({
      name: "Lucia Legacy",
      type: "https",
      protocol: "tcp",
      port: 443,
      host: "lucia.local",
      disableIPv6: true,
      txt: { path: "/", tls: "internal" },
    });
    stop?.();
    expect(destroy).toHaveBeenCalledOnce();
  });
});
