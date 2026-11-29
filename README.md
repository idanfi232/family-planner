# family-planner

A shared family planner (Hebrew, RTL): weekly schedule with recurring events, a to-do tracker, shopping list and pantry, and a personal finances/assets tab. Built with React, Vite and Tailwind CSS, with Firebase (Google sign-in and Firestore) as the backend.

## Setup

Create a `.env` file with the Firebase web config and the allowed sign-in emails:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_AUTHORIZED_EMAILS=first@example.com,second@example.com
# Optional: Telegram notifications when schedule events are added or changed
VITE_TELEGRAM_BOT_TOKEN=...
VITE_TELEGRAM_CHAT_ID=... # או: email1@gmail.com=chat_id1,email2@gmail.com=chat_id2 (מי שביצע את השינוי לא מקבל הודעה)
```

## Commands

```bash
npm install
npm run dev      # start the dev server
npm run build    # production build to dist/
npm run preview  # serve the production build
npm run lint     # run oxlint
```
