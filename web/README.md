# web/ — the website (Next.js + Tailwind)

Pages:
- `/` GPU list (Available / Booked until HH:MM / Offline), pick 1/2/4 hours, Book & pay
- `/login` email + password via Supabase Auth
- `/bookings` your bookings
- `/bookings/[id]` pay, "starting…", notebook link, countdown, 10/5-minute warnings,
  Extend 1 hour, download files, refund info

Run (in PowerShell on Windows):
```powershell
cd C:\folder1\web
copy .env.example .env.local    # then fill in the values
npm install
npm run dev                     # http://localhost:3000
```

Code map: `src/app/*` = pages, `src/components/*` = the UI pieces, `src/lib/api.ts` = calls
to the backend, `src/lib/checkout.ts` = Razorpay / fake payment, `src/lib/supabase.ts` = login.
