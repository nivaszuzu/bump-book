# Bump Book

One mobile-friendly journal for pregnancy, planning, and newborn care.

- **Today** shows the pregnancy week, growth stage, nutrition notes, and care guidance for the date you select. Switch the profile to postpartum to see a newborn summary.
- **Track** has a one-tap kick counter, contraction sessions, and a separate daily walking stopwatch with time and distance charts. Prenatal exercise includes guided movements and an adjustable workout queue with countdowns and sound cues.
- **Memories** keeps photos, milestones, letters, and birth records. Choose which of your photos, stories, and events go in the A4 gift book.
- **Care** brings together appointments, reminders, keepsake letters, and a weekly weight chart. The chart reports recorded changes in kilograms between consecutive pregnancy weeks.
- **Arcade** includes 900 playable challenges with solo and couples options, plus 100 ideas to try together.
- **Baby** records feeds, diapers, sleep, growth, milestones, and immunizations, with a trend chart for each. Start or stop feed and sleep timers from the tracker.

## Run with Docker

Extract the ZIP and open a terminal at the folder containing `compose.yaml`. Copy `.env.example` to `.env` and set `BLOOM_PASSWORD` to a unique password of at least 12 characters. Run the following command.

```sh
docker compose up -d --build
```

Open `http://localhost:8088`. To use the same journal from another device on your private network, open `http://SERVER-IP:8088` and enter the same password. The `bloom-data` volume stores the records through container replacements.

## Publish to GitHub and install on TrueNAS

1. Put the contents of this folder, including the hidden `.github` folder, in a new GitHub repository. A push to `main` runs the container checks and publishes a `:main` image. Push a release tag such as `v1.0.0` for an image with a matching version tag. The workflow targets Linux x86-64. [GitHub container publishing](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)
2. Create or select the dataset at `/mnt/Nivas office nas/App_config/bumpbook` and give the app access to it. If `Nivas office nas` is a share label rather than the pool name, use the exact mounted path shown by **Storage → Datasets**.
3. On TrueNAS SCALE 24.10 or later, open **Apps → Discover → Install via YAML**. Paste `truenas.compose.yaml` and set a strong password. It uses the Bump Book `:main` image, with host port `2549` mapped to port `8080`. If you publish a fork, use your own registry image with the same tag. [TrueNAS custom apps](https://apps.truenas.com/managing-apps/installing-custom-apps/#installing-via-yaml)
4. When using an HTTPS reverse proxy, set `BLOOM_COOKIE_SECURE: "true"` and set `BLOOM_PUBLIC_ORIGIN` to the external origin, such as `https://bloom.example.net`. Use the HTTPS address on your devices. Keep the HTTP port on the private network.

### Update an existing TrueNAS installation

If your installed app uses an image with `@sha256:`, open **Apps → Installed**, select Bump Book, and click **Edit** once. Replace only the image line with `image: ghcr.io/nivaszuzu/bump-book:main` and save. Keep your existing settings and dataset mount.

Under **Apps → Configuration → Settings**, enable **Check for docker image updates**. After TrueNAS detects a new Bump Book image, select the installed app and choose **⋮ → Update**. The same YAML works for later updates. [TrueNAS custom app updates](https://apps.truenas.com/managing-apps/managing-installed-apps/#managing-custom-apps) · [Image update checks](https://apps.truenas.com/getting-started/initial-setup/#monitoring-for-image-updates)

For an optional GitHub Pages demo, set **Settings → Pages → Source** to **GitHub Actions** and run **Publish optional browser-only demo**. This publishes only `public/`. Pages stores records per browser, and the self-hosted setup provides shared storage and integrations. Use sample records for public demos and the private server for household records. [GitHub Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Mobile and reminders

Open `http://SERVER-IP:2549` in your mobile browser and use its **Add to Home Screen** or **Install** action. The browser-only edition can open offline after its first successful visit. The shared journal needs a connection to the server.

Use **Stopwatch, countdown & reminders** inside walking, workouts, activity logs, movement and contraction logs, and the newborn feed and sleep trackers. These shared timers run alongside the log. Open **Timers** on either signed-in phone to stop a shared timer or an ongoing log session. Walking and workout tracking pause when you leave those screens.

On each iPhone, open the HTTPS address in Safari, add Bump Book to the Home Screen, and reopen it from its icon. Under **Timers → Phone notifications**, enable alerts on that device. Alerts can show timer names and times while the app is closed. Tap one to open Timers and stop a forgotten session. Calendar and medication task alerts depend on the connected calendar or task app. [Web Push on iPhone](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

For automatic walking distance, open the app over HTTPS and allow location access when you start a walk with GPS. Keep the app visible during the walk. The journal stores the time and estimated distance, and GPS points are discarded. You can also use the stopwatch without GPS or enter a walk manually. Workout sounds and countdown cues are designed to run with the app open.

## Connect your TrueNAS Mealie

1. Create a Mealie API token for the household that holds the meal plan. Use the address that the Bump Book container on TrueNAS can reach. [Mealie API guide](https://mealie.io/documentation/getting-started/api-usage/)
2. Sign in to Bump Book and open **Settings → Server integrations → Mealie**. Enter the base URL without `/api` and the API token, then save the connection.
3. Open **Track → Meals and nutrition** and select the date. Bump Book brings in the scheduled recipes and any recipe nutrition Mealie supplies. Review meal servings and update your logged portion as needed. Open **Set personal daily targets** to enter the goals you want to compare.

When logging a meal by hand, open **Get nutrition from Mealie** inside the meal form. Select a recipe and enter your portion. Available nutrients fill blank fields.

Mealie recipe nutrition is read per serving. Missing values display as unavailable. The upstream standard recipe fields include calories, protein, carbohydrates, fat, and fibre. If you maintain recipe extras for folate, iron, and calcium, use the keys `folate`, `iron`, and `calcium` with explicit units such as `80 µg`, `2 mg`, and `120 mg` per serving. Meal plans and nutrition remain editable in Bump Book. [Mealie nutrition fields](https://github.com/mealie-recipes/mealie/blob/mealie-next/mealie/schema/recipe/recipe_nutrition.py)

## Connect Radicale and DAVx⁵

1. In Radicale, identify or create a writable calendar for events and a writable task list. A collection configured for both VEVENT and VTODO may use the same URL in both settings. [Radicale documentation](https://radicale.org/v3.html)
2. Sign in to Bump Book and open **Settings → Server integrations → Radicale**. Enter the full collection URLs and the Radicale username and password, then save the connection. Enter one collection URL if you only sync one type of item.
3. Open **Care → Reminders**. **Send to Radicale** publishes an appointment as a calendar event or a reminder as a task. Send it again after editing to update the same Radicale entry. **Read Radicale calendar** shows records from the connected collections.
4. On Android, install DAVx⁵ and a supported tasks app such as Tasks.org, jtx Board, or OpenTasks. In DAVx⁵, add your Radicale account using its reachable server URL and your login. Refresh the CalDAV collections, enable the calendar and task list, and run sync. Open your calendar app for events and your tasks app for reminders. [DAVx⁵ accounts](https://manual.davx5.com/accounts_collections.html) · [DAVx⁵ tasks](https://manual.davx5.com/tasks_notes.html)

For medication, edit a schedule under **Track → Supplements and medication** and set **Daily task reminders** to **Send to Radicale Tasks**. Each scheduled time gets a recurring daily task. Edit times or switch off reminders from that same screen.

The **Daily supplement doses** card checks Radicale for completions on the selected date. Use **Refresh task completions** after syncing your mobile tasks to check again. An imported dose shows **Completed in Tasks** and the time it was marked, when available. Some clients advance a recurring task to its next date without syncing a completion record. Bump Book needs a completion record for the specific task occurrence to add it to the dose history.

The self-hosted app saves these settings on the server separately from the journal, so the JSON journal export excludes credentials. TrueNAS dataset snapshots include the settings. Existing environment variable settings act as defaults until a connection is saved in the app. Resetting a saved connection restores those defaults if present. Use the HTTPS app address when entering credentials remotely.

## Connect Immich photos and videos

In Immich, create an API key with **asset.read** and **asset.view**. In Bump Book, open **Settings → Immich photos and videos** and enter the Immich server address that the TrueNAS Bump Book container can reach, along with the key. Save and test the connection. Use **Choose from Immich** alongside the photo field to browse by date and attach photos or videos.

Immich attachments stay in Immich and are loaded through Bump Book when you view or print an entry. Journal exports keep the attachment references. Keep Immich backups with your journal backups to preserve the linked originals. Device photo uploads are embedded in the journal.

## Print a gift book

Open **Care → Keepsakes** and choose **Open full A4 gift book**. Select the photos, stories, letters, birth entries, and events you want to include. Choose **Print / Save as PDF** and select **Save as PDF** or your printer in the device’s print dialog.

## Back up or move an existing journal

Use **Settings → Backups → Export backup** and keep the JSON somewhere private. The export includes photos and excludes integration credentials. For automatic server backup, schedule TrueNAS snapshots of your private dataset. Start one Bump Book container per dataset. Each setup uses one shared household journal with a shared password.

For records from the original ZIP, export from its **Settings**, then restore that JSON in this version. Journal entries, reminders, and groceries carry over. Undated check-ins and data that lacks an equivalent dated record appear as imported notes in Memories. An import replaces the current journal after you confirm, so export any existing records first.

Photos are resized for mobile viewing and bundled into the backup. The shared journal supports up to 38 MiB of records and compressed images. Keep the original photos separately when you want full-resolution copies.
