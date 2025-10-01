// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { LambdaIntegration } from "aws-cdk-lib/aws-apigateway";
import { Construct } from "constructs";
import path from "path";

import {
  ApiKeyLambdaEnvironmentSchema,
} from "@amzn/innovation-sandbox-commons/lambda/environments/api-key-lambda-environment.js";
import {
  RestApi,
  RestApiProps,
} from "@amzn/innovation-sandbox-infrastructure/components/api/rest-api-all";
import { IsbLambdaFunction } from "@amzn/innovation-sandbox-infrastructure/components/isb-lambda-function";
import { grantIsbDbReadWrite } from "@amzn/innovation-sandbox-infrastructure/helpers/policy-generators";
import { IsbComputeStack } from "@amzn/innovation-sandbox-infrastructure/isb-compute-stack";

export class ApiKeysApi {
  constructor(restApi: RestApi, scope: Construct, props: RestApiProps) {
    const { apiKeyTable } = IsbComputeStack.sharedSpokeConfig.data;

    const apiKeysLambda = new IsbLambdaFunction(scope, "ApiKeysLambda", {
      description: "Handles API key management",
      entry: path.join(
        __dirname,
        "..",
        "..",
        "..",
        "..",
        "lambdas",
        "api",
        "api-keys",
        "src",
        "api-keys-handler.ts",
      ),
      handler: "handler",
      namespace: props.namespace,
      environment: {
        API_KEY_TABLE_NAME: apiKeyTable,
      },
      logGroup: restApi.logGroup,
      envSchema: ApiKeyLambdaEnvironmentSchema,
    });

    grantIsbDbReadWrite(scope, apiKeysLambda, apiKeyTable);

    const resource = restApi.root.addResource("api-keys", {
      defaultIntegration: new LambdaIntegration(apiKeysLambda.lambdaFunction, {
        proxy: true,
        allowTestInvoke: true,
      }),
    });
    resource.addMethod("GET");
    resource.addMethod("POST");

    const item = resource.addResource("{apiKeyId}");
    item.addMethod("PATCH");
    item.addMethod("DELETE");
  }
}
