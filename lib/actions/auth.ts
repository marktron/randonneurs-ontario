'use server'

import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase-server-client'
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { handleSupabaseError, createActionResult } from '@/lib/errors'
import { isRateLimited } from '@/lib/rate-limit'
import { normalizePhone } from '@/lib/utils/validation'
import type { ActionResult } from '@/types/actions'

export interface LoginResult {
  success: boolean
  error?: string
}

export async function login(email: string, password: string): Promise<LoginResult> {
  const normalizedEmail = email.toLowerCase().trim()
  if (isRateLimited('login', normalizedEmail, 5, 15 * 60 * 1000)) {
    return { success: false, error: 'Too many login attempts. Please try again later.' }
  }

  const supabase = await createSupabaseServerClient()

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (error) {
    // Don't log auth errors to Sentry (security/privacy)
    return { success: false, error: error.message }
  }

  if (!data.user) {
    return { success: false, error: 'Login failed' }
  }

  // Verify user is an admin
  const { data: admin } = await supabase.from('admins').select('id').eq('id', data.user.id).single()

  if (!admin) {
    await supabase.auth.signOut()
    return { success: false, error: 'You do not have admin access' }
  }

  return { success: true }
}

export async function logout(): Promise<void> {
  const supabase = await createSupabaseServerClient()
  await supabase.auth.signOut()
  redirect('/admin/login')
}

export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<ActionResult> {
  if (!newPassword || newPassword.length < 8) {
    return { success: false, error: 'New password must be at least 8 characters' }
  }

  const supabase = await createSupabaseServerClient()

  // Get current user
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user?.email) {
    return { success: false, error: 'Not authenticated' }
  }

  // Verify current password by re-authenticating
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  })

  if (signInError) {
    return { success: false, error: 'Current password is incorrect' }
  }

  // Update to new password
  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  })

  if (updateError) {
    return handleSupabaseError(
      updateError,
      { operation: 'changePassword', skipSentry: true }, // Don't log password errors
      'Failed to update password'
    )
  }

  return createActionResult()
}

export async function updateProfile(
  name: string,
  phone: string | null,
  chapterId: string | null
): Promise<ActionResult> {
  if (!name || name.trim().length === 0) {
    return { success: false, error: 'Name is required' }
  }

  let normalizedPhone: string | null = null
  if (phone && phone.trim()) {
    const phoneResult = normalizePhone(phone)
    if (!phoneResult.valid) {
      return { success: false, error: 'Please enter a valid phone number' }
    }
    normalizedPhone = phoneResult.formatted
  }

  const supabase = await createSupabaseServerClient()

  // Get current user
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return { success: false, error: 'Not authenticated' }
  }

  // The only UPDATE policy on admins requires super_admin, so an update through
  // the caller's session is silently filtered to zero rows for every other
  // role. The caller is identified above; write their own row, and only theirs,
  // with the service role.
  const admin = getSupabaseAdmin()
  const { data: current, error: lookupError } = await admin
    .from('admins')
    .select('id, role, chapter_id')
    .eq('id', user.id)
    .maybeSingle()

  if (lookupError) {
    return handleSupabaseError(
      lookupError,
      { operation: 'updateProfile' },
      'Failed to update profile'
    )
  }
  if (!current) {
    return { success: false, error: 'Not authorized' }
  }

  // For a chapter admin the chapter is an access boundary (publishSeasonDrafts
  // refuses other chapters) that a super admin sets on the users page, so it is
  // not theirs to change here. For other roles it is only a default filter.
  const nextChapterId = current.role === 'chapter_admin' ? current.chapter_id : chapterId || null

  const { data: updated, error } = await admin
    .from('admins')
    .update({
      name: name.trim(),
      phone: normalizedPhone,
      chapter_id: nextChapterId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id)
    .select('id')

  if (error) {
    return handleSupabaseError(error, { operation: 'updateProfile' }, 'Failed to update profile')
  }
  if (!updated || updated.length !== 1) {
    return { success: false, error: 'Failed to update profile' }
  }

  return createActionResult()
}
