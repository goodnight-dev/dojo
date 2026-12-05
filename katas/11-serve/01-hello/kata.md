---
title: Hello Server
kind: http
belt: yellow
topics: [http, servers]
languages: [typescript, python, perl]
services: []
estimate: 20m
source: null
---

## Problem

Start an HTTP server that listens on the port given in the `PORT`
environment variable. Answer a `GET` request for `/` with status `200`
and the body `Hello, Dojo!` followed by a newline. Answer every other
request with status `404`.

This is the foundation for the HTTP server chapter: bind the assigned
port, route on method and path, and send a well-formed response.

## Constraints

- Read the listening port from `PORT`; do not hard-code one. The
  grader picks a free port and sets `PORT` before starting your
  server.
- Bind a loopback interface the grader can reach at `127.0.0.1`.
- The `GET /` response body is exactly `Hello, Dojo!\n` (13 bytes, one
  trailing newline) with the header
  `Content-Type: text/plain; charset=utf-8`.
- Any other path or method returns `404`; its body is not checked.
- The server runs until the grader stops it — do not exit on its own.

## Examples

With `PORT=8080`, `curl -i http://127.0.0.1:8080/` returns a `200`
response whose body is `Hello, Dojo!`, while
`curl -i http://127.0.0.1:8080/other` returns `404`.

## Acceptance Criteria

- `GET /` responds `200` with
  `Content-Type: text/plain; charset=utf-8` and a body equal to
  `Hello, Dojo!\n` byte for byte.
- `GET /nope` (any unrouted path) responds `404`.

## Stretch Goals

- Return `405 Method Not Allowed` for a non-`GET` request to `/`, with
  an `Allow: GET` header.
- Add a `Content-Length` header matching the body's byte length.

## References

- [`node:http` `createServer`](https://nodejs.org/api/http.html#httpcreateserveroptions-requestlistener):
  the request handler receives `(req, res)`; use
  `res.writeHead(status, headers)` then `res.end(body)`.
- [Python `http.server`](https://docs.python.org/3/library/http.server.html#http.server.BaseHTTPRequestHandler):
  subclass `BaseHTTPRequestHandler` and implement `do_GET`, or see
  [`wsgiref.simple_server`](https://docs.python.org/3/library/wsgiref.html#module-wsgiref.simple_server)
  for a WSGI approach.
- [Perl `HTTP::Daemon`](https://metacpan.org/pod/HTTP::Daemon): accept
  a connection, read the request with `get_request`, and reply with
  `send_response`. Declare it in the kata `cpanfile` and run
  `cpm install`.
