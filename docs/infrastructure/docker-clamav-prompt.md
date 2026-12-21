# Prompt: set up Docker and the ClamAV virus scanner

Open a terminal in `D:\PROJECTS\PROFF\fukweni`, start `claude`, and paste the text below.

---

Help me set up Docker Desktop and the ClamAV virus scanner for Fukweni on this Windows PC. I am new to Docker, so explain each step in simple English and wait for me when I must click something myself.

1. Check if Docker Desktop is installed (`docker --version`). If not, tell me where to download it (docs.docker.com/desktop/setup/install/windows-install), which options to choose (WSL 2), and that I may need to restart Windows. Do not install anything without asking me.
2. When Docker is running, go to the `backend` folder and start only the scanner: `docker compose up -d clamav`. It uses `backend/docker-compose.yml`, which already listens on 127.0.0.1 only.
3. The first start downloads the virus list. Check `docker compose ps` every minute until clamav says "healthy" (3 to 5 minutes).
4. Tell me which lines to set in `backend/.env` (I will edit it myself; never edit or print my .env): `UPLOADS_ENABLED=on`, `MALWARE_SCAN=clamd`, `CLAMD_HOST=127.0.0.1`, `CLAMD_PORT=3310`.
5. After I restart the API (`npm run dev` in backend), prove it works: upload the harmless EICAR test file through the app or API. It must be refused as a virus. Then upload a normal photo; it must become ready.
6. Explain how to stop it (`docker compose stop clamav`) and that it starts again by itself when Docker Desktop opens.

Rules: do not commit or push. Do not change docker-compose.yml security settings (keep 127.0.0.1). Do not turn off the scanner or lower any upload check to make something work. Never print secrets.
