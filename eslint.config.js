import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import prettier from 'eslint-config-prettier';
import functional from 'eslint-plugin-functional';
import perfectionist from 'eslint-plugin-perfectionist';
import regexp from 'eslint-plugin-regexp';
import unicorn from 'eslint-plugin-unicorn';
import tseslint from 'typescript-eslint';

/** @import { Linter } from 'eslint' */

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

// The names @typescript-eslint/naming-convention allows: camelCase by default,
// and PascalCase for types. A module-level const may also be UPPER_CASE, the
// form of the named numbers that no-magic-numbers asks for, or PascalCase, and
// a default or namespace import may also be PascalCase. An object key or a
// type property may also be UPPER_CASE or snake_case, as a data format names
// its fields, and a name that needs quotes is left as it is. A parameter kept
// only for its position starts with `_`.
const NAMING_CONVENTION = [
  { format: ['camelCase'], selector: 'default' },
  { format: ['PascalCase'], selector: 'typeLike' },
  { format: ['camelCase', 'PascalCase'], selector: 'import' },
  {
    format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
    modifiers: ['const', 'global'],
    selector: 'variable',
  },
  { format: ['camelCase'], leadingUnderscore: 'allow', selector: 'parameter' },
  {
    format: ['camelCase', 'snake_case', 'UPPER_CASE'],
    selector: ['objectLiteralProperty', 'typeProperty'],
  },
  {
    // eslint-disable-next-line unicorn/no-null -- `null` skips the case check.
    format: null,
    modifiers: ['requiresQuotes'],
    selector: ['objectLiteralMethod', 'objectLiteralProperty', 'typeProperty'],
  },
];

// unicorn's and regexp's `all` configs turn on every rule in both plugins, so
// a rule that a new release adds arrives with the upgrade. The rules in the
// three groups below stay off, each group for the reason above it.

// Rules that report code still to be fixed. Each comes on once its findings
// are fixed.
/** @type {Linter.RulesRecord} */
const ALL_RULES_TO_FIX_FIRST = {
  'unicorn/custom-error-definition': 'off',
  'unicorn/no-unreadable-new-expression': 'off',
  'unicorn/try-complexity': 'off',
};

// Rules that ask for an API that Node 24, the oldest release the engines
// field allows, or TypeScript's lib (ES2023 here) lacks. Each comes on once
// both have it.
/** @type {Linter.RulesRecord} */
const ALL_RULES_AHEAD_OF_THE_PLATFORM = {
  // `using` declarations: in Node 24; the lib needs esnext.disposable.
  'unicorn/prefer-dispose': 'off',
  // Error.isError: in Node 24; the lib needs esnext.error.
  'unicorn/prefer-error-is-error': 'off',
  // Iterator.concat: not in Node 24, and no TypeScript lib declares it.
  'unicorn/prefer-iterator-concat': 'off',
  // RegExp.escape: in Node 24; the lib needs ES2025.
  'unicorn/prefer-regexp-escape': 'off',
  // Temporal: not in Node 24; the lib needs esnext.temporal.
  'unicorn/prefer-temporal': 'off',
  // Uint8Array's base64 and hex methods: not in Node 24; the lib needs
  // esnext.typedarrays.
  'unicorn/prefer-uint8array-base64': 'off',
  'unicorn/prefer-uint8array-hex': 'off',
};

// Rules that repeat another rule, or work against the layout or the names
// used here.
/** @type {Linter.RulesRecord} */
const ALL_RULES_NOT_WANTED = {
  // Both repeat the core require-unicode-regexp, which requires the v flag,
  // so each would report the same regular expression a second time.
  'regexp/require-unicode-regexp': 'off',
  'regexp/require-unicode-sets-regexp': 'off',
  // It follows Prettier's line breaks, so a reformat can change its result.
  'unicorn/consistent-arrow-return-style': 'off',
  // It puts private fields and methods before public ones, and static methods
  // before the constructor; perfectionist/sort-classes, which runs here, puts
  // them the other way round, so a class with such members cannot pass both.
  'unicorn/consistent-class-member-order': 'off',
  // Its default pattern matches any name. Names need a naming rule, not one
  // pattern for every identifier.
  'unicorn/id-match': 'off',
  // A package's entry point re-exports its modules by design.
  'unicorn/no-barrel-files': 'off',
  // Names such as newValue and className are idiomatic.
  'unicorn/no-keyword-prefix': 'off',
  // Comments here wrap by hand at the line length, which it reports.
  'unicorn/no-manually-wrapped-comments': 'off',
};

// Every rule of @vitest/eslint-plugin that is not deprecated, at error, read
// from the plugin itself, so that a rule an upgrade adds comes on with it, as
// with unicorn's and regexp's `all`. The block for test files turns off by
// name the ones that do not fit, each with its reason.
const VITEST_RULES = Object.fromEntries(
  Object.entries(vitest.rules)
    .filter(([, rule]) => !rule.meta?.deprecated)
    .map(([name]) => [`vitest/${name}`, 'error']),
);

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
      regexp.configs.all,
      unicorn.configs.all,
    ],
    files: ['**/*.{ts,js,mjs,cjs}'],
    rules: {
      ...ALL_RULES_TO_FIX_FIRST,
      ...ALL_RULES_AHEAD_OF_THE_PLATFORM,
      ...ALL_RULES_NOT_WANTED,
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
      // A function takes at most three parameters. One that needs more takes
      // an object, which counts as one, so that each call names what it passes.
      'max-params': ['error', { max: 3 }],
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
      // A type is imported in a statement of its own, `import type { ... }`,
      // never named inside the braces of a value import. No other rule here
      // reports `import { type Stats, statSync }`: consistent-type-imports
      // accepts it, though its own fix writes a separate statement.
      'no-restricted-syntax': [
        'error',
        {
          message:
            'Import types in a statement of their own: import type { ... }.',
          selector:
            'ImportDeclaration[importKind!="type"] > ImportSpecifier[importKind="type"]',
        },
      ],
      'no-return-assign': ['error', 'always'],
      'no-script-url': 'error',
      'no-self-compare': 'error',
      'no-sequences': 'error',
      // Hoisted declarations count, as in typescript-eslint's version below.
      'no-shadow': ['error', { hoist: 'all' }],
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
      // It would fail even TODO(#123), which unicorn/expiring-todo-comments
      // allows, since it names its issue.
      'no-warning-comments': 'off',
      'object-shorthand': 'error',
      'operator-assignment': 'error',
      // Imports in one order, natural and ignoring case, with a blank line
      // between groups: side effects, in the order written, which is the
      // order they run in; packages, Node's built-ins among them; internal
      // paths (`@/`, `#`); parents; then siblings and the index. The preset
      // gives type imports groups of their own, away from the values. Here a
      // type import stays in its module's group, right before the import of
      // that module's values, so a module's imports read together.
      'perfectionist/sort-imports': [
        'error',
        {
          fallbackSort: { type: 'type-import-first' },
          groups: [
            ['side-effect', 'side-effect-style'],
            ['builtin', 'external'],
            'internal',
            'parent',
            ['sibling', 'index'],
            'ts-equals-import',
            'unknown',
          ],
          order: 'asc',
          type: 'natural',
        },
      ],
      'prefer-arrow-callback': 'error',
      'prefer-exponentiation-operator': 'error',
      'prefer-numeric-literals': 'error',
      'prefer-object-has-own': 'error',
      'prefer-object-spread': 'error',
      'prefer-regex-literals': ['error', { disallowRedundantWrapping: true }],
      'prefer-template': 'error',
      radix: 'error',
      // regexp's configs ship six rules as warnings, each set to error here:
      // confusing-quantifier, no-empty-alternative, no-lazy-ends,
      // no-potentially-useless-backreference, no-useless-flag, and
      // optimal-lookaround-quantifier.
      'regexp/confusing-quantifier': 'error',
      // An escaped character takes one form, \u{A9}, in strings and regular
      // expressions alike, as unicorn/prefer-unicode-code-point-escapes asks.
      // This rule's default asks for \xA9 instead, and --fix would trade one
      // form for the other without settling.
      'regexp/hexadecimal-escape': ['error', 'never'],
      // Escapes take uppercase hexadecimal digits, as unicorn/escape-case asks.
      // This rule also checks a pattern passed to new RegExp as a string,
      // where unicorn sees no escape.
      'regexp/letter-case': [
        'error',
        { hexadecimalEscape: 'uppercase', unicodeEscape: 'uppercase' },
      ],
      'regexp/no-empty-alternative': 'error',
      'regexp/no-lazy-ends': 'error',
      'regexp/no-potentially-useless-backreference': 'error',
      'regexp/no-useless-flag': 'error',
      'regexp/optimal-lookaround-quantifier': 'error',
      // Every regular expression takes the v flag, the stricter successor to
      // u. TypeScript accepts it only from target ES2024, which
      // tsconfig.base.json sets.
      'require-unicode-regexp': ['error', { requireFlag: 'v' }],
      'symbol-description': 'error',
      'unicode-bom': 'error',
      // In a comment, a name that means code goes in backticks, which this rule
      // skips, and any other name takes its proper form, such as HTTP or JSON.
      // The one exception is git, the command, which stays as it is.
      'unicorn/comment-content': [
        'error',
        { replacements: { '\\bgit\\b': false } },
      ],
      // A TODO names its issue, as in TODO(#123), and a bare one fails.
      'unicorn/expiring-todo-comments': [
        'error',
        { allowWarningComments: false, ignore: [String.raw`\(#\d+\)`] },
      ],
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
      // No type assertion but `as const`: a type comes from an annotation, a
      // check with `satisfies`, or a type guard, which TypeScript can verify.
      '@typescript-eslint/consistent-type-assertions': [
        'error',
        { assertionStyle: 'never' },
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
      // The cap on parameters above, where a `this: void` parameter does not
      // count.
      '@typescript-eslint/max-params': ['error', { max: 3 }],
      '@typescript-eslint/method-signature-style': 'error',
      '@typescript-eslint/naming-convention': ['error', ...NAMING_CONVENTION],
      // A value of unknown type too: String() of a thrown object that is not
      // an Error prints [object Object]. errorMessage turns a caught value
      // into its message.
      '@typescript-eslint/no-base-to-string': ['error', { checkUnknown: true }],
      // A promise left unawaited is named, with its reason, in
      // allowForKnownSafeCalls or allowForKnownSafePromises, where a `void`
      // before it would carry none. None is left unawaited today.
      '@typescript-eslint/no-floating-promises': [
        'error',
        { checkThenables: true, ignoreVoid: false },
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/no-magic-numbers': [
        'error',
        { enforceConst: true, ignore: [-1, 0, 1] },
      ],
      // Hoisted declarations count, so a name an inner block declares before
      // the outer scope declares it again is reported, and so is a type that
      // shares a value's name. Names inside a function type bind nothing at
      // run time and stay allowed.
      '@typescript-eslint/no-shadow': [
        'error',
        { hoist: 'all', ignoreTypeValueShadow: false },
      ],
      // `flag === true` is reported when flag may be undefined too. Write
      // `flag ?? false`, which strict-boolean-expressions accepts as well.
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': [
        'error',
        {
          allowComparingNullableBooleansToFalse: false,
          allowComparingNullableBooleansToTrue: false,
        },
      ],
      // A type guard called on a value that already has its type checks
      // nothing.
      '@typescript-eslint/no-unnecessary-condition': [
        'error',
        { checkTypePredicates: true },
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
      // A function does not change what it is given, checked all the way down.
      // A list it adds to takes a type that offers only that, as ErrorList
      // offers `push`. A type a library infers for a callback's parameter is
      // not ours to change, and the types allowed below have no read-only
      // form: a Buffer is a mutable view of bytes, a child process and a stream
      // change as they run, Stats and a Date carry methods that read or set
      // their fields, and a fetch Response is read by consuming its body.
      '@typescript-eslint/prefer-readonly-parameter-types': [
        'error',
        {
          allow: [
            { from: 'lib', name: 'Date' },
            { from: 'package', name: 'Buffer', package: 'buffer' },
            {
              from: 'package',
              name: 'ChildProcessWithoutNullStreams',
              package: 'node:child_process',
            },
            // NodeJS.ReadableStream, declared by @types/node.
            { from: 'package', name: 'ReadableStream', package: 'node' },
            { from: 'package', name: 'Response', package: 'undici-types' },
            { from: 'package', name: 'Stats', package: 'node:fs' },
            { from: 'package', name: 'Writable', package: 'node:stream' },
          ],
          ignoreInferredTypes: true,
        },
      ],
      // A function that returns a promise is async, so it cannot throw before
      // it returns: every failure is a rejection.
      '@typescript-eslint/promise-function-async': 'error',
      // unicorn/require-array-sort-compare checks the same calls, sort and
      // toSorted, on arrays of every element type.
      '@typescript-eslint/require-array-sort-compare': 'off',
      // A returned promise is awaited, which keeps the calling function in the
      // stack trace of an error from the awaited call, and keeps a
      // surrounding try in force.
      '@typescript-eslint/return-await': ['error', 'always'],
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
      'max-params': 'off',
      'no-magic-numbers': 'off',
      'no-shadow': 'off',
    },
  },
  // A declared type is read-only all the way down: at `ReadonlyDeep`, what a
  // property holds is read-only too, an array a `readonly` array and a map a
  // `Readonly<ReadonlyMap>`. The plugin's default, `Immutable`, would also ask
  // it of methods, which even TypeScript's `ReadonlyMap` meets only inside
  // `Readonly<...>`. A type that holds a Buffer, which has no read-only form,
  // says so in a one-line directive at its declaration.
  {
    files: ['**/*.ts'],
    plugins: { functional },
    rules: {
      'functional/type-declaration-immutability': [
        'error',
        {
          rules: [
            {
              comparator: 'AtLeast',
              identifiers: '.+',
              immutability: 'ReadonlyDeep',
            },
          ],
        },
      ],
    },
  },
  // Every Vitest rule but those turned off below. Of two rules that contradict
  // each other, the one the tests follow stays on.
  {
    files: ['**/*.{test,spec}.{ts,js,mjs,cjs}', '**/*.test-d.ts'],
    plugins: { vitest },
    rules: {
      ...VITEST_RULES,
      // It checks nothing without an option. The tests write `it.each`, so
      // `.for` fails.
      'vitest/consistent-each-for': [
        'error',
        { describe: 'each', it: 'each', suite: 'each', test: 'each' },
      ],
      'vitest/consistent-test-it': [
        'error',
        { fn: 'it', withinDescribe: 'it' },
      ],
      'vitest/expect-expect': [
        'error',
        { assertFunctionNames: ['assert', 'expect', 'expectTypeOf'] },
      ],
      // A count limit.
      'vitest/max-expects': 'off',
      // The commit hook's `eslint --fix` fails on a `.only` rather than
      // deleting it.
      'vitest/no-focused-tests': ['error', { fixable: false }],
      // The tests set up and clean up in hooks, and require-hook stays on.
      'vitest/no-hooks': 'off',
      // prefer-importing-vitest-globals stays on: the tests import what they
      // use.
      'vitest/no-importing-vitest-globals': 'off',
      // They check nothing without a list.
      'vitest/no-restricted-matchers': 'off',
      'vitest/no-restricted-vi-methods': 'off',
      // Style that rewrites tests without catching a wrong assertion.
      'vitest/padding-around-all': 'off',
      'vitest/padding-around-expect-groups': 'off',
      // The tests write `toHaveBeenCalledTimes(1)`, and prefer-called-times
      // stays on.
      'vitest/prefer-called-once': 'off',
      // Style that rewrites tests without catching a wrong assertion.
      'vitest/prefer-describe-function-title': 'off',
      // It asks each test for what the Vitest config sets once, with
      // `expect.requireAssertions`.
      'vitest/prefer-expect-assertions': 'off',
      // prefer-strict-boolean-matchers is stricter.
      'vitest/prefer-to-be-falsy': 'off',
      'vitest/prefer-to-be-truthy': 'off',
      // It asks each test for the timeout the Vitest config sets once.
      'vitest/require-test-timeout': 'off',
      // Style that rewrites tests without catching a wrong assertion.
      'vitest/require-top-level-describe': 'off',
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
  // eslint-config-prettier turns off Vitest's eight padding rules too. These
  // six ask only for a blank line between two statements, around a describe, a
  // test, or a hook, which Prettier leaves as it is, so they go back on. The
  // other two stay off for the reason given with them above.
  {
    files: ['**/*.{test,spec}.{ts,js,mjs,cjs}', '**/*.test-d.ts'],
    rules: {
      'vitest/padding-around-after-all-blocks': 'error',
      'vitest/padding-around-after-each-blocks': 'error',
      'vitest/padding-around-before-all-blocks': 'error',
      'vitest/padding-around-before-each-blocks': 'error',
      'vitest/padding-around-describe-blocks': 'error',
      'vitest/padding-around-test-blocks': 'error',
    },
  },
);
