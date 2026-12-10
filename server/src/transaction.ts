import { Prisma } from "../prisma/generated/index.js";

// The hosted database may need to wake up or wait for a pooled connection.
export const serializableOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 8_000,
  timeout: 12_000,
} as const;
