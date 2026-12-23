import { connection } from 'next/server'
import { hasDatabase } from '@/lib/db'
import { radars } from '@/lib/radars'

export async function GET() {
  await connection()
  if (!hasDatabase()) return Response.json({ error: 'Not configured yet.' }, { status: 503 })
  try {
    return Response.json(await radars(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('radars:', (err as Error).message)
    return Response.json({ error: 'The radar is unavailable right now.' }, { status: 503 })
  }
}
