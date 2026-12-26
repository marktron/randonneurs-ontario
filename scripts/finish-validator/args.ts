/**
 * Tiny argument reader shared by the finish-validator scripts. Accepts both
 * `--name value` and `--name=value`, like the other scripts in this folder
 * accept `--limit=20`.
 */
const argv = process.argv.slice(2)

/** Value of `--name value` or `--name=value`; undefined when the flag is absent. */
export function argValue(name: string): string | undefined {
  const flag = `--${name}`
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag) {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) fail(`${flag} needs a value`)
      return next
    }
    if (argv[i].startsWith(`${flag}=`)) return argv[i].slice(flag.length + 1)
  }
  return undefined
}

/** True when `--name` is present (or `--name=true`); `--no-name` and `--name=false` turn it off. */
export function argFlag(name: string, fallback = false): boolean {
  let value = fallback
  for (const a of argv) {
    if (a === `--${name}` || a === `--${name}=true`) value = true
    if (a === `--no-${name}` || a === `--${name}=false`) value = false
  }
  return value
}

export function fail(message: string): never {
  console.error(message)
  process.exit(2)
}
