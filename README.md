# Fukweni

Fukweni ("at the coast") is a mobile Christian social app for Tanzania: sermons, the Bible, questions and answers, and finding a church near you. Website: fukweni.com

## What is in this repo

| Path | What it is |
| --- | --- |
| `index.html` | Clickable app prototype. Open it in Chrome or Edge, or enable GitHub Pages to view it online. |
| `docs/Fukweni-Design-Document.md` | Full design document: research, account model, tabs, Bible, church tools, data model, build phases, decisions. |
| `prototype/Main.dc.html` | Prototype source in Claude Design format. |
| `mobile/` | The real app (Expo / React Native). See `mobile/README.md`. |
| `server/` | API (Express + PostgreSQL + Knex): login, roles, invites. See `server/README.md`. |
| `assets/brand/` | Logo files (SVG). |

## The app in short

- **Mwanzo (Home):** sermons (video, audio, written notes, series), events, announcements, photos, testimonies, prayer requests. Amen, comment, ask, share. Bible verses inside posts.
- **Bible:** reading, highlights, notes, verse images, reading plans (including church plans), quiz before "mark as read", most-read verses, "How is your heart today?".
- **Q/A:** questions and answers; every answer shows the person's church and tradition. Ask everyone, your church, or your pastor privately.
- **Churches:** churches near you with their service schedules, list and map.
- **Profile:** personal and church profiles, settings, dark mode, notifications from your church, church dashboard for leaders.
- **Attendance:** GPS check-in; counted when the service ends if you were inside for at least 75% of it.

The prototype uses sample data only.
