// VAPID keys (RFC 8292) in the form kit-push reads: the private key is the 32-byte P-256 scalar
// and the public key the 65-byte uncompressed point, both base64url without padding.

import { createECDH } from "node:crypto";

export function generateVapid() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { privateKey: scalar(ecdh.getPrivateKey()), publicKey: ecdh.getPublicKey().toString("base64url") };
}

/** The public key of a private one; throws if it is not a valid P-256 scalar. */
export function publicKeyOf(privateKey) {
  const bytes = Buffer.from(privateKey, "base64url");
  if (bytes.length !== 32) throw new Error("VAPID_PRIVATE_KEY is not a 32-byte base64url P-256 scalar");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(bytes);
  return ecdh.getPublicKey().toString("base64url");
}

/** Left-pads to 32 bytes: a scalar with leading zero bytes may come back shorter. */
function scalar(buf) {
  return Buffer.concat([Buffer.alloc(Math.max(0, 32 - buf.length)), buf]).toString("base64url");
}
