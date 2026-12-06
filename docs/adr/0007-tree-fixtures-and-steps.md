# 0007. Tree fixtures and multi-step cases

- Status: Accepted
- Date: 2026-12-05

## Context

A `stdio` case runs the solution once, in a new empty directory, with
at most one input file, and the grader judges only what the solution
prints and how it exits
([0002](0002-one-grading-harness-for-many-languages.md),
[0006](0006-per-case-grading-options.md)). That rules out much of what
command-line tools are for:

- Listing a directory, finding files by name, size, or age, and
  reporting on a tree all need a tree to walk.
- Renaming, moving, copying, and deleting files are judged by the
  files left behind, not by what the tool prints.
- A tool that keeps state between runs, such as an undo log or a
  cache, has to run more than once in the same place.
- A server that serves or stores files needs files in its working
  directory ([0005](0005-http-kata-kind.md)).

Git cannot hold everything a tree needs. It stores no empty
directories and no modification times, and keeps only the executable
bit of a file's mode. A symbolic link committed to the repository can
dangle or loop for any tool that walks the repository, and a checkout
without symlink support turns it into a text file. The repository's
`.gitignore` also keeps names such as `dist/` and `local/` out of any
committed tree.

## Decision

We will let a case start from a tree of files, check the tree a
solution leaves behind, and run the solution more than once:

- **`tree`** names a directory under `fixtures/`, or is an inline
  manifest (below). The grader copies the tree into the case's working
  directory before the run. A `stdio` spec can set a `tree` for every
  case, and a case can replace it. An `http` spec's `tree` becomes the
  server's working directory.
- **A manifest** maps relative paths to entries. A string is a file's
  text. An object can give a file's `contents`, a symbolic link's
  `symlink` target, a `mode` (three octal digits), and an `mtime` (a
  UTC time such as `2024-03-01T12:00:00Z`). A path that ends in `/` is
  a directory. A fixture directory's manifest sits beside it, as
  `fixtures/<dir>.meta.json`, and adds what git cannot hold: empty
  directories, links, names the repository ignores, and the mode or
  time of a file already in the directory. An inline manifest is the
  whole tree.
- **Symbolic links are declared, never committed.** A fixture
  directory that holds a link is invalid. A link's target is relative
  and stays inside the tree, but it may dangle or loop, which is what
  a kata about links needs.
- **The grader normalizes every tree it copies.** Files get mode
  `644`, directories `755`, and every path a modification time of
  2000-01-01T00:00:00Z, unless the manifest says otherwise. A tree is
  then the same on every machine, whatever the checkout, the umask, or
  the date.
- **`expectTree`** compares the working directory after the run with a
  tree given in the same way: the same paths, the same type at each
  path, the same bytes in each file, and the same target for each
  link. A mode or a time is compared only where the expected tree's
  manifest declares one. `ignore` lists glob patterns of paths to
  leave out on both sides, with everything below them: `*` and `?`
  match within a path segment, `**` matches any number of segments,
  and both match names that start with a dot. An `http` case can check
  the server's tree in the same way after its response.
- **A tree mismatch lists paths**, grouped as missing, extra, and
  changed, and says what changed: the type, the first byte that
  differs, a link's target, a mode, or a time. A directory that is
  missing or extra is listed once, without the paths inside it, and
  the list stops after ten paths.
- **`steps`** runs a case more than once in the same directory. Each
  step has its own arguments, input, environment, and expectations,
  `expectTree` among them. The case fails at its first failing step.
- **`mode` becomes optional.** A spec needs one only when a case or
  step has an `input`. A tree kata passes its paths in `args`.

## Consequences

Katas can now grade tools that list, find, rename, copy, sync, and
clean up files, tools that keep state between runs, and servers that
serve or store files. Trees stay reviewable: a fixture directory is
plain files in the repository, and its manifest is a short JSON file
beside it.

Every case gets a fresh copy of its tree, so a destructive solution
can damage only its own temporary directory. Solutions still run as
the person grading, so katas pass relative paths and never absolute
ones.

Normalizing makes the starting tree deterministic, but a file a
solution creates takes its mode from the grader's umask. An expected
tree therefore declares a mode only for a file whose mode the solution
copies or sets. Directory listing order also differs between
filesystems, so a solution that forgets to sort can pass on one
machine and fail on another; katas ask for sorted output.

Comparing trees reads every file a solution leaves behind. That is
cheap for kata-sized trees and not meant for large ones. Fixture trees
are data, so Prettier skips `katas/**/fixtures/`, and a tree avoids
source files that the repository's linters would check.

## Alternatives considered

- **Committing links and metadata to git**: hooks or attributes could
  restore modification times on checkout, but every clone would have
  to run them, and committed links still break tools that walk the
  repository.
- **An archive per tree**: a tarball keeps metadata in one file, but
  it hides the tree from review, and a zero-dependency grader would
  need its own tar reader.
- **Manifests inside `acceptance.json`**: one file per kata, but a
  tree used both as input and as expected output would repeat its
  metadata, and the spec would grow with every tree.
- **Keeping the copy's own metadata**: the copy time and the checkout
  mode would leak into any kata about sizes, times, or permissions.
- **Comparing every mode and time in an expected tree**: solutions
  would fail for umask and clock differences they cannot control.
- **A new kind for tree katas**: a tree changes what a case starts
  from and what it checks, not how a solution starts.
