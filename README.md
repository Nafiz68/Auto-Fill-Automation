# AI Google Form Autofill Tool with Playwright
![Auto-Fill](Auto-Fill.png)
An AI-powered Google Form autofiller built with:
- Frontend: HTML, CSS, Vanilla JS
- Backend: Node.js + Express
- Automation: Playwright
- AI: Groq API

## Features

- Input Google Form URL and user profile data
- Reads visible form questions using Playwright
- Detects likely field types (`text`, `radio`, `checkbox`, `dropdown`)
- Uses Groq to map questions to best answers
- Autofills form fields in a real Chromium window (`headless: false`)
- Stores profile data in `data.json` and auto-loads it on the frontend
- Fallback mapping when AI key or API fails

## Project Structure

- `server.js`
- `automation.js`
- `ai.js`
- `public/index.html`
- `public/styles.css`
- `public/script.js`
- `data.json`

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Install Playwright browser binaries:
   ```bash
   npx playwright install chromium
   ```
3. Create environment file from example:
   ```bash
   copy .env.example .env
   ```
4. Open `.env` and set your `GROQ_API_KEY`.

## Run

```bash
npm start
```

Then open:

- http://localhost:3000

## API

### POST `/autofill`

Request body:

```json
{
  "formUrl": "https://docs.google.com/forms/...",
  "name": "Jane Doe",
  "email": "jane@example.com",
  "phone": "+1 555 123 4567",
  "customAnswer": "I am excited to apply because..."
}
```

## Notes

- Google Forms DOM can vary. This implementation uses robust selectors and fallbacks.
- If AI fails, the server uses default keyword-based mapping and first-option fallback for option inputs.

## If Google Says "Browser Not Secure"

Use normal Chrome with remote debugging and let the app attach to it:

1. Close all existing Chrome windows.
2. Start Chrome with remote debugging (PowerShell):
   ```powershell
   & "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="$env:USERPROFILE\chrome-cdp-profile"
   ```
3. Sign in to Google manually in that Chrome window.
4. In `.env`, set:
   ```env
   CHROME_CDP_URL=http://127.0.0.1:9222
   ```
5. Start this project with `npm start` and run autofill again.

This avoids logging in through a Playwright-launched sign-in page and is usually more reliable for restricted Google Forms.
