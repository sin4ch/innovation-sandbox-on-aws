// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { OptionalItem, PutResult, SingleItemResult } from "@amzn/innovation-sandbox-commons/data/common-types.js";
import { ApiKey } from "@amzn/innovation-sandbox-commons/data/api-key/api-key.js";

export abstract class ApiKeyStore {
  abstract put(key: ApiKey): Promise<PutResult<ApiKey>>;
  abstract get(apiKeyId: string): Promise<SingleItemResult<ApiKey>>;
  abstract delete(apiKeyId: string): Promise<OptionalItem>;
  abstract listByOwner(ownerEmail: string): Promise<ApiKey[]>;
}
