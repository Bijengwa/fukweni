# Terms and Privacy versions

The policy has a version like software (MAJOR.MINOR.PATCH) and a separate date it takes effect.
The API sends both (`policyVersion`, `effectiveDate`), and every consent we save records the version the person accepted.

- Raise MAJOR for a big change to what we do with people's data.
- Raise MINOR when a feature adds new data or new rules (people should read it again).
- Raise PATCH for typo or wording fixes that change nothing.

Set them in `backend/.env`: `POLICY_VERSION` and `POLICY_EFFECTIVE_DATE`.

| Version | Effective | What changed |
| --- | --- | --- |
| 1.0.0 | 2026-12-18 | First Terms and Privacy Policy. Consents saved before 2026-12-21 show this as `2026-12-18`. |
| 1.1.0 | 2026-12-21 | Photos, video and audio in posts; hashtags and mentions; files stored in Cloudflare R2. See terms.md and privacy.md. |
| 1.2.0 | 2026-12-22 | Church attendance: location read once at check-in and not saved, parent's yes for under-18s, records kept 24 months. See terms.md and privacy.md. |
