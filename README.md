
# HIH International Conference 2027

English-only conference site and local registration prototype for internal team development. Speaker participation, venue, programme and fees remain provisional.

## Run locally

Requires Python 3.12+ (standard library only). In the project folder:

    python server.py

Or run `start-preview.cmd` on Windows. Open http://127.0.0.1:8765/. Use `attendee@example.invalid` for the simulated email inbox. No message is transmitted. Do not enter real participant or payment data; use synthetic test files. Directly opening an HTML file or deploying through GitHub Pages does not start the Python endpoints.

## Project map

- `index.html`, `styles.css`, `app.js`: conference, speakers, timetable and contact information.
- `program.js`, `i18n.js`: English programme and date labels.
- `register.html`, `packages.js`, `application.css`, `registration.css`: email demo, registration, correction of applicant details before evidence submission and review-pending status.
- `server.py`: loopback-only Python/SQLite backend. Draft fees are computed on the server; update both backend and display tables together.
- `assets/`: project-relative fonts and visual assets. `hih-center/overview.html` is the English handoff page using the centre's general description and published contact information; the separate centre prototype and internal team media are excluded.

## Data and production boundary

The default SQLite database is outside the repository under `%LOCALAPPDATA%\HIHConference2027` on Windows. This repository contains no participant database, slips, exports, credentials or private preview links. SQLite is not encrypted by the app. Use `python server.py count` or `python server.py export` only on the appropriate local development machine. CSV exports are local and exclude support details and proof files.

This demo authenticates only synthetic `.invalid` addresses. Never expose the server or test endpoints to the internet. Do not enable Pages or deploy this prototype for registrations. Before any launch, implement approved email delivery and production authentication, finance verification, role-based access, HTTPS, data retention/deletion, and secure upload handling. Confirm branding and portrait permissions before public distribution.

## Asset sources

Institutional marks are for affiliation identification, not sponsorship. Imperial wordmark and portraits: official Imperial College London profiles. KISTI mark: official KISTI technology platform. Korean speaker image sources and team roles: ASEAN–South Korea EpiSight project. Chulabhorn Royal Academy marks and font were provided or sourced from the centre's local reference project.
