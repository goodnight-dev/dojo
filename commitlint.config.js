// commitlint's level for a rule whose failure stops the commit; 1 only warns.
const ERROR = 2;

// The longest header that git and GitHub show on one line.
const HEADER_MAX_LENGTH = 72;

// Dependabot writes its own commit messages, which reference no issue. Its
// commits are exempt only when both the header and the sign-off that ends the
// message are Dependabot's, so a dependency commit that a person writes still
// needs its trailer.
const DEPENDABOT_HEADER = /^chore\(deps(?:-dev)?\): /v;
const DEPENDABOT_SIGN_OFF =
  'Signed-off-by: dependabot[bot] <support@github.com>';

/**
 * Whether `message` is a commit that Dependabot wrote.
 *
 * @param {string} message
 */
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
    // config-conventional ships these two as warnings, which let a commit
    // through. Each is an error here, as every lint rule in the repository is.
    'body-leading-blank': [ERROR, 'always'],
    'footer-leading-blank': [ERROR, 'always'],
    // config-conventional allows a header of up to 100 characters.
    'header-max-length': [ERROR, 'always', HEADER_MAX_LENGTH],
    // Every commit references the issue it belongs to.
    'references-empty': [ERROR, 'never'],
    // The reference is a trailer at the end of the message, spelled
    // `refs: #<issue>` in lowercase, so `Refs: #50`, or an issue number that
    // appears only in the body, fails.
    'trailer-exists': [ERROR, 'always', 'refs: #'],
  },
};
