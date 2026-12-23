import { randomUUID } from 'node:crypto'
import { createDatabase } from '../server/database/index.js'

// Only a database operator can bootstrap the first administrator.
const url = process.env.NUXT_DATABASE_URL
const email = process.argv[2]?.trim().toLowerCase()
const reason = process.argv[3]?.trim()
if (!url || !email || !reason) throw new Error('Set NUXT_DATABASE_URL and run scripts/admin.ts <email> <reason>')
const db = createDatabase(url)
try {
  const result = await db.pool.query(`
    WITH promoted AS (
      UPDATE users SET role='admin',updated_at=now()
      WHERE email=$1 AND status='active' AND role='creator' RETURNING id
    )
    INSERT INTO audit_logs(action,target_type,target_id,reason,change_summary,request_id)
    SELECT 'admin.promote','user',id,$2,'{"role":"admin"}',$3 FROM promoted`, [email, reason, randomUUID()])
  if (!result.rowCount) throw new Error('No matching active creator. No changes made.')
  console.info('Administrator role granted. Refresh the workspace to continue.')
}
finally {
  await db.close()
}
