# Fukweni — Design Document

Updated 23 Nov 2026 · Datius (Bijengwa)

Prototype: open `fukweni-prototype.html` in any browser (works offline). Live version: https://claude.ai/artifact/9y3av7iBZSJtRXTS8tcbbX

## Overview

Fukweni is a mobile Christian social app that brings talk about God into one place: sermons, the Bible, questions and answers, and finding a church near you. It starts in Tanzania, in Swahili and English, and is built so any denomination in the world can join. The name means "at the coast", matching the wave logo; the domain fukweni.com is registered.

**Who it is for**

- **Believers** who want to read the Bible, follow their church, watch sermons and ask questions.
- **Local churches** that want to post sermons and announcements, and track attendance.
- **Denominations** (Catholic, TAG, EAGT, Lutheran, Anglican, SDA and others) that want to see and lead all their churches in one place.
- **Seekers** who are looking for a church that fits what they believe.

**The core idea in one line:** every person, church and denomination has a profile, and they are linked in a tree that matches how that church is really organized.

## How Christian churches are organized

Churches differ in belief, but for the app the key difference is **who has authority** (called *polity*). There are four general types: [episcopal, connexional, presbyterian and congregational](https://en.wikipedia.org/wiki/Ecclesiastical_polity). Fukweni must support all four with one flexible model.

| Polity | Who leads | Typical levels (top to bottom) | Examples |
| --- | --- | --- | --- |
| Episcopal | Bishops over dioceses | World/national head, province or archdiocese, diocese, parish, outstation | Catholic, Orthodox, Anglican, many Lutherans |
| Connexional | Conferences link churches | Conference, district, circuit, local church | Methodists |
| Presbyterian | Elected elders in councils | General assembly, synod, presbytery, session (local church) | Presbyterian, Reformed |
| Congregational | The local church itself | Local church, sometimes a loose fellowship | Baptists, many independent and non-denominational churches |
| Representative (SDA) | Elected delegates at each level | General Conference and divisions, union, conference or mission, local church | Seventh-day Adventist |
| Pentecostal (mixed) | Archbishop or general superintendent with bishops | National office, region or zone, district or province, local church | TAG, EAGT, Assemblies of God worldwide |

**Culture and practice that affect the app**

| Tradition | Worship day | What the app must show | Bible canon |
| --- | --- | --- | --- |
| Catholic | Sunday, daily Mass | Mass times, daily readings, feast days, sacraments | 73 books (with Deuterocanon) |
| Orthodox | Sunday | Liturgy times, feast calendar | Longer canon |
| Anglican, Lutheran | Sunday | Service times, lectionary readings | 66 books (Apocrypha often included in Anglican use) |
| Pentecostal, Charismatic | Sunday plus midweek | Many services (prayer, overnight *kesha*, crusades), live sermons, testimonies | 66 books |
| Seventh-day Adventist | Saturday (Sabbath) | Sabbath School lessons, Friday sunset start | 66 books |
| Baptist, Evangelical | Sunday | Sermons, small groups, baptisms | 66 books |

Two lessons for the design:

- **Levels have different names and depths.** A Catholic parish sits four levels down; an independent church has no parent. The app must let each organization name and define its own levels.
- **Calendar and canon differ.** Worship day, reading calendar and Bible books must be set per denomination, not fixed in code.

## Churches in Tanzania

About [63% of Tanzanians are Christian](https://en.wikipedia.org/wiki/Christianity_in_Tanzania) (Pew, 2020). Most belong to a few large bodies, each with its own structure, plus thousands of Pentecostal and independent churches. These are the first organizations Fukweni should onboard.

| Organization | Polity | Structure (top to bottom) | Size (latest found) |
| --- | --- | --- | --- |
| [Catholic Church](https://gcatholic.org/dioceses/country/TZ) | Episcopal | Tanzania Episcopal Conference, 7 archdioceses, 30 dioceses, parishes, mission stations | 1,281 parishes, 4,915 mission stations |
| [Evangelical Lutheran Church in Tanzania (KKKT)](https://en.wikipedia.org/wiki/Evangelical_Lutheran_Church_in_Tanzania) | Episcopal, dioceses largely self-ruling | Presiding bishop, [28 dioceses](https://www.thecitizen.co.tz/tanzania/news/national/tanzania-lutheran-church-plans-major-governance-reform-5458252), districts, parishes | 7.9 million members (2020) |
| [Anglican Church of Tanzania](https://en.wikipedia.org/wiki/Anglican_Church_of_Tanzania) | Episcopal | Archbishop (primate), 28 dioceses, parishes | About 2.5 million members claimed |
| [Tanzania Assemblies of God (TAG)](https://ippmedia.com/the-guardian/news/local-news/read/tag-cites-peace-as-unique-asset-for-worship-progress-2024-07-15-080827) | Pentecostal, archbishop-led | National office, regions, 860 districts, local churches | 5,918 parishes (2024) |
| [Evangelistic Assemblies of God Tanzania (EAGT)](https://tanzlii.org/akn/tz/judgment/tzhc/2022/729/eng@2022-03-25/source) | Pentecostal, bishop-led | National office, zones, provinces (each with a bishop), local churches | Not found |
| [Seventh-day Adventist Church](https://adventist.org/church/world-church/) | Representative | General Conference and its divisions, unions, conferences or missions, local churches | Not found for Tanzania |
| Moravian, Baptist, AIC, Mennonite, Salvation Army, others | Mixed | Varies | Smaller bodies |
| Independent ministries (e.g. single-founder churches) | Congregational | One church, sometimes with branches | Many |

**Umbrella bodies also matter.** The [Christian Council of Tanzania](https://en.wikipedia.org/wiki/Christianity_in_Tanzania) (founded 1934), the Tanzania Episcopal Conference (Catholic bishops) and the Council of Pentecostal Churches of Tanzania (CPCT) group many denominations. Fukweni can show them as *networks* that organizations belong to, without giving them control over member churches.

**What this means:** a TAG overseer may lead dozens of local churches; a Catholic diocese holds many parishes and outstations; an independent pastor runs one church with branches. All three must feel natural in the same app.

## Design principles

Seven rules come out of the research. Every feature below follows them.

1. **One tree, any depth.** An organization is a tree of *units*. Each unit has a parent (or none). Depth and level names are set by the organization, not hard-coded.
2. **Authority is a role, not an account.** A bishop, overseer or pastor is a normal user given a role on one or more units. One person can supervise many churches.
3. **Independent churches are first-class.** A church with no denomination works fully. It can join a denomination later without losing its followers or posts.
4. **Respect each tradition.** Worship day, calendar, titles (Father, Pastor, Askofu, Mchungaji) and Bible canon come from the denomination's settings.
5. **Neutral, not mixed.** The app does not rank or judge beliefs. Each church's page speaks for itself. Q/A answers show the answerer's tradition.
6. **Verified identity.** Church and leader accounts are verified before they get a badge, to stop fake churches and fake pastors.
7. **Built for Tanzania first.** Swahili first, works on cheap Android phones and slow data, M-Pesa / Airtel Money / Mixx for giving later.

## Account model

There are only three kinds of profile: **Person**, **Church** and **Organization**. Everything else (diocese, zone, district, bishop, pastor) is built from units and roles.

```
Catholic Church (org)      TAG (org)                  Independent church
  └ Archdiocese              └ Region                   └ Branch
     └ Diocese                  └ District  ◄── Overseer (supervisor role:
        └ Parish (church)          └ Local church        sees all churches under it)
           └ Members                  └ Members
```

A supervisor role on one TAG district covers every church under it. An independent church has no parent but works the same way.

**Profile types**

| Profile | What it is | Who creates it | Example |
| --- | --- | --- | --- |
| Person | Any user | Self sign-up (phone number + OTP) | Bijengwa |
| Church | One local congregation with a place and service times | A pastor or admin; verified by its organization or by Fukweni | TAG Mtongani |
| Organization | A denomination or network at the top of a tree | Its national office; verified by Fukweni | Tanzania Assemblies of God |

**Units: the levels in between.** An organization defines its own level names, top to bottom. Each level is a *unit* with a parent. Churches hang on the lowest unit (or straight on the organization).

| Organization | Level names it sets |
| --- | --- |
| Catholic Church in Tanzania | Archdiocese > Diocese > Parish > Outstation |
| TAG | Region > District > Church |
| EAGT | Zone > Province > Church |
| KKKT | Diocese > District > Parish |
| SDA | Union > Conference / Mission > Church |
| Independent ministry | Church > Branch (or nothing) |

**Built-in level templates.** When an organization signs up, it picks a ready-made template, then renames, adds or removes levels as it likes. It can also start from a blank list and build its own. Level names are stored in English and Swahili.

| Template | Levels (top to bottom) | Fits |
| --- | --- | --- |
| Episcopal | Province > Archdiocese / Diocese > Deanery > Parish > Outstation | Catholic, Anglican, Orthodox |
| Lutheran | Diocese > District > Parish > Preaching point | KKKT and other Lutherans |
| Pentecostal | Region / Zone > District / Province > Church > Branch | TAG, EAGT, AGAPE, most Pentecostal |
| Adventist | Union > Conference / Mission > District > Church > Company | Seventh-day Adventist |
| Presbyterian | Synod > Presbytery > Congregation | Presbyterian, Reformed |
| Connexional | Conference > District > Circuit > Church | Methodist |
| Independent | Church > Branch | Single-founder ministries |
| Custom | Blank: the organization adds its own levels | Anyone |

**Rules for levels**

- Each organization can have up to 6 levels; the last level is always a church (or branch).
- A level can be skipped for some churches (for example, a church that reports straight to a zone).
- Renaming a level changes the label only; units, churches and roles stay in place.
- Adding a level in the middle later (for example, splitting zones into provinces) moves the existing units under the new level without losing data.
- Only org admins can change levels; supervisors and church admins cannot.

**Roles: who can do what.** A role links a person to a unit, church or organization. It flows down: a role on a district covers every church in that district. One person can hold many roles, so one overseer can supervise many churches.

| Role | Can do | Typical holder |
| --- | --- | --- |
| Org admin | Edit the tree, verify churches, assign roles below, post to all followers | National office staff |
| Supervisor | See reports for every church under their units, post to them, approve church admins | Bishop, overseer, district pastor |
| Church admin | Edit the church page, manage members, attendance, events | Senior pastor, church secretary |
| Content editor | Post sermons, announcements, live streams | Media team |
| Usher / attendance taker | Check people in at a service, start and end services | Ushers |
| Verified leader | Badge on Q/A answers and posts | Pastors, priests, evangelists, elders |
| Member | Belongs to one or more churches; can follow many | Any person |
| Follower | Gets a church's or organization's public posts | Any person |

**Rules**

- A person can be a **member of several churches** (for example a home church and a church near their college) and mark one as primary. They can **follow** any number of churches and organizations.
- A church belongs to **at most one** organization, at one place in its tree. It can also join **networks** (CCT, CPCT) that give no control.
- No denomination is hard-coded or blocked. Any group that registers and meets the baseline rules can appear.
- Moving a church to a new unit (for example, a district is split) keeps all its members, posts and history.
- Supervisors see **reports**, not private member data, unless the church shares it.
- **Church accounts are run by people.** Leaders post for the church from their own login ("Post as: me / AGAPE Kunduchi"). The post shows on the church page, and the app logs which leader posted it. A post can be a **collaboration** (e.g. "AGAPE Kunduchi with Pastor Kiyeji") and shows on both pages.

## Accounts and login

**Only people log in.** There is one kind of login: a Person, with a phone number and an OTP code. Churches and organizations have no password of their own. They are run by people who hold a role on them (see Roles above). This means:

- When a pastor leaves, their role is removed. No shared password to reset.
- Every action taken "as" a church or organization records the real person who did it.
- One person (for example an overseer) manages many churches from one login.

**Decisions**

| Question | Decision |
| --- | --- |
| Browse without logging in | Yes. Bible and Churches near me work without an account. Login is asked only to post, ask, follow, join, give or check in. |
| Login methods | Phone number + OTP only for the MVP. Google sign-in can come later. |
| Who can register a church | Pilot: invite-only (AGAPE, TAG). Later: anyone can register; the church stays pending until verified, once there is a team to do the verifying. |

**Flows**

1. **Sign up:** phone number → OTP → name and language → pick your church (can skip) → Mwanzo.
2. **Register a church** (from Profile): name, location pin, service times, denomination or "Independent". The person who registers becomes church admin. The church is pending until verified by its supervisor or org admin, or by Fukweni if independent. Pending churches work, but with no badge and no giving.
3. **Register an organization:** a national office person sends details and a registration certificate (RITA / Registrar of Societies). Fukweni verifies, and that person becomes org admin. They then set up levels and invite people.
4. **Invites by phone number:** admins give roles by phone number. If the person has no account yet, the invite waits for them. Invites expire after **14 days** and admins can cancel them.
5. **Profile switcher:** Profile shows "Me" and every church or organization the person has a role on. Choosing one opens its dashboard and sets "Post as".

**Security rules** (all enforced in the backend, not only in the app)

| Area | Rule |
| --- | --- |
| OTP cost and abuse | Rate limits per phone, per device and per IP. A cooldown before "resend code" and a daily cap per phone, so bots cannot burn the SMS budget. |
| OTP guessing | Codes are stored hashed and expire after 5 minutes. After about 5 wrong tries the code is dead and the user must request a new one. |
| Recycled numbers | Carriers give inactive numbers to new people. If a number has not logged in for a long time, OTP alone is not enough: also ask for the account's name, or require confirmation from an existing admin of any church or organization the account holds a role on. |
| New devices | Each phone has its own session. A new phone needs a new OTP. Users can see and log out their other devices in Settings. |
| Phone number change | OTP on both the old and the new number, or a support check. |
| Two-admin rule | Every church and organization should have at least 2 admins. The backend blocks removing or demoting the last admin. |
| Audit log | A real `audit_log` table records who did what, as which church or organization, and when: posts made "as" a church, role changes, invites, approvals and verifications. |
| Giving | Only verified churches can receive money. Changing the payout number needs approval from a second admin. |

**Data model additions**

| Table | Key fields | Notes |
| --- | --- | --- |
| `otp_codes` | phone, code_hash, expires_at, attempts, device_id, ip | Hashed; dead after ~5 wrong attempts |
| `otp_limits` | key (phone / device / ip), window, count | Rate limits and daily caps |
| `sessions` | user_id, device_id, refresh_token_hash, last_seen_at, revoked_at | One per device; refresh token kept in `expo-secure-store` on the phone |
| `invites` | phone, unit_id, role, invited_by, expires_at, cancelled_at, accepted_at | Expire after 14 days |
| `audit_log` | actor_user_id, as_unit_id, action, target, details, created_at | Who did what, as whom, when |
| `users.last_login_at` | | Used for the recycled-number check |

## App tabs

The app has five bottom tabs: **Mwanzo (Home), Bible, Q/A, Churches, Profile.** The design uses frosted-glass bars over soft beach waves, and supports **light and dark mode**.

### 1. Mwanzo (Home feed)

Posts flow edge to edge, post after post. Filters: For you, My church, Sermons, Events, Prayer & testimony. A live banner shows any service streaming now.

**Kinds of posts**

| Posted by a church | Posted by a person |
| --- | --- |
| Sermon (video/audio + full sermon notes + series) | Testimony |
| Live service | Prayer request ("Prayed" instead of "Amen") |
| Event (date, place, RSVP) | Devotion (short word on a verse) |
| Announcement | Photos |
| Photos from the service | |
| Celebration (baptism, wedding, dedication) | |
| Condolence (msiba) | |
| Project / building fund (with giving) | |
| Bible study / home cell topic | |

**On every post:** tap the name or church to open the profile; **Amen**, **Comment**, **Ask** (creates a Q/A question linked to the post), **Share**. Bible verses can be embedded in any post and open the Bible at that verse. The composer encourages adding a verse.

**Sermon notes page:** preacher, church, date, title, series and part ("continues from Part 2"), main and supporting scriptures, summary, key points with verses, "this week" action, prayer, and buttons to watch, listen, or ask the pastor. Written by the media team and approved by the pastor.

**Sermon series:** a series page lists all parts (done, new, coming), has a Follow button for new-part notifications, and links to a church reading plan for the series.

### 2. Bible

Read, listen, study and build a habit. Full detail in the Bible section below.

### 3. Q/A (Questions and answers)

People ask questions about God, the Bible and Christian life; others answer.

- Filters: For you, Unanswered, Answered by leaders, Following, My questions. Topic tags: Prayer, Salvation, Holy Spirit, Forgiveness, Sabbath, Marriage, Family, Bible.
- **Every answer shows the answerer's role, church and tradition** ("Priest · Catholic", "Elder · Adventist"), so readers know the view.
- Answers sorted by: marked helpful first, then votes. **Leaders only** shows only verified leaders' answers.
- Ask to: **everyone**, **my church only**, or **my pastor privately**. Anonymous asking is allowed (moderators can still see the name).
- Answer with Scripture attached; vote, mark helpful (asker), report.

### 4. Churches

- **My church** card at the top: next service and the week's service times, page and directions.
- **List and Map** views, sorted by distance. Search by name, denomination or area; filter by tradition.
- Each church card shows denomination, distance, next service and its **service schedule (ratiba za ibada)**.
- Church page **Services** tab: full weekly schedule, next service highlighted, reminders and add-to-calendar.

### 5. Profile

- Cover with waves, profile photo, name, @username, bio, stats (posts, following, reading streak).
- **Edit profile**, **Settings** (dark mode, language, Bible version, notifications, privacy & attendance, accounts).
- **Notifications from my church** page.
- Tabs: My posts, Plans (church plans marked "From church"), Prayer requests.
- **Manage church** (for leaders): church dashboard.
- **How is your heart today?** — a safe place to share feelings (see Bible section).

**Church profile** tabs: Services, Posts, Sermons, Members (leaders with roles + members), **Attended** (who attended the last service and how they were counted). Members and attendance lists are visible only to that church's members and leaders.

## Bible tab

The Bible tab should make reading easy, social and fun, and work offline. Start with free versions, then add licensed ones through API.Bible.

**Reading**

- Book, chapter, verse picker; swipe between chapters; search by word or reference ("Yohana 3:16").
- **Version switcher** and **parallel view** (two versions side by side, e.g. Swahili and English).
- Font size, dark mode, offline download per version.
- **Audio Bible** where the version has audio.
- Canon set by tradition: Catholic users see the Deuterocanonical books by default.

**Study tools**

- Highlight in colours, bookmark, write private notes on a verse.
- **Verse image maker:** put a verse on a background and share to WhatsApp, Instagram or the Mwanzo feed.
- Link any verse into a post, sermon or Q/A answer.

**Habits and fun**

- **Reading plans:** Bible in a year, topic plans, and **plans set by churches** (shown on the member's dashboard with a "From church" badge, e.g. a plan to go with a sermon series).
- **Read together:** a church or group reads a plan; members see progress and discuss each day.
- **Quiz before "read":** a chapter (and a plan day) is marked as read **only after its 3-question quiz**.
- **Reading streak:** days in a row you read and passed the quiz. Miss a day and it starts again.
- **Most read this week:** top verses in **my church**, **everyone on Fukweni**, and **people I follow and talk with**.
- **How is your heart today?** Pick a feeling (joyful, grateful, anxious, sad, lonely, afraid), get matching verses, and share what is on your heart: ask the church to pray, talk to the pastor privately, or keep a private journal. Includes a note to contact emergency services or someone nearby if in danger.

**Versions and licensing**

Most modern Bible versions are copyrighted, so the app must license them. [API.Bible](https://api.bible/bibles) offers public-domain and Creative Commons versions on all plans, and its [Starter plan allows up to three copyrighted translations](https://care.api.bible/article/397-how-to-access-bible-translations-on-api-bible); some versions need a direct license with the owner.

| Version | Language | Status | Plan for Fukweni |
| --- | --- | --- | --- |
| King James Version (KJV) | English | Public domain (outside the UK) | Launch, bundled offline |
| World English Bible (WEB) | English | Public domain | Launch, bundled offline |
| [Open Neno: Maandiko Matakatifu (2024)](https://ebible.org/details.php?id=swhonmm) | Swahili | Creative Commons BY-SA | Launch, bundled offline (show credit to Biblica) |
| Swahili Union Version (SUV / SRUV) | Swahili | Held by Bible Societies | Ask Bible Society of Tanzania for a license; the most-read Swahili Bible |
| NKJV, NIV, ESV | English | Copyrighted | Through API.Bible or direct license, phase 2 |
| Biblia Habari Njema and other Swahili versions | Swahili | Copyrighted | Direct license, phase 2 |

One rule: **never copy a copyrighted Bible text from another app or website.** It can get the app removed from the stores.

## Church tools

Church tools live behind **Manage church** on a leader's profile.

**Sermons**

- Upload video or audio, or paste a YouTube link; add title, preacher, date, series and Bible references.
- **Go live** for services; the live video shows at the top of members' Mwanzo feed.
- Full written sermon notes for members.

**Services and events**

- Weekly service schedule (Sunday, midweek, Sabbath, *kesha*), shown on the church card and page.
- Events: conferences, crusades, weddings, youth camps; members RSVP and get reminders.

**Attendance**

Services have **no fixed length**. So attendance works like this:

1. A leader or usher taps **Start service** (or the first check-ins start it).
2. A member's phone checks in automatically when it is **inside the church area (GPS)** during the service. Location is only checked during service times.
3. When the sermon/service is over, the pastor or usher taps **End service**.
4. Only then is attendance given: a member is counted if they were inside for **at least 75% of the actual service time**.
5. Ushers can add people without phones, or anyone below 75% who should count.

| Method | How it works | Best for |
| --- | --- | --- |
| GPS check-in (75% rule) | Automatic, decided when the service ends | Members with smartphones |
| Usher entry | Usher taps names or types a head count | Any church, people without phones |
| Head count only | Men, women, children, visitors as numbers | Rural churches, outstations |
| First-time visitor card | Visitor fills a short form; church follows up | Growth and follow-up |

Reports: attendance per service and per week, GPS vs usher counts, trends, first-time visitors, members absent 3 weeks in a row (for pastoral follow-up).

**Church dashboard:** last service attendance, members, first-time visitors, 6-week attendance chart, service control (start/end), quick buttons to post as the church (sermon, go live, photos, event, notice, msiba), and the team with what each person can do.

**Supervisor view (bishop or overseer)**

- One screen listing every church they supervise, with last service attendance, new members and last post date.
- Send one announcement to all their churches at once.
- Roll-up reports: district, zone or diocese totals.

**Later**

- Giving: tithes and offerings by M-Pesa, Airtel Money and Mixx by Yas, with receipts. Fukweni keeps a small fee on each sadaka.
- Church finance reports, pledges and projects (building fund).
- SMS for members without smartphones (for example through Africa's Talking).

## Data model

The heart of the model is one `units` table that holds organizations, middle levels and churches as nodes of a tree, plus a `roles` table that links people to nodes. A materialized `path` column (PostgreSQL `ltree`) makes "everything under this district" one fast query.

| Table | Key fields | Notes |
| --- | --- | --- |
| `users` | id, phone, name, username, bio, photo, language, primary_church_id | Phone + OTP login |
| `traditions` | id, name (Catholic, Pentecostal, Adventist...), worship_day, canon | Drives calendar, canon, filters |
| `units` | id, kind (organization / level / church), parent_id, path, organization_id, tradition_id, level_name, name, verified | One tree per organization; independent church = church with no parent |
| `level_definitions` | organization_id, depth, name_en, name_sw | Copied from a built-in template or custom; e.g. TAG: 1 Region, 2 District, 3 Church |
| `church_details` | unit_id, location (lat, lng), geofence radius, address, phone, languages | Only for kind = church; location powers "near me" and attendance (PostGIS) |
| `service_schedule` | church_id, weekday, name, start_time, language | Weekly timetable (ratiba za ibada) |
| `roles` | user_id, unit_id, role (org_admin, supervisor, church_admin, editor, usher, leader) | Role covers the unit and everything under its path |
| `memberships` | user_id, church_id, status, joined_at, groups | Many churches per user; one flagged as primary |
| `follows` | user_id, unit_id | Follow churches or organizations |
| `networks`, `network_members` | network id, name; unit_id | CCT, CPCT, no control rights |
| `posts` | id, author_user_id, as_unit_id, collab_unit_or_user_id, kind, body, media, scripture_refs, visibility | Posted as a person or as a church/org; logs the real poster |
| `sermons`, `sermon_series` | post_id, preacher, series_id, part, date, notes, media_url, live | Extends posts |
| `events`, `rsvps` | unit_id, title, start, place; user_id, status | |
| `services` | church_id, schedule_id, started_at, ended_at, started_by, ended_by | Real start/end, no fixed length |
| `presence`, `attendance` | service_id, user_id, minutes_inside; counted, method (gps / usher), pct | Counted when pct ≥ 75% at service end |
| `questions`, `answers`, `votes`, `helpful` | topic, audience (public / church / pastor), anonymous flag; answerer tradition snapshot | Q/A |
| `bible_versions`, `highlights`, `notes`, `plans`, `plan_progress`, `quiz_results` | verse ref (book, chapter, verse) | Verse refs stored as codes (JHN.3.16); read = quiz passed |
| `feelings`, `prayer_requests` | user_id, mood, text, audience (prayer team / pastor / journal), anonymous | Private by default |
| `verifications`, `reports` | unit or user, documents, status; content reports | Trust and moderation |

**Key queries the model must make easy**

- All churches under a supervisor: churches whose `path` starts with any unit the user has a supervisor role on.
- Churches near me by tradition: PostGIS distance on `church_details.location`, filtered by `tradition_id`.
- Attendance at service end: members whose `minutes_inside / (ended_at - started_at) ≥ 0.75`.
- Most-read verses: counts of reads per verse, grouped by church, all users, or the user's network.

## Trust and moderation

Fake churches, fake pastors and money scams are the biggest risk for a Christian app in Tanzania. Verification comes before the badge, and giving comes only after verification.

**Verification**

| Who | How they get verified | Badge |
| --- | --- | --- |
| Organization | Registration certificate (Registrar of Societies / RITA), letter from the national office, call to the head office | Blue tick on org |
| Church under an organization | Approved by a supervisor or org admin in the app | Org-verified tick |
| Independent church | Registration certificate or a letter, plus a Fukweni check call | Fukweni-verified tick |
| Leader (pastor, priest, elder) | Named by their church or organization in the app | "Pastor · TAG" style label |

**Moderation**

- Report button on every post, comment, answer and profile.
- Keyword filters for scams ("send money to", phone numbers in comments) and hate speech.
- Doctrine debates in Q/A are not policed; the rule is respect. Un-Christian content or behaviour is removed. Clear community rules in Swahili and English.
- Church admins moderate comments on their own page; Fukweni moderators handle reports and appeals.
- Prayer requests, feelings and anonymous questions: never show the person's identity publicly.

**Privacy**

- Attendance and member lists are visible only to the church's members and leaders; anyone can hide their name.
- GPS is used only during service times and can be turned off.
- Follow Tanzania's Personal Data Protection Act 2022: consent at sign-up, data export and delete on request.

## Tech stack and build phases

Build a small, useful first version for one or two denominations, then grow. The stack below keeps costs low and fits React Native skills.

**Suggested stack**

| Part | Choice | Why |
| --- | --- | --- |
| Mobile app | React Native (Expo), Android first | One codebase, most Tanzanian users are on Android |
| Backend and database | Express (Node.js) with PostgreSQL (PostGIS, ltree) and Knex migrations | Tree queries, "near me" and geofence search; schema changes always go through backend migrations |
| Video and audio | YouTube links at first; later Cloudflare Stream or Mux | Avoids big storage and data costs early |
| Push notifications | Firebase Cloud Messaging | Free, works on Android and iOS |
| Location / attendance | Background geofencing (expo-location) only during service windows | Battery-friendly, private |
| Bible text | Bundled public-domain and CC files offline; API.Bible for licensed versions | Fast and offline-first |
| Admin web | Next.js dashboard for org admins | Big tables and reports are easier on a laptop |
| SMS / OTP | Africa's Talking | Local, cheap |

**Phases**

| Phase | Scope | Done when |
| --- | --- | --- |
| 1. MVP | Sign-up, Person and Church profiles, Mwanzo feed with sermon posts, Bible (KJV, WEB, Open Neno) with highlights, plans and quiz, Churches near me with schedules, follow and join | 5 to 10 pilot churches post every week |
| 2. Organizations | Organization profiles, level templates, units, roles, supervisor view, verification, Q/A tab | AGAPE or a TAG district runs its churches in the app |
| 3. Church operations | GPS attendance (75% rule) + usher entry, events and RSVP, live streaming, sermon series, member groups, reports | Pilot churches stop using paper attendance |
| 4. Growth | Giving with mobile money, licensed Bible versions (SUV, NKJV), group reading plans, SMS, web app | Revenue covers running costs |

**Start small:** the first pilot is AGAPE and TAG churches, plus Sabbath-observing churches the team knows. Learn from them, then open to all denominations.

## Decisions

| Question | Decision |
| --- | --- |
| Is Q/A its own tab? | Yes, its own tab from launch, named "Q/A". |
| First pilot | The app stays denomination-agnostic. Pilot with AGAPE and TAG, plus Sabbath-observing churches the team has links with. |
| Name | **Fukweni** ("at the coast"), matching the wave logo. Domain fukweni.com is registered. |
| Listing Jehovah's Witnesses and Latter-day Saints | No denomination is hard-coded or blocked. Any group that registers and meets the baseline rules appears in search. |
| Membership in two churches | Yes. A person can belong to several churches. |
| Revenue | Voluntary donations, a small fee on each *sadaka* paid in the app, and a small joining or subscription fee from churches. |
| Moderating disputed doctrine | Fukweni gives the tools (Bible, Q/A) and does not police theology. It enforces respect and removes un-Christian content or behaviour. |
| Organization levels | Organizations define their own levels; built-in templates are offered. |
| Attendance | No fixed service length. Given when the service ends, for members inside the church area for at least 75% of it. |
| Look and feel | Relaxing beach style with waves; light and dark mode. |

## Prototype files

| File | What it is |
| --- | --- |
| `index.html` | Clickable prototype. Open it in Chrome or Edge. Works offline (fonts need internet, otherwise system fonts are used). |
| `prototype/Main.dc.html` | Source of the prototype in Claude Design format (for editing on the Claude canvas). |
| `docs/Fukweni-Design-Document.md` | This document. |

The prototype uses sample data: churches, people, sermons and questions are invented, and only John 3 and Psalm 23 (KJV) have Bible text.

## Sources

- [Ecclesiastical polity (Wikipedia)](https://en.wikipedia.org/wiki/Ecclesiastical_polity)
- [Christianity in Tanzania (Wikipedia)](https://en.wikipedia.org/wiki/Christianity_in_Tanzania)
- [Catholic Church in Tanzania (GCatholic)](https://gcatholic.org/dioceses/country/TZ)
- [Evangelical Lutheran Church in Tanzania (Wikipedia)](https://en.wikipedia.org/wiki/Evangelical_Lutheran_Church_in_Tanzania)
- [Tanzania Lutheran Church plans major governance reform (The Citizen)](https://www.thecitizen.co.tz/tanzania/news/national/tanzania-lutheran-church-plans-major-governance-reform-5458252)
- [Anglican Church of Tanzania (Wikipedia)](https://en.wikipedia.org/wiki/Anglican_Church_of_Tanzania)
- [TAG cites peace as unique asset for worship progress (The Guardian, July 2024)](https://ippmedia.com/the-guardian/news/local-news/read/tag-cites-peace-as-unique-asset-for-worship-progress-2024-07-15-080827)
- [EAGT court record showing zones and provinces (TanzLII)](https://tanzlii.org/akn/tz/judgment/tzhc/2022/729/eng@2022-03-25/source)
- [How the Seventh-day Adventist Church is organized (adventist.org)](https://adventist.org/church/world-church/)
- [API.Bible Bibles and licensing](https://api.bible/bibles)
- [How to access Bible translations on API.Bible](https://care.api.bible/article/397-how-to-access-bible-translations-on-api-bible)
- [Open Neno: Maandiko Matakatifu 2024 (eBible.org)](https://ebible.org/details.php?id=swhonmm)
