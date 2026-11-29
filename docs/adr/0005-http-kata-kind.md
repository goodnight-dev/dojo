# 0005. The http kata kind

- Status: Accepted
- Date: 2026-11-29

## Context

A kata's `kind` defines how it is run and graded
([0002](0002-one-grading-harness-for-many-languages.md)). `stdio` was
the only implemented kind; `0002` named `http` but left it
unspecified. An `http` kata's answer is a server, so grading it means
starting a process, waiting for it to listen, exercising it, and
stopping it — and doing so identically for every language. Two forces
shape the design: it must stay language- and framework-agnostic (a
solution is judged only by what it serves), and a solution must be
able to declare its own dependencies, because Perl has no HTTP server
in its core.

## Decision

We will add an `http` kind, graded by driving the solution as a server
over loopback:

- The harness allocates a free TCP port, starts the solution with that
  port in the `PORT` environment variable, and expects the server to
  bind an interface reachable at `127.0.0.1`.
- Readiness is a TCP-connect poll with a timeout. Grading begins once
  the port accepts a connection; it fails fast if the process exits
  first, or when the timeout passes.
- A kata's `acceptance.json` is a list of request/response cases: a
  `request` (method, path, optional headers, an inline or fixture
  body) and an `expect` (status, a subset of headers matched exactly,
  and an optional byte-exact body). Requests are issued with the
  platform `fetch`; responses are compared as bytes.
- Every case shares one server instance per attempt. Afterward the
  harness stops it (`SIGTERM`, then `SIGKILL`) and removes its working
  directory.
- A solution declares its own dependencies in its language's manifest.
  For Perl, the grader puts a kata-local CPAN install
  (`local/lib/perl5`, where `cpm install` writes) on `PERL5LIB`, so a
  solution may `use HTTP::Daemon` after `cpm install`.

Port allocation, the readiness probe, and the requests use Node's
`node:net` and global `fetch`, so the CLI stays zero-dependency
([0003](0003-mise-pinned-zero-dependency-cli.md)).

## Consequences

The kind-plus-entrypoint model now covers servers: authoring a server
kata is writing a prompt and an http acceptance spec, and `grade`,
`next`, and `promote` work across both kinds through one dispatch.

The costs: http grading spawns a process and opens sockets, so it is
slower and less hermetic than a byte diff, and free-port allocation
carries a small time-of-check/time-of-use race. Header matching is
exact, so a kata asserts only stable headers — or the full value,
charset included. A Perl http solution needs `cpm install` before it
can be graded, and CI must install a promoted Perl solution's
dependencies before grading it; that step is deferred until the first
such solution lands.

Service katas backed by a `compose.yaml` (the `services` field) —
Docker-managed dependencies brought up around the server — remain
unspecified, and are deferred to a later record.

## Alternatives considered

- **HTTP-level readiness** (poll a health path until it answers)
  instead of a TCP connect. More precise, but it imposes a route
  convention; a TCP connect needs none, and a case can still assert
  behavior. Room is left to add an optional ready path later.
- **The solution choosing its own port** and printing it on stdout.
  This avoids the allocation race but puts a stdout contract on every
  server; `PORT` is the 12-factor norm and simpler for a solver.
- **A per-language test framework** driving the server (supertest,
  pytest + httpx, Test2). Idiomatic within a language, but "passing"
  would mean something different in each and katas could not share one
  acceptance spec — the reason `0002` rejected this for stdio.
