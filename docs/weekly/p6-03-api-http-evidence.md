# P6-03 - HTTP API Evidence

Tested at: 2026-12-03 01:00:10 +07:00

Environment: local Docker Compose, real Backend API.
Response time: client-observed round-trip time, not server processing time.

| API | HTTP status | Time (ms) |
|---|---:|---:|
| Job search | 200 | 122.9 |
| Categories | 200 | 26.3 |
| Job detail | 200 | 39 |
| Applications without token | 401 | 202.3 |

The applications request is intentionally sent without an access token to check unauthenticated access.
A status of 0 indicates no HTTP response was obtained.
