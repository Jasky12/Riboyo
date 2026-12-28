/**
 * Runtime contract consumed by M04-M10 services.
 *
 * PostgreSQL requests provide a transaction-scoped implementation. The
 * in-memory implementation is retained only for isolated unit fixtures.
 */
import type { MemoryStore } from '../store/memory-store.ts';

export type OperationalRepository = MemoryStore;
