#!/bin/bash
# PostToolUse hook: typecheck after a TypeScript edit.
# Claude only sees hook output when it goes to stderr with exit code 2.
file=$(jq -r '.tool_input.file_path // empty')
case "$file" in
  "$CLAUDE_PROJECT_DIR"/*.ts | "$CLAUDE_PROJECT_DIR"/*.tsx) ;;
  *) exit 0 ;;
esac

cd "$CLAUDE_PROJECT_DIR" || exit 0
output=$(npx tsc --noEmit 2>&1) && exit 0

echo "Typecheck failed (expected if you are partway through a multi-file change):" >&2
echo "$output" | head -20 >&2
exit 2
