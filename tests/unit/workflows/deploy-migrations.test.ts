import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

describe('deploy-migrations.yml', () => {
  const workflowPath = path.join(process.cwd(), '.github/workflows/deploy-migrations.yml')
  const workflowContent = fs.readFileSync(workflowPath, 'utf-8')

  it('triggers on push to main filtered to supabase/migrations/**', () => {
    // Assert the push trigger with branches and paths filters exist
    expect(workflowContent).toMatch(/on:\s+push:\s+branches:\s+\[main\]/)
    expect(workflowContent).toMatch(/paths:\s*\n\s*-\s*'supabase\/migrations\/\*\*'/)
  })

  it('triggers on workflow_dispatch', () => {
    expect(workflowContent).toMatch(/workflow_dispatch/)
  })

  it('concurrency group is deploy-migrations with cancel-in-progress: false', () => {
    // This is critical: cancel-in-progress: true would abort db push mid-migration,
    // unlike ci.yml which uses true for tests (which can be safely interrupted).
    expect(workflowContent).toMatch(/concurrency:\s+group:\s+deploy-migrations/)
    expect(workflowContent).toMatch(/cancel-in-progress:\s+false/)
  })

  it('supabase/setup-cli version pin matches package.json supabase devDependency', () => {
    const packageJsonPath = path.join(process.cwd(), 'package.json')
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'))
    const supabaseVersion = packageJson.devDependencies.supabase

    // Strip leading ^ or ~ to get the minimum version
    const minVersion = supabaseVersion.replace(/^[\^~]/, '')

    // Assert both workflows use this exact version. CLAUDE.md requires the
    // devDependency and the CI pins to move together; a package bump that
    // leaves either workflow behind runs a different CLI than `npx supabase`.
    const pin = new RegExp(`version:\\s+${minVersion.replace(/\./g, '\\.')}`)
    expect(workflowContent).toMatch(pin)
    const ciContent = fs.readFileSync(path.join(process.cwd(), '.github/workflows/ci.yml'), 'utf-8')
    expect(ciContent).toMatch(pin)
  })

  it('push step targets the remote project and confirms with --yes', () => {
    // CLI v3 pushes to the local stack unless --remote is passed, and refuses
    // to change a hosted project unattended without --yes.
    expect(workflowContent).toMatch(/supabase db push --yes --remote/)
  })

  it('every db push passes --remote', () => {
    const pushes = workflowContent.match(/^\s+run: supabase db push.*$/gm) ?? []
    expect(pushes.length).toBeGreaterThan(0)
    for (const push of pushes) expect(push).toMatch(/--remote/)
  })

  it('links before pushing, without the --password flag v3 ignores', () => {
    const link = workflowContent.indexOf('run: supabase link --project-ref')
    const push = workflowContent.indexOf('run: supabase db push')
    expect(link).toBeGreaterThan(-1)
    expect(push).toBeGreaterThan(link)
    // Comments may mention the flag; no command may pass it.
    const commands = workflowContent
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n')
    expect(commands).not.toMatch(/--password/)
  })

  it('permissions is exactly { contents: read }', () => {
    expect(workflowContent).toMatch(/permissions:\s+contents:\s+read/)
    // Ensure no other permissions are granted
    expect(workflowContent).not.toMatch(/permissions:[\s\S]*?[a-z-]+:\s+write/)
  })
})
