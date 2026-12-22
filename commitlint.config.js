// commitlint's level for a rule whose failure stops the commit; 1 only warns.
const ERROR = 2;

// Dependabot writes its own commit messages, which reference no issue. Its
// commits are exempt only when both the header and the sign-off that ends the
// message are Dependabot's, so a dependency commit that a person writes still
// needs its trailer.
const DEPENDABOT_HEADER = /^chore\(deps(?:-dev)?\): /v;
const DEPENDABOT_SIGN_OFF =
  'Signed-off-by: dependabot[bot] <support@github.com>';

/** Whether `message` is a commit that Dependabot wrote. */
function isDependabotCommit(message) {
  return (
    DEPENDABOT_HEADER.test(message) &&
    message.trimEnd().endsWith(DEPENDABOT_SIGN_OFF)
  );
}

export default {
  extends: ['@commitlint/config-conventional'],
  // commitlint's default ignores also skip merges, reverts, and fixups.
  ignores: [isDependabotCommit],
  rules: {
    // Every commit references the issue it belongs to.
    'references-empty': [ERROR, 'never'],
    // The reference is a trailer at the end of the message, spelled
    // `refs: #<issue>` in lowercase, so `Refs: #50`, or an issue number that
    // appears only in the body, fails.
    'trailer-exists': [ERROR, 'always', 'refs: #'],
  },
};
