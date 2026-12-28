import QRCode from "qrcode";

const address = process.argv[2] ?? "";
let parsed;
try {
  parsed = new URL(address);
} catch {
  throw new Error("The tray address must be a valid HTTPS URL.");
}
if (
  parsed.protocol !== "https:"
  || parsed.username
  || parsed.password
  || parsed.search
  || parsed.hash
  || (parsed.pathname !== "/" && parsed.pathname !== "")
  || !/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d+)?$/iu.test(parsed.host)
) {
  throw new Error("The tray address must be a plain HTTPS origin.");
}

process.stdout.write(await QRCode.toString(parsed.origin, {
  type: "svg",
  errorCorrectionLevel: "M",
  margin: 2,
}));
