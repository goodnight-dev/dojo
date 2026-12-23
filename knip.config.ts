import type { KnipConfiguration } from 'knip';

const config: KnipConfiguration = {
  // Every issue type knip has, in its own order. Three are off by default:
  // import cycles and the two kinds of namespace member. `rules` can only turn
  // a type off, and `include` lists the types to report, so it names them all.
  include: [
    'files',
    'subpaths',
    'dependencies',
    'devDependencies',
    'optionalPeerDependencies',
    'unlisted',
    'binaries',
    'unresolved',
    'exports',
    'nsExports',
    'types',
    'nsTypes',
    'enumMembers',
    'namespaceMembers',
    'duplicates',
    'catalog',
    'catalogReferences',
    'cycles',
  ],
  // knip reports an import cycle at warn by default, which prints it and
  // leaves the run passing. At error, a cycle fails the run as every other
  // finding does.
  rules: { cycles: 'error' },
  // A hint about the configuration, such as an entry that matches nothing, or
  // about a tag, such as `@public` on an export that is used anyway, fails the
  // run as a finding does.
  treatConfigHintsAsErrors: true,
  treatTagHintsAsErrors: true,
  workspaces: {
    // The grader runs each solution's solution.ts, which nothing imports.
    'solutions/*/*/typescript': { entry: ['solution.ts'] },
  },
};

export default config;
