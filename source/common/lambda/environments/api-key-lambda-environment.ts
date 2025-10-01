// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

import { BaseLambdaEnvironmentSchema } from "@amzn/innovation-sandbox-commons/lambda/environments/base-lambda-environment.js";

export const ApiKeyLambdaEnvironmentSchema = BaseLambdaEnvironmentSchema.extend({
  API_KEY_TABLE_NAME: z.string(),
});

export type ApiKeyLambdaEnvironment = z.infer<typeof ApiKeyLambdaEnvironmentSchema>;
