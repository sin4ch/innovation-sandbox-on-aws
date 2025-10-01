// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { DynamoDBDocumentClient, GetCommand, PutCommand, DeleteCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";

import { OptionalItem, PutResult, SingleItemResult } from "@amzn/innovation-sandbox-commons/data/common-types.js";
import { ApiKey, ApiKeySchema, ApiKeySchemaVersion } from "@amzn/innovation-sandbox-commons/data/api-key/api-key.js";
import { ApiKeyStore } from "@amzn/innovation-sandbox-commons/data/api-key/api-key-store.js";
import { parseSingleItemResult, validateItem, withMetadata } from "@amzn/innovation-sandbox-commons/data/utils.js";

export class DynamoApiKeyStore extends ApiKeyStore {
  private readonly tableName: string;
  private readonly ddbClient: DynamoDBDocumentClient;

  constructor(props: { client: DynamoDBDocumentClient; apiKeyTableName: string }) {
    super();
    this.tableName = props.apiKeyTableName;
    this.ddbClient = props.client;
  }

  @validateItem(ApiKeySchemaVersion, ApiKeySchema)
  @withMetadata(ApiKeySchemaVersion)
  public async put(apiKey: ApiKey): Promise<PutResult<ApiKey>> {
    const result = await this.ddbClient.send(
      new PutCommand({ TableName: this.tableName, Item: apiKey, ReturnValues: "ALL_OLD" })
    );
    return { oldItem: result.Attributes, newItem: apiKey };
  }

  public async get(apiKeyId: string): Promise<SingleItemResult<ApiKey>> {
    const result = await this.ddbClient.send(
      new GetCommand({ TableName: this.tableName, Key: { apiKeyId } })
    );
    return parseSingleItemResult(result.Item, ApiKeySchema);
  }

  public async delete(apiKeyId: string): Promise<OptionalItem> {
    const result = await this.ddbClient.send(
      new DeleteCommand({ TableName: this.tableName, Key: { apiKeyId }, ReturnValues: "ALL_OLD" })
    );
    return result.Attributes;
  }

  public async listByOwner(ownerEmail: string) {
    const result = await this.ddbClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "OwnerIndex",
        KeyConditionExpression: "ownerEmail = :owner",
        ExpressionAttributeValues: { ":owner": ownerEmail },
      })
    );
    const items = (result.Items ?? []).map((i) => ApiKeySchema.parse(i));
    return items;
  }
}
