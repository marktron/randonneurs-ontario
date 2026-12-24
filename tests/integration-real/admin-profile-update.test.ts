import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from './helpers/supabase'
import { normalizePhone } from '@/lib/utils/validation'

/**
 * updateProfile against the real admins table and its RLS.
 *
 * The only UPDATE policy on admins requires super_admin. The action used to
 * write through the caller's session, so for every other role RLS filtered the
 * row, PostgREST reported no error, and the form said "saved" while nothing
 * changed. A mock cannot see that, so these tests sign in as real admins.
 */

const TORONTO = 'ad83d0b9-4d25-472b-9d3e-5732730d761c'
const HURON = 'f5ff7f81-fa76-4ee6-b2db-7b3c22363315'
const PASSWORD = 'inttest-profile-Pw-9f3k2'

const FIXTURES = {
  admin: { email: 'inttest-profile-admin@example.com', role: 'admin', chapter_id: null },
  chapterAdmin: {
    email: 'inttest-profile-chapter@example.com',
    role: 'chapter_admin',
    chapter_id: TORONTO,
  },
  // Signed in, but with no admins row.
  outsider: { email: 'inttest-profile-outsider@example.com', role: null, chapter_id: null },
} as const
type FixtureKey = keyof typeof FIXTURES
const EMAILS = Object.values(FIXTURES).map((f) => f.email as string)

const supabase = getTestSupabase()
const ids = {} as Record<FixtureKey, string>
let session: SupabaseClient

vi.mock('@/lib/supabase-server-client', () => ({
  createSupabaseServerClient: vi.fn(async () => session),
}))

async function authUserIdsByEmail(emails: string[]): Promise<string[]> {
  const found: string[] = []
  const perPage = 1000
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(`list auth users: ${error.message}`)
    found.push(...data.users.filter((u) => emails.includes(u.email ?? '')).map((u) => u.id))
    if (data.users.length < perPage) return found
  }
}

// By email in both tables: an auth user left behind without its admins row
// would make createUser fail on every later run.
async function cleanup() {
  await supabase.from('admins').delete().in('email', EMAILS)
  for (const id of await authUserIdsByEmail(EMAILS)) {
    await supabase.auth.admin.deleteUser(id)
  }
}

async function signInAs(key: FixtureKey) {
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const { error } = await client.auth.signInWithPassword({
    email: FIXTURES[key].email,
    password: PASSWORD,
  })
  if (error) throw new Error(`sign in ${key}: ${error.message}`)
  session = client
}

async function resetRow(key: 'admin' | 'chapterAdmin') {
  await checked(
    supabase
      .from('admins')
      .update({ name: 'IntTest Original', phone: null, chapter_id: FIXTURES[key].chapter_id })
      .eq('id', ids[key]),
    `reset ${key}`
  )
}

async function readRow(key: FixtureKey) {
  const { data } = await supabase
    .from('admins')
    .select('name, phone, chapter_id, role')
    .eq('id', ids[key])
    .maybeSingle()
  return data as {
    name: string
    phone: string | null
    chapter_id: string | null
    role: string
  } | null
}

beforeAll(async () => {
  await cleanup()
  for (const key of Object.keys(FIXTURES) as FixtureKey[]) {
    const fixture = FIXTURES[key]
    const { data, error } = await supabase.auth.admin.createUser({
      email: fixture.email,
      password: PASSWORD,
      email_confirm: true,
    })
    if (error || !data.user) throw new Error(`create auth user ${key}: ${error?.message}`)
    ids[key] = data.user.id
    if (fixture.role) {
      await checked(
        supabase.from('admins').insert({
          id: data.user.id,
          email: fixture.email,
          name: 'IntTest Original',
          phone: null,
          role: fixture.role,
          chapter_id: fixture.chapter_id,
        }),
        `seed admin ${key}`
      )
    }
  }
})

afterAll(cleanup)

describe('updateProfile (real DB, real RLS)', () => {
  it('saves name, phone and default chapter for an admin who is not a super admin', async () => {
    await resetRow('admin')
    await signInAs('admin')
    const { updateProfile } = await import('@/lib/actions/auth')

    const result = await updateProfile('  IntTest Renamed ', '416-555-0142', HURON)

    expect(result.success).toBe(true)
    expect(await readRow('admin')).toMatchObject({
      name: 'IntTest Renamed',
      phone: normalizePhone('416-555-0142').formatted,
      chapter_id: HURON,
      role: 'admin',
    })
  })

  it('saves name and phone for a chapter admin', async () => {
    await resetRow('chapterAdmin')
    await signInAs('chapterAdmin')
    const { updateProfile } = await import('@/lib/actions/auth')

    const result = await updateProfile('IntTest Chapter Renamed', '416-555-0143', TORONTO)

    expect(result.success).toBe(true)
    expect(await readRow('chapterAdmin')).toMatchObject({
      name: 'IntTest Chapter Renamed',
      phone: normalizePhone('416-555-0143').formatted,
      chapter_id: TORONTO,
    })
  })

  // A chapter admin's chapter is an access boundary (publishSeasonDrafts
  // refuses other chapters), set by a super admin on the users page.
  it('does not let a chapter admin move themselves to another chapter', async () => {
    await resetRow('chapterAdmin')
    await signInAs('chapterAdmin')
    const { updateProfile } = await import('@/lib/actions/auth')

    const result = await updateProfile('IntTest Chapter Renamed', null, HURON)

    expect(result.success).toBe(true)
    const row = await readRow('chapterAdmin')
    expect(row?.chapter_id).toBe(TORONTO)
    expect(row?.name).toBe('IntTest Chapter Renamed')

    const cleared = await updateProfile('IntTest Chapter Renamed', null, null)
    expect(cleared.success).toBe(true)
    expect((await readRow('chapterAdmin'))?.chapter_id).toBe(TORONTO)
  })

  it('refuses a signed-in user who is not an admin, and creates no admins row', async () => {
    await signInAs('outsider')
    const { updateProfile } = await import('@/lib/actions/auth')

    const result = await updateProfile('IntTest Outsider', null, null)

    expect(result.success).toBe(false)
    expect(await readRow('outsider')).toBeNull()
  })
})
