import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import prettier from 'eslint-config-prettier';
import perfectionist from 'eslint-plugin-perfectionist';
import regexp from 'eslint-plugin-regexp';
import unicorn from 'eslint-plugin-unicorn';
import tseslint from 'typescript-eslint';

// The options of no-unused-vars, the core rule for JavaScript and
// typescript-eslint's for TypeScript. Every argument and caught error counts.
// Only a name that starts with `_` may go unused, and such a name is reported
// once it is used.
const UNUSED_VARIABLES = {
  args: 'all',
  argsIgnorePattern: '^_',
  caughtErrors: 'all',
  caughtErrorsIgnorePattern: '^_',
  destructuredArrayIgnorePattern: '^_',
  ignoreRestSiblings: false,
  reportUsedIgnorePattern: true,
  varsIgnorePattern: '^_',
};

// Every rule is an error: a rule that a preset ships as a warning is set to
// error by name.
export default tseslint.config(
  // Local directories, not repository content: .claude/ holds tool state,
  // including git worktrees that are full checkouts of this repository;
  // .planning/ holds planning notes; .tmp/ holds temporary output. mat/ is
  // local too but not ignored, so `dojo lint` and an editor's ESLint hold
  // its attempts to this config. The lint script, which CI and the pre-push
  // hook run, skips it with --ignore-pattern: a CI checkout has no attempts,
  // and one in progress should not block a push.
  { ignores: ['**/dist/**', 'coverage/**', '.claude/', '.planning/', '.tmp/'] },
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
  },
  comments.recommended,
  {
    rules: {
      '@eslint-community/eslint-comments/require-description': 'error',
    },
  },
  {
    extends: [
      js.configs.recommended,
      perfectionist.configs['recommended-natural'],
      regexp.configs.recommended,
      unicorn.configs.recommended,
    ],
    files: ['**/*.{ts,js,mjs,cjs}'],
    rules: {
      'accessor-pairs': ['error', { enforceForTSTypes: true }],
      'array-callback-return': ['error', { checkForEach: true }],
      // Cyclomatic complexity of at most 10, the cap in every language here.
      // A rule may be broken at one site only, a line or a function, never a
      // file or the whole repository, and the directive says why after
      // ` -- `. Performance is a reason; such a directive cites the benchmark.
      complexity: ['error', { max: 10, variant: 'classic' }],
      'consistent-return': 'error',
      'default-case-last': 'error',
      'default-param-last': 'error',
      eqeqeq: ['error', 'always'],
      'grouped-accessor-pairs': [
        'error',
        'getBeforeSet',
        { enforceForTSTypes: true },
      ],
      'guard-for-in': 'error',
      // unicorn/logical-assignment-operators replaces this core rule.
      'logical-assignment-operators': 'off',
      'max-classes-per-file': ['error', { max: 1 }],
      // Blocks nest at most three deep, and callbacks at most four, counting a
      // callback passed to a constructor such as `new Promise`.
      'max-depth': ['error', { max: 3 }],
      'max-nested-callbacks': [
        'error',
        { checkConstructorCallCallbacks: true, max: 4 },
      ],
      'no-alert': 'error',
      'no-await-in-loop': 'error',
      'no-caller': 'error',
      'no-console': 'error',
      'no-constructor-return': 'error',
      // A module is imported once, apart from an `import type` of it.
      'no-duplicate-imports': [
        'error',
        { allowSeparateTypeImports: true, includeExports: true },
      ],
      'no-else-return': ['error', { allowElseIf: false }],
      'no-eval': 'error',
      'no-extend-native': 'error',
      'no-extra-bind': 'error',
      'no-implicit-coercion': 'error',
      'no-iterator': 'error',
      'no-labels': 'error',
      'no-lone-blocks': 'error',
      'no-lonely-if': 'error',
      'no-loop-func': 'error',
      // A number gets a name: a const, or the key of an object literal.
      'no-magic-numbers': ['error', { enforceConst: true, ignore: [-1, 0, 1] }],
      'no-multi-assign': 'error',
      'no-multi-str': 'error',
      // unicorn's preset turns this off for its own rule, which
      // eslint-config-prettier turns off; the core rule stays on.
      'no-nested-ternary': 'error',
      'no-new': 'error',
      'no-new-wrappers': 'error',
      'no-object-constructor': 'error',
      'no-octal-escape': 'error',
      'no-param-reassign': ['error', { props: true }],
      'no-promise-executor-return': 'error',
      'no-proto': 'error',
      'no-return-assign': ['error', 'always'],
      'no-script-url': 'error',
      'no-self-compare': 'error',
      'no-sequences': 'error',
      'no-shadow': 'error',
      'no-template-curly-in-string': 'error',
      'no-undef-init': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-unneeded-ternary': ['error', { defaultAssignment: false }],
      'no-unreachable-loop': 'error',
      'no-unused-vars': ['error', UNUSED_VARIABLES],
      'no-useless-call': 'error',
      'no-useless-computed-key': 'error',
      'no-useless-concat': 'error',
      'no-useless-rename': 'error',
      'no-useless-return': 'error',
      'object-shorthand': 'error',
      'operator-assignment': 'error',
      'prefer-arrow-callback': 'error',
      'prefer-exponentiation-operator': 'error',
      'prefer-numeric-literals': 'error',
      'prefer-object-has-own': 'error',
      'prefer-object-spread': 'error',
      'prefer-regex-literals': ['error', { disallowRedundantWrapping: true }],
      'prefer-template': 'error',
      radix: 'error',
      // The recommended preset ships these six as warnings.
      'regexp/confusing-quantifier': 'error',
      'regexp/no-empty-alternative': 'error',
      'regexp/no-lazy-ends': 'error',
      'regexp/no-potentially-useless-backreference': 'error',
      'regexp/no-useless-flag': 'error',
      'regexp/optimal-lookaround-quantifier': 'error',
      'require-unicode-regexp': 'error',
      'symbol-description': 'error',
      'unicode-bom': 'error',
      'unicorn/logical-assignment-operators': [
        'error',
        'always',
        { enforceForIfStatements: true },
      ],
      // Doc comments keep TSDoc's form, with a ` * ` at the start of each
      // line of a multi-line comment.
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
      'unicorn/numeric-separators-style': [
        'error',
        {
          hexadecimal: { groupLength: 4 },
          number: { groupLength: 3, minimumDigits: 4 },
        },
      ],
      // A comment that fits on one line takes one line, `/** ... */`.
      'unicorn/single-line-block-comment-style': ['error', 'single-line'],
      yoda: 'error',
    },
  },
  {
    extends: [
      ...tseslint.configs.strictTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/class-methods-use-this': 'error',
      '@typescript-eslint/consistent-return': 'error',
      // No `as` on an object or array literal: annotate the variable, or check
      // the literal with `satisfies`.
      '@typescript-eslint/consistent-type-assertions': [
        'error',
        {
          arrayLiteralTypeAssertions: 'never',
          assertionStyle: 'as',
          objectLiteralTypeAssertions: 'never',
        },
      ],
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/default-param-last': 'error',
      // An exported function states its parameter and return types, with none
      // of the rule's exemptions.
      '@typescript-eslint/explicit-module-boundary-types': [
        'error',
        {
          allowDirectConstAssertionInArrowFunctions: false,
          allowHigherOrderFunctions: false,
          allowTypedFunctionExpressions: false,
        },
      ],
      '@typescript-eslint/method-signature-style': 'error',
      '@typescript-eslint/no-floating-promises': [
        'error',
        { checkThenables: true },
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/no-magic-numbers': [
        'error',
        { enforceConst: true, ignore: [-1, 0, 1] },
      ],
      '@typescript-eslint/no-shadow': 'error',
      // `flag === true` is reported when flag may be undefined too. Write
      // `flag ?? false`, which strict-boolean-expressions accepts as well.
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': [
        'error',
        {
          allowComparingNullableBooleansToFalse: false,
          allowComparingNullableBooleansToTrue: false,
        },
      ],
      '@typescript-eslint/no-unnecessary-qualifier': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': [
        'error',
        { checkLiteralConstAssertions: true },
      ],
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
      '@typescript-eslint/no-unused-vars': ['error', UNUSED_VARIABLES],
      '@typescript-eslint/no-useless-empty-export': 'error',
      // Only an Error is thrown, never a value typed any or unknown, though a
      // catch block may rethrow the error it caught.
      '@typescript-eslint/only-throw-error': [
        'error',
        { allowThrowingAny: false, allowThrowingUnknown: false },
      ],
      // In a condition too: `if (a || b)` where a may be null or undefined.
      '@typescript-eslint/prefer-nullish-coalescing': [
        'error',
        { ignoreConditionalTests: false },
      ],
      '@typescript-eslint/prefer-readonly': 'error',
      '@typescript-eslint/require-array-sort-compare': [
        'error',
        { ignoreStringArrays: false },
      ],
      '@typescript-eslint/strict-boolean-expressions': [
        'error',
        { allowNullableObject: false, allowNumber: false, allowString: false },
      ],
      '@typescript-eslint/strict-void-return': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        {
          allowDefaultCaseForExhaustiveSwitch: false,
          considerDefaultExhaustiveForUnions: false,
          requireDefaultForNonUnion: true,
        },
      ],
      // The typescript-eslint rules above extend these core rules.
      'consistent-return': 'off',
      'default-param-last': 'off',
      'no-magic-numbers': 'off',
      'no-shadow': 'off',
    },
  },
  {
    extends: [vitest.configs.recommended],
    files: ['**/*.{test,spec}.{ts,js,mjs,cjs}'],
    rules: {
      'vitest/consistent-test-it': [
        'error',
        { fn: 'it', withinDescribe: 'it' },
      ],
      'vitest/expect-expect': [
        'error',
        { assertFunctionNames: ['assert', 'expect', 'expectTypeOf'] },
      ],
      'vitest/no-disabled-tests': 'error',
      'vitest/no-focused-tests': 'error',
    },
  },
  prettier,
  // eslint-config-prettier turns these two off. curly's `all` form never
  // conflicts with Prettier, and unicorn/template-indent does not once it
  // leaves alone the templates Prettier formats: HTML, CSS, GraphQL, and
  // Markdown.
  {
    files: ['**/*.{ts,js,mjs,cjs}'],
    rules: {
      curly: ['error', 'all'],
      'unicorn/template-indent': [
        'error',
        {
          comments: ['indent'],
          functions: ['dedent', 'stripIndent'],
          selectors: [],
          tags: ['outdent', 'dedent', 'sql', 'styled'],
        },
      ],
    },
  },
);
