// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { Logger } from "@aws-lambda-powertools/logger";
import { Tracer } from "@aws-lambda-powertools/tracer";
import middy from "@middy/core";
import httpRouterHandler, { Route } from "@middy/http-router";
import { APIGatewayProxyResult } from "aws-lambda";
import { z } from "zod";

import { ApiKey } from "@amzn/innovation-sandbox-commons/data/api-key/api-key.js";
import { IsbServices } from "@amzn/innovation-sandbox-commons/isb-services/index.js";
import {
  ApiKeyLambdaEnvironment,
  ApiKeyLambdaEnvironmentSchema,
} from "@amzn/innovation-sandbox-commons/lambda/environments/api-key-lambda-environment.js";
import apiMiddlewareBundle, {
  IsbApiContext,
  IsbApiEvent,
} from "@amzn/innovation-sandbox-commons/lambda/middleware/api-middleware-bundle.js";
import { createHttpJSendValidationError } from "@amzn/innovation-sandbox-commons/lambda/middleware/http-error-handler.js";
import { generateToken, generateSalt, deriveHash } from "@amzn/innovation-sandbox-commons/utils/crypto-utils.js";

const tracer = new Tracer();
const logger = new Logger();

const middyFactory = middy<
  IsbApiEvent,
  any,
  Error,
  IsbApiContext<ApiKeyLambdaEnvironment>
>;

const CreateApiKeyRequestSchema = z.object({
  name: z.string().max(100).optional(),
  scopes: z.array(z.string()).default(["*"]),
  expiresAt: z.number().int().nonnegative().optional(), // epoch seconds
});

const UpdateApiKeyRequestSchema = z.object({
  action: z.enum(["activate", "deactivate", "rotate", "update"]),
  name: z.string().max(100).optional(),
  scopes: z.array(z.string()).optional(),
  expiresAt: z.number().int().nonnegative().optional(),
});

const routes: Route<IsbApiEvent, APIGatewayProxyResult>[] = [
  {
    path: "/api-keys",
    method: "POST",
    handler: middyFactory().handler(createApiKeyHandler),
  },
  {
    path: "/api-keys",
    method: "GET",
    handler: middyFactory().handler(listApiKeysHandler),
  },
  {
    path: "/api-keys/{apiKeyId}",
    method: "PATCH",
    handler: middyFactory().handler(updateApiKeyHandler),
  },
  {
    path: "/api-keys/{apiKeyId}",
    method: "DELETE",
    handler: middyFactory().handler(deleteApiKeyHandler),
  },
];

export const handler = apiMiddlewareBundle({
  logger,
  tracer,
  environmentSchema: ApiKeyLambdaEnvironmentSchema,
}).handler(httpRouterHandler(routes));

async function createApiKeyHandler(
  event: IsbApiEvent,
  context: IsbApiContext<ApiKeyLambdaEnvironment>,
): Promise<APIGatewayProxyResult> {
  const parse = CreateApiKeyRequestSchema.safeParse(event.body);
  if (!parse.success) throw createHttpJSendValidationError(parse.error);

  const { name, scopes, expiresAt } = parse.data;
  const ownerEmail = context.user.email;

  const apiKeyId = randomId();
  const secret = generateToken();
  const salt = generateSalt();
  const hash = deriveHash(secret, salt);

  const apiKey: ApiKey = {
    apiKeyId,
    ownerEmail,
    name,
    scopes,
    status: "Active",
    hash,
    salt,
    expiresAt,
  };

  const store = IsbServices.apiKeyStore({
    API_KEY_TABLE_NAME: context.env.API_KEY_TABLE_NAME,
    USER_AGENT_EXTRA: context.env.USER_AGENT_EXTRA,
  });
  await store.put(apiKey);

  return json(201, {
    apiKeyId,
    secret: `${apiKeyId}.${secret}`,
    name,
    scopes,
    status: apiKey.status,
    expiresAt,
  });
}

async function listApiKeysHandler(
  _event: IsbApiEvent,
  context: IsbApiContext<ApiKeyLambdaEnvironment>,
): Promise<APIGatewayProxyResult> {
  const store = IsbServices.apiKeyStore({
    API_KEY_TABLE_NAME: context.env.API_KEY_TABLE_NAME,
    USER_AGENT_EXTRA: context.env.USER_AGENT_EXTRA,
  });
  const items = await store.listByOwner(context.user.email);
  // scrub secrets
  return json(200, items.map(({ hash, salt, prevHash, ...rest }) => rest));
}

async function updateApiKeyHandler(
  event: IsbApiEvent,
  context: IsbApiContext<ApiKeyLambdaEnvironment>,
): Promise<APIGatewayProxyResult> {
  const apiKeyId = event.pathParameters?.apiKeyId as string;
  const parse = UpdateApiKeyRequestSchema.safeParse(event.body);
  if (!parse.success) throw createHttpJSendValidationError(parse.error);
  const { action, name, scopes, expiresAt } = parse.data;

  const store = IsbServices.apiKeyStore({
    API_KEY_TABLE_NAME: context.env.API_KEY_TABLE_NAME,
    USER_AGENT_EXTRA: context.env.USER_AGENT_EXTRA,
  });
  const keyResult = await store.get(apiKeyId);
  if (!keyResult.item) return json(404, { message: "Not found" });
  const k = keyResult.item;
  if (k.ownerEmail !== context.user.email) return json(403, { message: "Forbidden" });

  let updated: ApiKey = { ...k };
  if (action === "activate") updated.status = "Active";
  if (action === "deactivate") updated.status = "Inactive";
  if (action === "update") {
    if (name !== undefined) updated.name = name;
    if (scopes !== undefined) updated.scopes = scopes;
    if (expiresAt !== undefined) updated.expiresAt = expiresAt;
  }
  if (action === "rotate") {
    const newSecret = generateToken();
    updated.prevHash = updated.hash;
    updated.hash = deriveHash(newSecret, updated.salt);
    await store.put(updated);
    return json(200, { apiKeyId, secret: `${apiKeyId}.${newSecret}` });
  }
  await store.put(updated);
  return json(200, { status: "success" });
}

async function deleteApiKeyHandler(
  event: IsbApiEvent,
  context: IsbApiContext<ApiKeyLambdaEnvironment>,
): Promise<APIGatewayProxyResult> {
  const apiKeyId = event.pathParameters?.apiKeyId as string;
  const store = IsbServices.apiKeyStore({
    API_KEY_TABLE_NAME: context.env.API_KEY_TABLE_NAME,
    USER_AGENT_EXTRA: context.env.USER_AGENT_EXTRA,
  });
  const keyResult = await store.get(apiKeyId);
  if (!keyResult.item) return json(404, { message: "Not found" });
  if (keyResult.item.ownerEmail !== context.user.email) return json(403, { message: "Forbidden" });
  await store.delete(apiKeyId);
  return json(204, {});
}

function json(statusCode: number, data: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    body: JSON.stringify({ status: statusCode >= 400 ? "error" : "success", data }),
    headers: { "Content-Type": "application/json" },
  };
}

function randomId(): string {
  // 16 bytes ~ 128 bits, base64url without padding and non-url chars
  return generateSecret(16);
}
