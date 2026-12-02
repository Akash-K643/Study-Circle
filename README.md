# Study Circle

A mobile-friendly study space for Class 12 Boards, JEE Main and JEE Advanced. Its original Discord-inspired workspace has dark and light themes, class chat, a chapter tracker, Study Ledger, a private Gemini tutor, and a Google Drive study library.

## What is included

- **Chapter tracker:** Board chapters for Physics, Chemistry, Mathematics, and Computer Science; JEE chapters for Physics, Chemistry, and Mathematics. JEE chapter cards show the class level and whether the topic is shared by Main and Advanced. Signed-in users can choose their own tracker or view another member's checkmarks and linked task summaries; other members' trackers are read-only.
- **Chats:** An All Chat for every signed-in member and one-to-one chats. New Google display names appear in the member list automatically.
- **Private AI tutor:** Gemini answers questions using a Drive folder selected by the signed-in user. AI chat history is private to that user's account and never appears in class chats.
- **Google Drive library:** Connect a separate study Drive account, browse folders, preview supported files in the website, and open originals in Drive. The **Create exam folders** action sets up/reuses Boards, JEE Main, and JEE Advanced folders with subject subfolders. Nothing is uploaded or saved automatically: users press **Add to Drive** and choose the destination folder for every upload or generated note. New folders and new files are link-accessible by default, matching the requested sharing setup; file sharing can be unchecked before each upload.
- **Original themed workspace:** All views use an original server/channel-inspired layout with dark and light themes; it does not use Discord branding or copied assets.
- **Study Ledger:** The existing task timer, pause/resume history, subject summaries, CSV import/export, and reset flow. New tasks can be linked to an exam, subject, and chapter; they appear under that chapter in the tracker, where Start/Resume, Pause, and Finish control the same Ledger task. Exam and chapter links are included in CSV exports, while older CSV exports remain importable. Full Ledger records and timer history are private to each owner and synced to that account's Firestore record. The tracker publishes only linked task name, exam, subject, chapter, timer status, and focused duration to signed-in members. Unlinked tasks, exact dates/times, and event history are not shared. Resetting the Ledger clears its records and linked summaries without changing chapter checkmarks.
- **Open registration:** Anyone with the site URL and a Google account can sign up. Members can see other signed-in members' display names and profile photos.

The JEE lists cover Classes 11 and 12 because both are part of the entrance-exam syllabi. Board lists are Class 12. The tracker is a preparation checklist, not a substitute for the full exam notifications or school-specific syllabus.

## Firebase setup (required for Google sign-in, chat, and account sync)

GitHub Pages serves only static files. Firebase supplies Authentication and Firestore. The site includes a **Firebase setup** tab with the same checklist; chapter progress works locally until Firebase is configured.

1. Go to [Firebase Console](https://console.firebase.google.com/), create a project, and add a **Web app** using the `</>` button. Register the app and leave the setup page open for its configuration values.
2. In **Build → Authentication → Get started → Sign-in method**, select **Google**, enable it, choose a support email, and save.
3. In **Authentication → Settings → Authorized domains**, add the host serving the site, such as `yourname.github.io`. Add `localhost` for local testing. For `username.github.io/study-circle/`, the authorized host is still `username.github.io`.
4. In **Build → Firestore Database**, create a database. Choose a production-secured mode; the checked-in rules define the app's access.
5. In this folder, open `firebase-config.js`. Copy the web app values from Firebase's **SDK setup and configuration → Config** into the matching fields, replacing every `YOUR_...` placeholder. The web config is public client configuration, not a password. Never use or publish a service-account key or private key in this site.
6. Publish `firestore.rules` to this same Firebase project. Install and sign in to the Firebase CLI if needed, then run these commands from this folder:

   ```sh
   npm install -g firebase-tools
   firebase login
   firebase use --add
   firebase deploy --only firestore:rules
   ```

   When prompted by `firebase use --add`, select the project you created above. `firebase.json` maps the rules file. Do not use permissive test rules; these rules allow signed-in members to read chapter progress and limited linked-task summaries, while full Ledger records are owner-only and private chat messages are limited to their two participants.
7. Publish the folder with GitHub Pages, then open its HTTPS URL and press **Continue with Google**. The first successful sign-in creates your profile; classmates who sign up will appear in the sidebar automatically.

If sign-in reports `auth/unauthorized-domain`, add the exact host from the browser address bar to **Authorized domains** and try again. If chat or syncing reports `permission-denied`, confirm that Firestore rules were deployed to the same project ID as `firebase-config.js`.

This app deliberately has open registration, not a friend-only allowlist. Firebase rules permit any authenticated Google user who can reach the site to join. Every signed-in member can view the chapter checkmarks and linked task summaries of every other member, so share the URL only with the intended class. Full Study Ledger records and AI chat history remain visible only to their owner. All Chat is readable by signed-in members; private class chat history is readable only by its participants. Messages cannot be edited or deleted from this version.

## Gemini tutor and Google Drive setup (optional)

The Drive/Gemini features use a separate Cloudflare Worker backend. The static website never contains the Gemini API key, Google OAuth client secret, or Drive refresh token. The Worker validates Firebase sign-in, stores each Drive refresh token encrypted in Cloudflare D1, and removes/revokes it when the user disconnects. Configure the Worker and Google APIs before enabling these features.

1. In Google Cloud Console, enable the **Google Drive API** and create a Web application OAuth client. Add the exact website origin under **Authorized JavaScript origins**. Configure the OAuth consent screen and test users as needed. The app requests Drive read and file-write scopes; Drive read access is sensitive and can require Google verification for public use.
2. In [Google AI Studio](https://aistudio.google.com/), create a Gemini API key. Check that the selected model and your account/region have a free quota; availability and limits can change.
3. Create a Cloudflare account and D1 database. From this folder, run:

   ```sh
   cd worker
   npm install
   npx wrangler login
   npx wrangler d1 create study-circle-tokens
   ```

   Copy the returned database ID into `worker/wrangler.toml`. Set `FIREBASE_PROJECT_ID`, `APP_ORIGIN` (scheme and host only, no path or trailing slash), and `GOOGLE_CLIENT_ID` there. Set `GEMINI_MODEL` and `AI_DAILY_LIMIT` if needed.
4. Apply the schema and set the Worker secrets. Generate the encryption key locally with Node; never commit or share its output:

   ```sh
   npm run db:remote
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put TOKEN_ENCRYPTION_KEY
   npm run deploy
   ```

   Paste each secret only into the command prompt when requested. Cloudflare's free plan and D1 limits can change. Google may also expire a refresh token or require consent again; disconnect and reconnect if that happens.
5. In `study-tools-config.js`, set `apiBaseUrl` to the deployed Worker URL and `googleClientId` to the OAuth client ID. These are public identifiers, not secrets. Publish the current `firestore.rules` to Firebase; this includes owner-only rules for AI chat history. Then publish the static site.

The library previews PDFs, images, text files, Google Docs, and Google Sheets as PDF where supported; unsupported formats still have an **Open in Google Drive** link. AI context supports PDFs, PNG/JPEG/WebP images, text/Markdown/CSV, Google Docs, and Google Sheets in the selected folder's immediate contents. A request can use at most six supported files and a 12 MB total PDF/image payload; uploads are limited to 15 MB per file. The Worker defaults to 30 AI questions per user per day; Gemini may enforce lower quotas.

The Google Drive account connection and its file browser are private to the Study Circle account that connected it. New folders and added files are set to **Anyone with the link** by default, so anyone who obtains their links may view them; uncheck the option for an individual file to keep it private. Generated PDFs use browser-side PDF generation rather than ReportLab so the no-billing setup does not require a Python server. The Worker defaults to 30 AI questions per account and 60 across all accounts per day to limit free-tier usage; configure `AI_DAILY_LIMIT` and `AI_GLOBAL_DAILY_LIMIT` in `worker/wrangler.toml` as needed.

## Publish with GitHub Pages

1. Push the contents of this folder to the GitHub repository that will host the site.
2. In the repository, open **Settings → Pages**, choose the branch and folder containing `index.html`, and save.
3. Add the resulting `*.github.io` host to Firebase's authorized domains, then reload the deployed site.

The site uses browser ES modules and the Firebase JavaScript SDK from Google's CDN, so it must be served over HTTP(S); opening `index.html` directly as a `file://` URL is not supported. No npm build step is required.

## Syllabus references

The bundled chapter list was assembled from the latest official syllabi available when this version was prepared:

- [CBSE 2026–27 curriculum](https://cbseacademic.nic.in/curriculum_2027.html)
- [JEE Main 2027 syllabus](https://jeemain.nta.nic.in/document/syllabus-2027/)
- [JEE Advanced syllabus page](https://jeeadv.ac.in/syllabus.html) and [2026 syllabus PDF](https://jeeadv.ac.in/documents/jee-advanced-2026-syllabus.pdf). The 2027 page had not published its syllabus yet.

Review the syllabus links when exam bodies publish updates. The app keeps the chapter data in `syllabus.js` so it can be revised without changing the tracker.

## Existing Study Ledger notes

The timer records start, pause, resume, and finish events with local-time display and ISO timestamps. CSV import merges by task ID and supports earlier Study Ledger exports; CSV export includes subjects and timer event history. Browser local storage is used for offline availability, and signed-in accounts sync their own records to Firestore. Export CSV to keep a portable backup.
