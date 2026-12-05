# 0006. Per-case grading options

- Status: Accepted
- Date: 2026-12-05

## Context

One harness grades every language
([0002](0002-one-grading-harness-for-many-languages.md)). A `stdio`
case runs the solution once and compares its standard output with a
golden file byte for byte; an `http` case compares a response the same
way ([0005](0005-http-kata-kind.md)). Every process inherits the
toolchain environment and runs under a fixed time limit.

That grades what a tool prints, but not how it is configured or how it
behaves at the edges, which the next chapters need:

- A tool that reads settings from environment variables cannot be
  graded while every case shares one environment, and a case that
  expects a default fails whenever the person grading happens to have
  the variable set.
- Help text is formatted differently by `argparse`, by `Getopt::Long`,
  and by hand (`util.parseArgs` writes none), so no golden file is
  fair to all three languages.
- Some JSON output differs in bytes between languages while meaning
  the same thing, most often in how numbers are written.
- A tight time limit is the only outside evidence that work ran in
  parallel, and one fixed limit cannot express it.
- The time zone leaks into anything that formats a date.
- Perl's kata-local CPAN modules go on `PERL5LIB` only for `http`
  attempts, and CI never installs a promoted Perl solution's modules,
  a step 0005 deferred.

## Decision

We will let an acceptance spec set options per case, and keep
byte-exact comparison as the default:

- **`env`** sets environment variables: a string sets one and `null`
  removes it. A spec may set `env` for all its cases, and a `stdio`
  case may add its own on top. The grader reserves `PORT` for an
  `http` server. Interpreters are found before a case's `env` applies,
  so a case may set `PATH` for the solution without hiding the
  interpreter.
- **`timeoutMs`** bounds one case: the whole run of a `stdio` case, or
  the request of an `http` case. The defaults stay 10 and 5 seconds,
  and no case may ask for more than 60.
- **`stdoutContains`** lists text that standard output must contain,
  as `stderr` already does for standard error. Both take one string or
  a list.
- **`compare: "json"`** parses the expected and the actual output and
  compares the values, so key order, whitespace, escapes, and how a
  number is written (`1` or `1.0`) do not matter. It applies to a
  `stdio` case's `expect` file and to an `http` case's expected body,
  and a kata opts in case by case.
- **`TZ=UTC`** is set for every graded process. A case may set its own
  `TZ`.
- **Perl's kata-local modules** (`local/lib/perl5`) go on `PERL5LIB`
  for `stdio` attempts as well as `http` ones, and the CI grade job
  runs `cpm install` for every promoted Perl solution whose `cpanfile`
  requires a module.
- **Unknown keys** make a spec invalid, so a misspelled option fails
  `dojo validate` instead of silently checking nothing.

## Consequences

Katas can now grade configuration and its precedence, help text, JSON
whose formatting legitimately varies, deadlines, and Perl tools that
use CPAN modules. The options are plain data in `acceptance.json`, so
the harness stays language-agnostic and free of runtime dependencies
([0003](0003-mise-pinned-zero-dependency-cli.md)).

A substring or JSON check is weaker than a byte comparison: a solution
can print more than the required text, or format JSON any valid way.
Katas use these checks only where byte equality would be unfair across
languages, and the authoring guide says so. A tight timeout depends on
the speed of the machine, so a kata leaves generous headroom. Removing
a variable with `null` shields a case from the grader's own
environment, but only for the variables the kata names.

## Alternatives considered

- **A clean environment for every case** instead of the toolchain
  environment plus changes. More hermetic, but each case would have to
  rebuild `PATH` and whatever else the interpreters need.
- **Regular expressions** for output checks. More expressive than
  substrings, but a regex dialect is one more thing an author has to
  get right, and substrings cover help text.
- **Normalizing JSON before a byte comparison** by sorting keys and
  serializing again. Simpler to explain, but numbers would still be
  written differently, which is the main reason to compare values.
- **A new kind for these katas.** The options change how a case runs
  and is checked, not how a solution is started, so they belong to the
  existing kinds.
