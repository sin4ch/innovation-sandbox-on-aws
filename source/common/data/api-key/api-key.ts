// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

import { EmailAddressSchema } from "@amzn/innovation-sandbox-commons/data/common-schemas.js";
import { ItemWithMetadataSchema } from "@amzn/innovation-sandbox-commons/data/metadata.js";

// IMPORTANT -- increment whenever the schema changes
export const ApiKeySchemaVersion = 1;

export const ApiKeyStatusSchema = z.enum(["Active", "Inactive", "Revoked"]);

export const ApiKeySchema = z
  .object({
    apiKeyId: z.string().min(8),
    ownerEmail: EmailAddressSchema,
    name: z.string().max(100).optional(),
    scopes: z.array(z.string()),
    status: ApiKeyStatusSchema,
    // Secret storage
    hash: z.string(),
    salt: z.string(),
    prevHash: z.string().optional(),
    // Usage and lifecycle
    lastUsedAt: z.string().datetime().optional(),
    expiresAt: z.number().int().nonnegative().optional(), // epoch seconds for TTL
  })
  .merge(ItemWithMetadataSchema)
  .strict();

export type ApiKey = z.infer<typeof ApiKeySchema>;
export type ApiKeyStatus = z.infer<typeof ApiKeyStatusSchema>;
