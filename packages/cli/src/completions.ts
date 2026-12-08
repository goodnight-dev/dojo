export const COMPLETION_SHELLS = ['zsh', 'bash'] as const;

/* eslint-disable no-template-curly-in-string -- In this script ${...} is zsh
   parameter expansion, not a JavaScript placeholder. */
const ZSH = [
  '# dojo completion for zsh; load with: eval "$(dojo completions zsh)"',
  '_dojo() {',
  '  local -a ids',
  '  case "${words[2]}" in',
  '    grade|show|validate|new|promote)',
  '      if [[ "${words[CURRENT]}" != -* ]]; then',
  '        ids=(${(f)"$(dojo list --ids 2>/dev/null)"})',
  '        compadd -a ids',
  '      fi',
  '      ;;',
  '  esac',
  '}',
  'compdef _dojo dojo',
  '',
].join('\n');
/* eslint-enable no-template-curly-in-string -- The zsh script ends here. */

/* eslint-disable no-template-curly-in-string -- In this script ${...} is bash
   parameter expansion, not a JavaScript placeholder. */
const BASH = [
  '# dojo completion for bash; load with: eval "$(dojo completions bash)"',
  '_dojo() {',
  '  local cur="${COMP_WORDS[COMP_CWORD]}"',
  '  case "${COMP_WORDS[1]}" in',
  '    grade|show|validate|new|promote)',
  '      if [[ "$cur" != -* ]]; then',
  '        local ids',
  '        ids="$(dojo list --ids 2>/dev/null)"',
  '        COMPREPLY=($(compgen -W "$ids" -- "$cur"))',
  '      fi',
  '      ;;',
  '  esac',
  '}',
  'complete -F _dojo dojo',
  '',
].join('\n');
/* eslint-enable no-template-curly-in-string -- The bash script ends here. */

/** The completion script for `shell`, or undefined if it is unsupported. */
export function completionScript(shell: string): string | undefined {
  if (shell === 'zsh') {
    return ZSH;
  }
  if (shell === 'bash') {
    return BASH;
  }
  return undefined;
}
