# Deploying AudQuiz to a VPS

`deploy.sh` sets up and updates AudQuiz on an Ubuntu server with nginx in front. It checks for Node (through nvm),
PostgreSQL, nginx and certbot, and offers to install anything that is missing. It was written for Ubuntu 26.04.

## Before the first run

**A domain.** Create a DNS `A` record (e.g. `quiz.example.com`) pointing at the server's IP address. HTTPS can only be
set up once it points there.

## First run

```bash
git clone https://github.com/NightScript370/AudQuiz.git ~/AudQuiz
cd ~/AudQuiz
./deploy.sh
```

The script:

1. Checks for curl, nvm/Node (20 or newer), PostgreSQL, nginx and certbot, and **asks before installing** anything missing.
2. **Asks for the domain.** Picks port 3000 for AudQuiz (asks for another if it's taken).
3. Creates the `audquiz` database and database user with a **random password**, and writes `.env` (readable only by you).
4. Installs, builds and applies the database changes.
5. Creates the `audquiz` systemd service (starts on boot, restarts if it crashes) and checks that it answers.
6. Adds an nginx site for the domain (live game connections, 20 MB uploads), checks nginx's configuration before
   reloading it (other sites on the server are not touched), then **asks** to get an HTTPS certificate with certbot.

It asks for your sudo password when a step needs it. Run it as your normal user, not root.

## Updating

Push the new code to GitHub, then on the VPS:

```bash
cd ~/AudQuiz && ./deploy.sh
```

It pulls, installs, applies new database changes, rebuilds and restarts. Your `.env`, nginx site and HTTPS
certificate are kept. Players in a running game are disconnected by the restart, so update between games.

## Everyday commands

| What | Command |
| --- | --- |
| Live log | `sudo journalctl -u audquiz -f` |
| Restart | `sudo systemctl restart audquiz` |
| Status | `systemctl status audquiz` |

## Backups

Everything that matters is the database and the `uploads/` folder:

```bash
pg_dump "$(grep ^DATABASE_URL ~/AudQuiz/.env | cut -d'"' -f2 | sed 's/?.*//')" > audquiz-$(date +%F).sql
tar czf audquiz-uploads-$(date +%F).tgz -C ~/AudQuiz uploads
```

## Bringing quizzes over from another machine

The VPS already has the tables (the first run created them), so copy only the data. On the old machine, running the
same version of the code:

```bash
pg_dump --data-only --exclude-table=_prisma_migrations "<old DATABASE_URL>" > audquiz-YYYY-MM-DD.sql
```

Copy that file and the `uploads/` folder to the VPS, then:

```bash
psql "$(grep ^DATABASE_URL ~/AudQuiz/.env | cut -d'"' -f2 | sed 's/?.*//')" < audquiz-YYYY-MM-DD.sql
cp -r uploads/* ~/AudQuiz/uploads/
sudo systemctl restart audquiz
```

Do this right after the first run, before anyone creates quizzes on the VPS.

## Signing in with GitHub

Accounts use a GitHub OAuth App. Create one at https://github.com/settings/developers → **New OAuth App**:

- Homepage URL: your address, e.g. `https://quiz.example.com`
- Authorization callback URL: `https://quiz.example.com/api/auth/github/callback`

`./deploy.sh` asks for its Client ID and a client secret (and your GitHub email, for `ADMIN_EMAIL`) when `.env`
doesn't have them yet. Sign in once with your own GitHub account afterwards: every quiz made before accounts that
nobody has added to an account moves to yours, and your account becomes an admin: open **Admin** from the account
menu (or `/admin`) to approve public quizzes and change limits. Never set `DEV_LOGIN` on the server.

Public quizzes now wait for your approval before they're listed; those that were public before this stay listed.
The free limits (`FREE_QUIZ_LIMIT`, `FREE_STORAGE_MB`, `FREE_LIVE_GAMES`, `ANON_LIVE_GAMES_PER_IP`) have
defaults and can be set in `.env` (restart AudQuiz afterwards).

## Legal pages

`./deploy.sh` asks for your name (or company) and a public contact email for the Terms, Privacy and Copyright
pages (`LEGAL_NAME` and `CONTACT_EMAIL` in `.env`). Both are shown publicly. To get the US DMCA "safe harbor" for
files people upload, register that contact as your designated agent with the US Copyright Office
(https://dmca.copyright.gov, a small fee, renewed every 3 years).

## Changing settings later

- `MAX_UPLOAD_MB` in `.env`: also change `client_max_body_size` in `/etc/nginx/sites-available/audquiz`
  (the script writes that file only once, because certbot edits it), then `sudo systemctl reload nginx`.
- Another domain: change `PUBLIC_URL` in `.env` and `server_name` in the nginx site, then run
  `sudo certbot --nginx -d <new-domain> --redirect` and restart AudQuiz.
