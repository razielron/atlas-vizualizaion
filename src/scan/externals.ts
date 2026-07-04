/** Classify an external package into an infrastructure node kind. */
import type { NodeKind } from "../model/types.js";

const DATABASE_PKGS = new Set([
  "pg",
  "mysql",
  "mysql2",
  "mongoose",
  "mongodb",
  "prisma",
  "@prisma/client",
  "typeorm",
  "sequelize",
  "sqlite3",
  "better-sqlite3",
  "knex",
  "drizzle-orm",
  "redis",
  "ioredis",
  "sqlalchemy",
  "psycopg2",
  "psycopg",
  "pymongo",
  "asyncpg",
  "aioredis",
]);

const QUEUE_PKGS = new Set([
  "kafkajs",
  "amqplib",
  "bull",
  "bullmq",
  "nats",
  "@aws-sdk/client-sqs",
  "aws-sdk",
  "rhea",
  "celery",
  "kombu",
  "pika",
  "aiokafka",
  "confluent-kafka",
]);

/** Normalize `@scope/pkg/sub` -> `@scope/pkg`, `pkg/sub` -> `pkg`, `a.b.c` (py) -> `a`. */
export function normalizePackage(source: string): string {
  if (source.startsWith("@")) {
    const parts = source.split("/");
    return parts.slice(0, 2).join("/");
  }
  if (source.includes("/")) return source.split("/")[0];
  if (source.includes(".")) return source.split(".")[0];
  return source;
}

export function classifyExternal(pkg: string): NodeKind {
  const n = normalizePackage(pkg);
  if (DATABASE_PKGS.has(n)) return "database";
  if (QUEUE_PKGS.has(n)) return "queue";
  return "external";
}
