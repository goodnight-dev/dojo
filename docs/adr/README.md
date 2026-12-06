# Architecture decision records

This directory records the significant architecture decisions behind
dojo: what was decided, why, and what it costs. Each record is a
short, immutable note, written when a decision is made — or, for the
foundational decisions, when it is first written down.

## Format

Records follow a lightweight [MADR]-style template
([`template.md`](template.md)): status, context, decision,
consequences, and the alternatives that were weighed. They are
numbered in the order they are accepted and named
`NNNN-short-title.md`.

## Status lifecycle

A record is `Proposed`, then `Accepted` once adopted. A later decision
can supersede an earlier one: mark the old record
`Superseded by [NNNN](NNNN-...)` rather than rewriting its decision,
so the history stays honest.

## Adding a record

1. Copy [`template.md`](template.md) to the next number.
2. Fill in the context, the decision, and the trade-offs.
3. Open it as `Proposed`; set it to `Accepted` once the decision is
   adopted.

## Index

- [0001. The three-space model](0001-three-space-model.md)
- [0002. One grading harness for many languages](0002-one-grading-harness-for-many-languages.md)
- [0003. A mise-pinned, zero-dependency CLI](0003-mise-pinned-zero-dependency-cli.md)
- [0004. Pin TypeScript to what typescript-eslint supports](0004-pin-typescript-to-typescript-eslint.md)
- [0005. The http kata kind](0005-http-kata-kind.md)
- [0006. Per-case grading options](0006-per-case-grading-options.md)
- [0007. Tree fixtures and multi-step cases](0007-tree-fixtures-and-steps.md)

[MADR]: https://adr.github.io/madr/
