// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import crypto from "crypto";

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function generateSalt(bytes = 16): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function deriveHash(secret: string, salt: string, iterations = 310000): string {
  const key = crypto.pbkdf2Sync(secret, salt, iterations, 32, "sha256");
  return key.toString("base64url");
}

export function verifyToken(secret: string, salt: string, expectedHash: string): boolean {
  const hash = deriveHash(secret, salt);
  // constant-time compare
  const a = Buffer.from(hash);
  const b = Buffer.from(expectedHash);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
