# Host a project on the company VPS

Use this when you put a new app on the same server as the assessment tool, TMS, or HRMS.

One project needs four things of its own. Do not reuse these from another app.

| What | Why | Example for this assessment app |
|---|---|---|
| Subdomain | The address people open | `screening.tfshrms.cloud` |
| Folder | Where the code lives on the server | `/var/www/transform-assessment` |
| Port | The number the app listens on | `3000` (only if nothing else uses it) |
| Database | Where this app saves its data | `transform_assessment` |

Fill this in before you start, and keep it next to you:

```
App name:
GitHub URL:
Subdomain:
Folder:
Port:
Database name:
Database user:
```

You also need the VPS SSH login. Ask the person who already hosts the other apps. Do not guess a port or a folder.

## Words you will see

- **Subdomain** — the extra name in front of the domain. `screening` in `screening.tfshrms.cloud`.
- **Nginx** — the program that receives the website address and sends the visitor to the app.
- **Port** — a door number on the server. The browser talks to Nginx. Nginx talks to the app on this number.
- **PM2** — keeps the app running after you close the SSH window.

## 1. See what is already on the server

SSH into the VPS, then run:

```bash
pm2 list
sudo ss -tlnp
sudo nginx -T | grep server_name
```

Write down every subdomain and every port you see. Your new project must use a new subdomain, a new folder, a new port, and a new database.

## 2. Point the subdomain at the VPS

1. Log in to Hostinger hPanel.
2. Open **Domains** → your domain → **DNS / Nameservers**.
3. Click **Add record**.
4. Type: **A**
5. Name: only the first part, such as `screening` (not the full address).
6. Points to: the VPS IP. You can click the server icon and choose the VPS.
7. Save.

Wait a few minutes, then on your computer run:

```bash
ping screening.tfshrms.cloud
```

The reply must be the VPS IP. If the domain’s DNS is not in Hostinger, add this same A record wherever the DNS is managed.

## 3. Put the code in a new folder

On the VPS:

```bash
sudo mkdir -p /var/www
sudo chown $USER:$USER /var/www
cd /var/www
git clone https://github.com/ummehabibasiddiquie/transform-assessment.git transform-assessment
cd transform-assessment
```

For a different project, change the GitHub URL and the folder name. Never clone into the assessment, TMS, or HRMS folder.

Check Node. This app needs Node.js 20 or newer.

```bash
node -v
```

If `node` is missing or older than 20, install Node 20 before you continue.

## 4. Create the environment file

```bash
cp .env.example .env
nano .env
```

Set these. Use the new database and the real https address.

```
DATABASE_URL="mysql://DATABASE_USER:DATABASE_PASSWORD@127.0.0.1:3306/DATABASE_NAME"
AUTH_SECRET="paste-a-long-random-string"
APP_URL="https://screening.tfshrms.cloud"
```

`APP_URL` is the address that goes into candidate emails. It must be the public https address, with no slash at the end.

If this app sends email, also set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM`.

Create the MySQL database before the next step. On the VPS:

```bash
sudo mysql
```

```sql
CREATE DATABASE transform_assessment CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'transform_user'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON transform_assessment.* TO 'transform_user'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

Use a new database name for a new project. Do not point a new app at `transform_assessment` or at the TMS or HRMS database.

Make a secret for `AUTH_SECRET`:

```bash
openssl rand -base64 32
```

Paste the result into `.env`. Never commit `.env`. It stays only on the server.

## 5. Install, create the tables, and build

From the project folder:

```bash
npm install
npm run setup
npm run build
```

`npm run setup` creates the tables and the demo staff accounts. On a real site, change those demo passwords before candidates use it. The accounts are listed in `README.md`.

## 6. Keep the app running

```bash
sudo npm install -g pm2
pm2 start npm --name transform-assessment -- start
pm2 save
pm2 startup
```

`pm2 startup` prints another command. Copy that command, run it, then run `pm2 save` again.

If port 3000 is already taken, start on a free port instead:

```bash
pm2 start npm --name transform-assessment -- start -- -p 3001
```

Use that same port in Nginx in the next step. Check that the app answers:

```bash
curl -I http://127.0.0.1:3000
```

Change `3000` if you chose another port.

## 7. Tell Nginx which address opens this app

Create the site file:

```bash
sudo nano /etc/nginx/sites-available/transform-assessment
```

If the `sites-available` folder does not exist, use `/etc/nginx/conf.d/transform-assessment.conf` instead, and skip the `ln -s` command below.

Paste this. Change the address and the port to the ones you wrote down.

```nginx
server {
    listen 80;
    server_name screening.tfshrms.cloud;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

Turn the site on:

```bash
sudo ln -s /etc/nginx/sites-available/transform-assessment /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

`nginx -t` must say the test is successful. If it shows an error, fix the file before you reload. A bad reload can disturb the other sites.

## 8. Turn on HTTPS

```bash
sudo certbot --nginx -d screening.tfshrms.cloud
```

Open `https://screening.tfshrms.cloud` in a browser. You should see the app’s login page.

## When the code changes later

On the server, inside that app’s folder only:

```bash
cd /var/www/transform-assessment
git pull
npm install
npx prisma generate
npx prisma db push
npm run build
pm2 restart transform-assessment
```

`prisma db push` adds any new database columns. It keeps existing candidates and assessments. Do not run `npm run db:reset`.

Keep the `uploads` folder. Candidate zips and documents are also copied to OneDrive **CAT Files**. `git pull` does not remove the `uploads` folder. Do not delete the project folder and clone again, or files that exist only on the server disk are lost. To keep uploads outside the project folder, set `UPLOADS_DIR` in `.env`, for example `UPLOADS_DIR="/var/lib/transform-assessment/uploads"`.

Do this for the app you changed. Do not restart the other apps unless you meant to.

## Before you say it is done

- The new address opens in the browser.
- The other sites still open: assessment, TMS, and HRMS.
- `pm2 list` shows this app as `online`.
- `.env` is on the server and was not committed to GitHub.
