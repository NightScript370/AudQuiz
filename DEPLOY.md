# Deploying AudQuiz to a VPS

`deploy.sh` sets up and updates AudQuiz on an Ubuntu server with nginx in front. It was written for **myVPS**
(Ubuntu 26.04, nvm with Node 26, PostgreSQL 18, nginx and certbot already installed), but it checks for each of those
and offers to install anything that is missing.

## Before the first run

1. **A domain.** Create a DNS `A` record (e.g. `quiz.example.com`) pointing at the VPS's IP address. HTTPS can only be
   set up once it points there.
2. **Access to the GitHub repository from the VPS.** For a private repository, the simplest is a deploy key:
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/audquiz_deploy -N ""
   cat ~/.ssh/audquiz_deploy.pub
   ```
   Add the printed key under the repository's **Settings → Deploy keys** (read-only is enough), then add to
   `~/.ssh/config` on the VPS:
   ```
   Host github-audquiz
       HostName github.com
       User git
       IdentityFile ~/.ssh/audquiz_deploy
   ```

## First run

```bash
git clone git@github-audquiz:<your-account>/AudQuiz.git ~/AudQuiz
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

## Changing settings later

- `MAX_UPLOAD_MB` in `.env`: also change `client_max_body_size` in `/etc/nginx/sites-available/audquiz`
  (the script writes that file only once, because certbot edits it), then `sudo systemctl reload nginx`.
- Another domain: change `PUBLIC_URL` in `.env` and `server_name` in the nginx site, then run
  `sudo certbot --nginx -d <new-domain> --redirect` and restart AudQuiz.
