// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { Logger } from "@aws-lambda-powertools/logger";
import { Tracer } from "@aws-lambda-powertools/tracer";
import type {
  APIGatewayRequestAuthorizerEvent,
  AuthResponse,
  PolicyDocument,
  StatementEffect,
} from "aws-lambda";

import {
  extractMethodAndPathFromArn,
  extractMethodAndPathFromArnWithPathParameterEnd,
  extractMethodAndPathFromArnWithPathParameterMiddle,
  getAllAllowedRoles,
  isAuthorized,
} from "@amzn/innovation-sandbox-authorizer/authorization.js";
import {
  AuthorizerLambdaEnvironment,
  AuthorizerLambdaEnvironmentSchema,
} from "@amzn/innovation-sandbox-commons/lambda/environments/authorizer-lambda-environment.js";
import baseMiddlewareBundle from "@amzn/innovation-sandbox-commons/lambda/middleware/base-middleware-bundle.js";
import { ValidatedEnvironment } from "@amzn/innovation-sandbox-commons/lambda/middleware/environment-validator.js";
import {
  ContextWithConfig,
  isbConfigMiddleware,
} from "@amzn/innovation-sandbox-commons/lambda/middleware/isb-config-middleware.js";
import { IsbUser } from "@amzn/innovation-sandbox-commons/types/isb-types.js";
import { IsbServices } from "@amzn/innovation-sandbox-commons/isb-services/index.js";
import { verifyToken } from "@amzn/innovation-sandbox-commons/utils/crypto-utils.js";
import { decodeJwt } from "@amzn/innovation-sandbox-commons/utils/jwt.js";

const tracer = new Tracer();
const logger = new Logger();

export const handler = baseMiddlewareBundle({
  logger,
  tracer,
  environmentSchema: AuthorizerLambdaEnvironmentSchema,
  moduleName: "authorizer",
})
  .use(isbConfigMiddleware())
  .handler(lambdaHandler);

async function lambdaHandler(
  event: APIGatewayRequestAuthorizerEvent,
  context: ContextWithConfig &
    ValidatedEnvironment<AuthorizerLambdaEnvironment>,
): Promise<AuthResponse> {
  try {
    const parts = event.headers?.Authorization?.split(" ");
    if (!parts) {
      logger.info("Authorization header not provided");
      return generatePolicy("user", "Deny", event.methodArn);
    }
    if (parts[0] === "ApiKey") {
      // API Key path
      if (!context.globalConfig.apiKeys?.enabled) {
        logger.info("API key usage disabled by configuration");
        return generatePolicy("user", "Deny", event.methodArn);
      }
      const token = parts[1] ?? "";
      const tokenParts = token.split(".");
      if (tokenParts.length !== 2) {
        logger.info("Malformed API key token");
        return generatePolicy("user", "Deny", event.methodArn);
      }
      const [apiKeyId, secret] = tokenParts;

      // Maintenance mode still applies (enforced per role below)

      // Load key
      const store = IsbServices.apiKeyStore({
        API_KEY_TABLE_NAME: context.env.API_KEY_TABLE_NAME,
        USER_AGENT_EXTRA: context.env.USER_AGENT_EXTRA,
      });
      const keyResult = await store.get(apiKeyId);
      if (!keyResult.item) {
        logger.info("API key not found");
        return generatePolicy("user", "Deny", event.methodArn);
      }
      const apiKey = keyResult.item;
      if (apiKey.status !== "Active") {
        logger.info("API key inactive or revoked", { apiKeyId });
        return generatePolicy("user", "Deny", event.methodArn);
      }
      if (apiKey.expiresAt && Math.floor(Date.now() / 1000) >= apiKey.expiresAt) {
        logger.info("API key expired", { apiKeyId });
        return generatePolicy("user", "Deny", event.methodArn);
      }
      // verify secret
      if (!(verifyToken(secret, apiKey.salt, apiKey.hash) || (apiKey.prevHash && verifyToken(secret, apiKey.salt, apiKey.prevHash)))) {
        logger.info("API key secret mismatch", { apiKeyId });
        return generatePolicy("user", "Deny", event.methodArn);
      }

      // Enforce maintenance mode: only Admin actions allowed (same as JWT path enforcement below)
      // Build synthetic user as Admin (v1 keys are Admin-only)
      const user: IsbUser = { userId: apiKey.ownerEmail, email: apiKey.ownerEmail, roles: ["Admin"] };

      if (context.globalConfig.maintenanceMode) {
        if (!isAllowedInMaintenanceMode(event, user)) {
          logger.info(
            "In maintenance mode, rejecting all calls from non Admin users and non GET /configuration calls",
          );
          return generatePolicy("user", "Deny", event.methodArn);
        }
      }

      // Check route authorization using roles
      const allowedRoles: string[] = getAllowedRolesForMethodArn(event.methodArn);
      const isAllowed = (user.roles ?? []).some((role) => allowedRoles.includes(role));
      if (!isAllowed) {
        logger.info("API key not authorized for route", { apiKeyId });
        return generatePolicy("user", "Deny", event.methodArn);
      }

      logger.info(`authorized apiKey ${apiKeyId} for ${event.methodArn}`);
      return generatePolicy("user", "Allow", event.methodArn);
    }

    if (parts[0]! !== "Bearer") {
      logger.info(`Invalid Authorization scheme ${parts[0]}`);
      return generatePolicy("user", "Deny", event.methodArn);
    }
    const jwtToken = parts[1]!;
    const decoded = decodeJwt(jwtToken);
    if (!decoded) {
      logger.info("Invalid JWT - rejected authorization");
      return generatePolicy("user", "Deny", event.methodArn);
    }
    const user = decoded as IsbUser;
    if (context.globalConfig.maintenanceMode) {
      if (!isAllowedInMaintenanceMode(event, user)) {
        logger.info(
          "In maintenance mode, rejecting all calls from non Admin users and non GET /configuration calls",
        );
        return generatePolicy("user", "Deny", event.methodArn);
      }
    }
    const authorized = await isAuthorized(
      { methodArn: event.methodArn, authorizationToken: jwtToken },
      {
        logger,
        tracer,
        env: context.env,
      },
    );
    if (authorized) {
      logger.info(`authorized ${user.email} for ${event.methodArn}`);
      return generatePolicy("user", "Allow", event.methodArn);
    } else {
      logger.info(
        `rejected authorization of ${user.email} for ${event.methodArn}`,
      );
      return generatePolicy("user", "Deny", event.methodArn);
    }
  } catch (error) {
    logger.error("Failed to authorize request", error as Error);
    return generatePolicy("user", "Deny", event.methodArn);
  }
}

function getAllowedRolesForMethodArn(methodArn: string): string[] {
  const order = [
    extractMethodAndPathFromArn,
    extractMethodAndPathFromArnWithPathParameterEnd,
    extractMethodAndPathFromArnWithPathParameterMiddle,
  ];
  for (const f of order) {
    const res = f(methodArn);
    if (res) {
      return getAllAllowedRoles(res.path, res.method);
    }
  }
  return [];
}

function isAllowedInMaintenanceMode(
  event: APIGatewayRequestAuthorizerEvent,
  user: IsbUser,
): boolean {
  const methodAndPath = extractMethodAndPathFromArn(event.methodArn);
  const isGetConfig =
    methodAndPath &&
    methodAndPath.method === "GET" &&
    methodAndPath.path === "/configurations";
  return (user.roles?.includes("Admin") ?? false) || (isGetConfig ?? false);
}

function generatePolicy(
  principalId: string,
  effect: StatementEffect,
  resource: string,
): AuthResponse {
  const authResponse: AuthResponse = {
    principalId: principalId,
    policyDocument: {} as PolicyDocument,
  };

  if (effect && resource) {
    authResponse.policyDocument = {
      Version: "2012-10-17",
      Statement: [
        {
          Action: "execute-api:Invoke",
          Effect: effect,
          Resource: resource,
        },
      ],
    };
  }

  return authResponse;
}
