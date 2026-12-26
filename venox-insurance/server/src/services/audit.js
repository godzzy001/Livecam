import crypto from 'node:crypto'
import { run } from '../db/index.js'
import { logger } from '../logger.js'

/**
 * Append-only audit trail. Failures are logged but never break the request
 * being audited (availability), and the error is surfaced in monitoring.
 */
export async function audit(req, { action, entityType = null, entityId = null, metadata = {}, actorId, actorRole } = {}) {
  try {
    await run(
      `INSERT INTO audit_logs
        (id, actor_id, actor_role, action, entity_type, entity_id, ip, user_agent, request_id, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        crypto.randomUUID(),
        actorId ?? req?.user?.id ?? null,
        actorRole ?? req?.user?.role ?? null,
        action,
        entityType,
        entityId === null ? null : String(entityId),
        req?.ip ? String(req.ip).slice(0, 64) : null,
        req?.get?.('user-agent')?.slice(0, 300) ?? null,
        req?.id ?? null,
        JSON.stringify(metadata),
      ],
    )
  } catch (err) {
    logger.error({ err, action, entityType, entityId }, 'Failed to write audit log')
  }
}
