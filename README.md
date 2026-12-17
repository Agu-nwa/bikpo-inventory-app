# Bikpo Inventory Management App

A deployment-training application built with React, Vite, Express, and PostgreSQL.

## Features
- Admin and staff authentication
- Admin product create, edit, and delete
- Product and stock listing
- Staff order placement
- Stock deduction in a database transaction
- Order history (admins see all orders; staff see their own)
- Database-backed health endpoint

> Training project: use fictional data. It is not audited production software. Before real-world use, add HTTPS, stronger session handling, CSRF protections if using cookies, automated tests, migrations, backups, monitoring, and a security review.

## Architecture

Browser -> Nginx :80 -> React static build
                       |
                       +-- `/api/*` -> Express :3000 -> PostgreSQL :5432

The backend listens on `0.0.0.0:3000`, but the EC2 security group should not expose port 3000 publicly. Nginx proxies requests locally.

## Requirements
- Ubuntu EC2
- Node.js 22 LTS and npm
- PostgreSQL 16 or 17
- Nginx

## 1. Copy the project to EC2

Upload and extract this ZIP, then enter the project directory:

```bash
unzip bikpo-inventory-app.zip
cd bikpo-inventory-app
```

## 2. Configure PostgreSQL

Create a dedicated login role and database. Run:

```bash
sudo -u postgres psql
```

At the `postgres=#` prompt:

```sql
CREATE ROLE bikpo_app WITH LOGIN;
\password bikpo_app
CREATE DATABASE bikpo_inventory OWNER bikpo_app;
\q
```

Apply the schema (replace the host/IP if your database is on another host):

```bash
psql "host=127.0.0.1 port=5432 dbname=bikpo_inventory user=bikpo_app" \
  -W -v ON_ERROR_STOP=1 -f database/init.sql
```

The schema creates the tables and adds three sample products. Keep PostgreSQL private; do not open port 5432 to the internet.

## 3. Configure the backend

```bash
cd backend
cp .env.example .env
openssl rand -hex 32
nano .env
```

Set:
- `PORT=3000`
- `DATABASE_URL=postgresql://bikpo_app:URL_ENCODED_PASSWORD@127.0.0.1:5432/bikpo_inventory`
- `JWT_SECRET=` the output of `openssl rand -hex 32`
- `ADMIN_EMAIL=` the initial admin login email
- `ADMIN_PASSWORD=` a unique password of 10–72 characters

If the database password contains URL-reserved characters, percent-encode them in `DATABASE_URL`. Do not share or commit `.env`.

Install and test the backend:

```bash
npm install
node --check src/server.js
npm start
```

In another terminal:

```bash
curl -i http://127.0.0.1:3000/api/health
```

Expected response: HTTP 200 and `{"status":"ok"}`. Stop the foreground process with Ctrl+C after testing.

## 4. Run the backend with systemd

Create the service:

```bash
sudo nano /etc/systemd/system/bikpo-inventory-api.service
```

Use this unit, adjusting `User`, `Group`, and `WorkingDirectory` if your project is elsewhere:

```ini
[Unit]
Description=Bikpo Inventory API
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=ubuntu
Group=ubuntu
WorkingDirectory=/opt/bikpo-inventory-app/backend
EnvironmentFile=/opt/bikpo-inventory-app/backend/.env
ExecStart=/usr/bin/node /opt/bikpo-inventory-app/backend/src/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Important: if you deploy under a different Linux account (for example `Bikpo`), replace `ubuntu` with that account. Ensure that account can read `.env` and the project files.

Then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now bikpo-inventory-api
sudo systemctl status bikpo-inventory-api
sudo journalctl -u bikpo-inventory-api -f
```

## 5. Build the frontend

From the project root:

```bash
cd frontend
npm install
npm run build
```

Vite creates `frontend/dist`.

## 6. Configure Nginx

Copy the frontend build to a dedicated document root:

```bash
sudo mkdir -p /var/www/bikpo-inventory
sudo cp -a dist/. /var/www/bikpo-inventory/
sudo chown -R www-data:www-data /var/www/bikpo-inventory
```

Create `/etc/nginx/sites-available/bikpo-inventory`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name _;

    root /var/www/bikpo-inventory;
    index index.html;

    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

Enable and test the site:

```bash
sudo ln -s /etc/nginx/sites-available/bikpo-inventory /etc/nginx/sites-enabled/bikpo-inventory
sudo nginx -t
sudo systemctl reload nginx
```

If the default site conflicts, disable its symlink after checking it:
`sudo unlink /etc/nginx/sites-enabled/default`

Visit `http://YOUR_EC2_PUBLIC_DNS_OR_IP/`.

## 7. Security group
- Allow inbound TCP 80 from the intended client networks (for a public demo, `0.0.0.0/0`).
- Do not expose TCP 3000 or 5432 publicly.
- Prefer SSM Session Manager for administration.
- Add HTTPS before using real credentials over an untrusted network.

## 8. Useful checks

```bash
sudo systemctl status postgresql
sudo systemctl status bikpo-inventory-api
sudo systemctl status nginx
sudo ss -lntp
curl -i http://127.0.0.1/api/health
sudo journalctl -u bikpo-inventory-api --since "10 minutes ago"
```

## Project structure

```text
bikpo-inventory-app/
├── backend/
│   ├── .env.example
│   ├── package.json
│   └── src/server.js
├── database/
│   └── init.sql
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── src/main.jsx
│   └── src/style.css
└── README.md
```
