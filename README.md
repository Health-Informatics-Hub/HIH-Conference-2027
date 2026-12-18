
# HIH International Conference 2027

English-only conference site and local registration prototype for internal team development. The public programme is 27–30 April 2027. The timetable follows the latest agenda and preview fees follow section 12 of the latest project proposal. Speaker participation, room assignments and fees remain provisional.

## Run locally

Requires Python 3.12+ (standard library only). In the project folder:

    python server.py

Or run `start-preview.cmd` on Windows. Open http://127.0.0.1:8765/. Use `attendee@example.invalid` for the simulated email inbox. No message is transmitted. Do not enter real participant or payment data; use synthetic test files. Directly opening an HTML file or deploying through GitHub Pages does not start the Python endpoints.

## Project map

- `index.html`, `styles.css`, `app.js`: conference, speakers, timetable and contact information.
- `program.js`, `i18n.js`: English programme and date labels.
- `register.html`, `packages.js`, `application.css`, `registration.css`: email demo, registration, correction of applicant details before evidence submission and review-pending status.
- `server.py`: loopback-only Python/SQLite backend. Draft fees are computed on the server; update both backend and display tables together.
- Project-relative assets sit under assets/. The tracked hih-center/overview.html retains the English centre site design, research sections and institutional contact information.

## Data and production boundary

The default SQLite database is outside the repository under `%LOCALAPPDATA%\HIHConference2027` on Windows. This repository contains no participant database, slips, exports, credentials or private preview links. SQLite is not encrypted by the app. Use `python server.py count` or `python server.py export` only on the appropriate local development machine. CSV exports are local and exclude support details and proof files.

This demo authenticates only synthetic `.invalid` addresses. Never expose the server or test endpoints to the internet. Do not enable Pages or deploy this prototype for registrations. Before any launch, implement approved email delivery and production authentication, finance verification, role-based access, HTTPS, data retention/deletion, and secure upload handling. Confirm branding and portrait permissions before public distribution.

## Asset sources

Institutional marks are for affiliation identification, not sponsorship. Imperial wordmark and portraits: official Imperial College London profiles. KISTI mark: official KISTI technology platform. Korean speaker image sources and team roles: ASEAN–South Korea EpiSight project. Chulabhorn Royal Academy marks and font were provided or sourced from the centre's local reference project.

The full English centre copy with the staff directory remains local under hih-center/en.html. The Learn more link selects it when it is available via the preview server, and otherwise opens the tracked overview. Individual staff contact details, staff portraits and videos are not tracked.

### Thai speaker portrait credits (local preview)

- Ruengpung Sutthent: https://www.cra.ac.th/en/featured_stories/view/executive-committee
- Rajata Rajatanavin: https://www.cra.ac.th/en/featured_stories/view/executive-committee
- Tiranee Achalakul: https://bdi.or.th/en/executive/
- Todsaporn Fuangrod: https://engj.eng.chula.ac.th/ej/article/download/4613/1389#page=12
- Virasakdi Chongsuvivatwong: https://profiles.tdr-global.net/Virasakdi.Chongsuvivatwong

Confirm portrait reuse permissions before public deployment.

### Presentation submissions (local preview)

Open submit.html through the loopback server. Both competition tracks require name, organisation, category, phone and country; job title or programme is optional. The signed-in email is shown as the contact email. Badge name, meal preferences and accessibility arrangements are optional. Allergy and accessibility details require explicit consent and are not copied between applications or included in admin exports. A receipt preference is for planning only; competition entry does not handle fees or issue receipts. Prior details from the same demo account can pre-fill the form, and can be changed without modifying attendee registration. Competition submissions are stored separately. Use E-poster (PDF) or 3-Minute Talk (PDF/PPTX), or an HTTPS view link; max 8 MiB. Only use sample data. Uploads are stored privately in SQLite outside the web folder. An EP-/3MT- reference acknowledges local receipt, not acceptance. No mail, public access or payment is enabled. Local administrators can record an internal decision. Confirm formats, deadline, file scanning, reviewer permissions and retention before any live call.


## Local operations console

1. In the project folder, run **python -B server.py admin-setup**. Set and confirm a unique password of at least 14 characters. It is not stored as plaintext. Running setup again signs out all previous admin sessions.
2. Start the server with **python -B server.py** and open http://127.0.0.1:8765/admin.html. Sign in with the password you just set. Participant demo sessions cannot use admin APIs.
3. Choose Attendees & payments or Competition entries. Search by reference, name, email, institution or competition title. Select a status card to filter and Open for details. Download files only on an approved workstation. Submitted URLs are never fetched by the server.
4. Save a decision with an internal note. Follow-up and not selected require a note; payment cannot be confirmed without uploaded evidence. Decisions are logged and are not emailed or displayed to applicants. They do not initiate payments or any automatic acceptance.
5. Export filtered CSV includes contact details and operational status, but not private support/allergy data, internal notes, abstracts, presentations or slips. Keep exports restricted. **python -B server.py backup** makes a consistent private SQLite snapshot beside the local database, checks integrity and invalidates copied sessions and old direct resume links in the snapshot. Backups contain full participant records, evidence and files. Protect them and never commit them.

This is a single local admin, not a production roles/identity system. Before live use add named staff accounts and role separation, MFA, TLS, a production application server, encrypted managed backups and tested restore, private file storage and malware scanning, retention controls, and an approved notification process.

Institution name references: https://www.nst.re.kr/eng/contents.do?key=159, https://www.cra.ac.th/en/about, https://bdi.or.th/en/about-bdi/, https://www.psu.ac.th/en/ and https://eng.nhso.go.th/about-us.
