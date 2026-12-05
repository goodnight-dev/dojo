---
title: Environment Defaults
kind: stdio
belt: yellow
topics: [cli, config]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Build the start-up of a small server, `serve`: work out its settings,
then print each one with where it came from. A setting can come from
an option, from an environment variable, or from a default, and an
option beats the environment, which beats the default.

```text
serve [--host HOST] [--port PORT] [--verbose | --no-verbose]
```

| Setting   | Option                      | Variable        | Default     |
| --------- | --------------------------- | --------------- | ----------- |
| `host`    | `--host HOST`               | `SERVE_HOST`    | `127.0.0.1` |
| `port`    | `--port PORT`               | `SERVE_PORT`    | `8080`      |
| `verbose` | `--verbose`, `--no-verbose` | `SERVE_VERBOSE` | `false`     |

Print one line per setting, in that order: its name, `=`, its value,
and in parentheses its source. The source is the option as its long
form is spelled (`--host`, `--no-verbose`), the variable's name, or
`default`.

```text
host=127.0.0.1 (default)
port=9000 (SERVE_PORT)
verbose=true (--verbose)
```

The values:

- HOST is any text except the empty string.
- PORT is an integer from 1 to 65535, written in ASCII digits only.
- `SERVE_VERBOSE` is `1` or `true` for true, and `0` or `false` for
  false. Print `verbose` as `true` or `false`.

An environment variable that is set but empty counts as unset.

Only the value that wins is checked, so a bad `SERVE_PORT` does not
matter when `--port` is given. A winning value that fails its check,
an empty option value, and an unknown option are usage errors: print a
message to standard error, print nothing to standard output, and exit
`2`.

## Constraints

- Use only the language's standard library, and its standard option
  parser.
- The options are long ones only, written `--port 9000` or
  `--port=9000`.
- When an option is given twice, the last one wins; `--verbose` and
  `--no-verbose` count as the same option.

## Examples

```text
$ serve
host=127.0.0.1 (default)
port=8080 (default)
verbose=false (default)
$ SERVE_PORT=9000 SERVE_VERBOSE=1 serve --host 0.0.0.0
host=0.0.0.0 (--host)
port=9000 (SERVE_PORT)
verbose=true (SERVE_VERBOSE)
$ SERVE_PORT=http serve
serve: SERVE_PORT must be a port from 1 to 65535: 'http'
```

The last command writes its message to standard error and exits `2`.

## Acceptance Criteria

Each case runs `serve` with a fixed argument list and its own
environment: any of `SERVE_HOST`, `SERVE_PORT`, and `SERVE_VERBOSE`
that a case does not set is removed. A successful case must print the
three lines byte for byte and exit `0`. A usage error must exit `2`
with empty standard output.

## Stretch Goals

- Add a fourth source between the environment and the default: a
  `serve.conf` file of `key = value` lines in the working directory.
- Add `--json`, which prints the settings and their sources as
  canonical JSON.

## References

- [`util.parseArgs`](https://nodejs.org/api/util.html#utilparseargsconfig):
  `allowNegative: true` accepts `--no-verbose` for a boolean option;
  read variables from
  [`process.env`](https://nodejs.org/api/process.html#processenv).
- [Python `argparse`](https://docs.python.org/3/library/argparse.html#argparse.BooleanOptionalAction):
  `argparse.BooleanOptionalAction` adds `--no-verbose`, and
  [`os.environ`](https://docs.python.org/3/library/os.html#os.environ)
  holds the variables.
- [Perl `Getopt::Long`](https://perldoc.perl.org/Getopt::Long): a
  `'verbose!'` spec accepts `--no-verbose`, and
  [`%ENV`](https://perldoc.perl.org/perlvar#%25ENV) holds the
  variables.
