# Dan

Dan (單, Cantonese *daan1*, an order slip) helps small UK businesses take orders and payments online; its job ends when the order reaches the shop. It is not a restaurant till: no kitchen screens, no printers of its own beyond Star printers that print orders by themselves through the cloud (DAN-129; any device can still print an order through its browser, DAN-107), and every shop starts the same (DAN-93). A shop with table service has a floor plan of its tables, live (DAN-81). Every shop lives in the Dan cloud: there is no server in the shop (RK, 1 Dec 2026, DAN-94). This repository is the dashboard, served at [online.dan.partners](https://online.dan.partners) under the name `online.dan.partners | 網上單拍檔` (DAN-97).

The owner signs in to their shop in the **Dan cloud**. Anyone can **try a demo shop**: one of the cloud's own demo shops, with no password (DAN-111).

![Sign in, join the waiting list, or try a demo shop](docs/screenshots/sign-in.png)

![Try a demo shop: the Dan cloud's demo shops, each with its ordering page](docs/screenshots/demos.png)

![A demo shop's board as its visitor sees it, with its sample orders, at 1536px wide](docs/screenshots/visitor.png)

![Orders on the counter at 1536px wide: To pay and Paid side by side in New](docs/screenshots/orders.png)

![Orders as a list](docs/screenshots/orders-list.png)

![Create order, picked from the menu](docs/screenshots/create-order.png)

![New order, with items on the slip](docs/screenshots/till.png)

![One order: the owner's change, the bill before and after, and what was paid](docs/screenshots/order.png)

![The floor plan: the tables in their areas, one selected with its menu, the collection orders beside them and the live bar](docs/screenshots/floor-plan.png)

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

- **Sign in** (the first page) is for the owner of a shop in the Dan cloud: their email and password, on any device. The owner is the only person who signs in: there are no staff accounts and no PINs (RK, 1 Dec 2026, DAN-94). Below it, anyone can **join the waiting list** with an email. See [Accounts in the Dan cloud](#accounts-in-the-dan-cloud). The old Connect page (`/connect`) forwards here.
- **Try the demo / 試用示範** lists the Dan cloud's demo shops, each with a link to its ordering page. Choosing one signs in as its **visitor**, with no password. See [Demo shops](#demo-shops).

```bash
npm test          # GraphQL client, pricing, demo samples, colours and contrast
npm run test:e2e  # needs a local Dan cloud: see The e2e suites
npm run lint
npm run build
```

## Deploy

The app is a Next.js project with no required environment variables (`NEXT_PUBLIC_DAN_CLOUD_URL` is only for a cloud other than `https://cloud.dan.partners`). On Vercel, import this repository (framework preset Next.js) and attach the domain `online.dan.partners`. The demo shops work as soon as the deployment is live: they are in the cloud. `https://online.dan.partners/shop/orders?demo=1` opens Takoyaki Party straight on its orders board as its visitor (the website links there), and `?demo=<address name>` opens another demo shop; someone already signed in to a shop stays signed in.

## Demo shops

**Try the demo** opens the Dan cloud's demo shops (RK, 3 Dec 2026, DAN-111): Takoyaki Party 章魚燒派對, Golden Dragon 金龍 and Pearl Party 珍珠派對, each a real shop in the cloud with its own ordering page. The list is the cloud's public `demoShops` (name, Chinese name, logo, address name); a demo with no logo shows its first letter. Choosing one signs in as its **visitor**, with no password (`demoSignIn`; [`src/lib/cloud.ts`](src/lib/cloud.ts)). `?demo=1` on a dashboard address opens Takoyaki Party (address name `demo`) and `?demo=<address name>` another; an address that is not a demo shop says so on the sign-in page.

A visitor works the board as the shop's staff would ([`src/lib/visitor.ts`](src/lib/visitor.ts)):

- **Orders placed on the demo's ordering page arrive live**, for everyone trying it at the time. The visitor accepts them, moves them along (on, never back: moving an order back is the owner's, and the cloud refuses a visitor's) and marks a Not paid yet order **Paid**. A demo order's page on the ordering site links here with `?demo=<address name>`, in a new tab. A customer's name, phone and address never reach a visitor: people may type their own on the ordering page.
- **Four sample orders**, two in New (one under To pay, one under Paid, DAN-118) and one each in Preparing and Ready, made from the demo's own menu and marked **Sample** ([`src/lib/samples.ts`](src/lib/samples.ts)), so there is something to move before a real order comes. They live in that browser tab only: nobody else sees them, and the cloud never does. The one to pay at the counter has **Paid** and no Accept until it is marked Paid, as a real order.
- **Looking, not changing.** Menu, Sales and three Settings sections (Shop, Ordering, QR codes) open as the owner's do, with every control switched off and a note saying so; the activity log, Domain, Integrations and Subscription say they are the owner's. New order, the till, stamp cards, the open switch, Cancel, Reject and an order's change screens are not there: a link to New order goes to the board, and a tablet locked to New order opens locked to the board. The cloud refuses anything else a visitor sends (`demo_read_only`), whatever the screen shows.
- **Leave the demo**, in the side menu, signs out to the sign-in page.
- A demo shop never closes: while nobody has its dashboard open, the cloud moves its orders on by itself, and while someone does, they move by hand (DAN-105). Nothing asks before a demo is left.

The in-browser Golden Dragon (its mock server, seed and **Reset demo**) is gone (DAN-111).

## Accounts in the Dan cloud

A business joins in the [Dan cloud](https://github.com/DanPartners/cloud), with no machine to set up. The dashboard talks to the cloud's one address for everything (`NEXT_PUBLIC_DAN_CLOUD_URL` at build time; `https://cloud.dan.partners` when unset; DAN-43): GraphQL at `/graphql`, live updates at `/graphql/ws`, item photos sent to `/photos/{id}` and shown from `/shops/<address name>/images/...` (DAN-45). A sign-in's token is for one shop, and the cloud sends every request carrying it to that shop's own API. The sign-in also gives the shop's main address (`shopAddress`: `https://order.dan.partners/<shop>`, `https://<shop>.dan.partners` or one of its own domains), for its table QR codes ([`src/lib/cloud.ts`](src/lib/cloud.ts)). **Settings, Domain** (owner, cloud only; [`src/lib/domain.ts`](src/lib/domain.ts)) shows the always-on path address, switches the free subdomain on or off, picks the main address, and lists the shop's own domains, which the owner adds there (see Your own domains below); saving, and opening the page, update the session's `shopAddress` to the cloud's `mainAddress`. The shop's own address (its subdomain and its own domains) is part of Dan Pro (RK, 3 Dec 2026, DAN-121): on Dan Basic the cloud says so (`unlocked: false`), and the page shows only the always-on address and a locked "Your own address" section with nothing to save; settings already stored are kept and come back on Pro. Demo shops keep their own address whatever their plan. Uber Direct is parked (DAN-89): the dashboard books no couriers and has no Uber settings.

- **Waiting list.** The first page takes an email (`joinWaitlist`). The answer is the same whoever asks.
- **Invite.** Dan picks people from the list and sends each a one-time link by hand (`dan-cloud waitlist invite <email>`): `/join#<token>`. The page takes the token out of the address bar, then asks for a name, a password (at least 10 characters), the shop's name, and its address name (checked as it is typed). The shop is made and the owner is signed in, on the guided setup. Every shop starts the same (DAN-93): no business type, the same words (Menu, Item, Items), and an empty menu.
- **Sign in.** Email and password find the owner's shop (`signIn`). Only the owner signs in (RK, 1 Dec 2026, DAN-94): there are no staff accounts and no PINs. Dan support opens a shop as its owner (see [Support sessions](#support-sessions)).
- **Forgotten password.** Dan sends a one-time link (`dan-cloud shop reset-link <email>`): `/reset#<token>`. Choosing a new password ends the old sign-ins.
- **One light, top right** (DAN-94): "Dan cloud". The dashboard asks the cloud's `ping` (with the shop's token) every 10 seconds, every 3 while it misses: green while it answers, amber for a missed check or two, red after three. There is nothing to tap; on a phone it is the light alone, with its words for a screen reader. Photos and the logo are sent only while it is green ([`src/lib/cloud-light.ts`](src/lib/cloud-light.ts)).
- **Building the menu** (owner): on Menu, **Add item**, **Edit categories** (add, rename, put in order, remove an empty one), and **Remove item** inside an item. One name is enough for an item or a category; it is used for both languages.
- **Settings, Shop** (owner): **Shop details** (name, Chinese name, address, town, phone), and **Your ordering site**: the shop's colour and logo for its ordering site (DAN-92).
- **Settings, Activity** (owner; DAN-44, a page of its own since DAN-94): everything done in the shop, newest first, by who (everyone, the owner, or online customers) and by day: orders taken, moved, changed, cancelled and rejected, card refunds (made, waiting at Stripe, failed), couriers, bank transfers, sold out, stamps, sign-ins, online orders and every setting changed. A Dan support session acts as the owner, under the name "Dan support". Lines from before DAN-93 and DAN-94 (staff and their PINs, printers, views, sounds, stations, words, templates) still show, in their words. The old addresses `/shop/settings/staff` and `/shop/settings/staff/activity` forward here. Who took each order is on its page; the order list names them only when it was not whoever is signed in (Dan support, someone on an order from before DAN-94, Online).
- Passwords are cleared from a form once it has signed in, because a page already visited can stay in memory.

`e2e/accounts.spec.ts` runs the whole of it against a real cloud: waiting list, an invite made with the cloud's command, joining, building a menu, an order numbered 1, signing in again by email, Settings, Activity, and a reset link. It is skipped unless you point it at a cloud that allows this dashboard's address, with the dashboard built for that cloud:

```bash
NEXT_PUBLIC_DAN_CLOUD_URL=http://localhost:2290 npm run dev
```

```bash
DAN_E2E_ACCOUNTS=1 DAN_E2E_CLOUD=http://localhost:2290 DAN_E2E_CLOUD_BIN=../cloud/target/debug/dan-cloud DAN_E2E_CLOUD_MONGODB_URI=mongodb://127.0.0.1:27017 DAN_E2E_CLOUD_DATABASE=dan_cloud npx playwright test accounts
```

The cloud limits how often one caller may use these pages (5 waiting-list entries an hour), so many reruns in a row are refused, plainly.

### The kind of shop, and payment per way of ordering

The setup's first step asks the kind of shop: **Takeaway**, **Cafe** or **Restaurant** (RK, 6 Dec 2026, DAN-143; `src/lib/flows.ts`). One dashboard serves every kind; the kind sets where things start, and nothing more. Picking one (`applyShopType`) writes the ordering settings that kind starts with, and nothing else (DAN-93): collection, paid first by card, for every kind, and for a restaurant table service too, paid at the counter first or by card on the phone; delivery is off. It can be picked again at any time; `shopType` says what was picked. Settings, Ordering shows the kind at the top and saves a change at once (`setShopType`): the kind only, the switches and payments stay as they are (RK, DAN-143). The kind decides what New order offers (`eatsIn`: Eat in or Takeaway for a cafe and a restaurant, Collection for a takeaway) and where Dan opens (`homeRoute`: the orders board for every kind; the floor plan is a page of its own beside it, DAN-81). A shop that has not picked, or a cloud from before the kind, counts as a restaurant with table service on and a takeaway otherwise (`kindOf`), and Settings shows no picker on a cloud from before. Table features (the floor plan, table cards in QR codes, a table on a new order) show only with table service on (`tableFeatures`), so a cafe eats in at the counter with no table. There are no templates or starter items: the setup's last step says the menu is empty and points to the Menu page. Step 3 has **Collection**, **Table service** and **Delivery** as switches of their own, on alone or together (DAN-143, in place of one of collection or table service, DAN-89), and each way's payments; at least one way stays on, and New order alone is not enough (`no_order_method`). Step 3 and Settings, Ordering show, for every way of ordering that is on, its own payments (`src/components/way-payments.tsx`): at the counter (paid first, DAN-118), card, bank transfer. A delivery has no in-person tick: cash on delivery is off (RK, 3 Dec 2026, DAN-118), and a delivery saved with it before is read without it, as the cloud reads it. A way whose only payments cannot be used yet says customers are not offered it until card payments are connected or the bank details are saved. The shop-wide payment switches follow the per-way ticks (`normalised` in `src/lib/ordering.ts`), as the shop's rules keep them; a server from before payment per way is read and saved with the switches only.

### The setup's last screen

When the setup is finished the owner sees a success moment and "what happens next" (DAN-68), chosen from the shop as it stands (`nextSteps` in `src/lib/setup-next.ts`): publish a first item while every item is a draft; connect card payments, or save bank details, while a way of ordering waits for them; the shop's ordering link with Open and Copy, ready to try once customers can order and otherwise saying what it waits for; the QR codes (table cards with table service, the skip-the-queue card for collection); and New order, to take an order at the counter. Each arrives after the one before, and each step of the setup arrives from its top. With reduced motion everything is simply there. A step skipped in the setup that the list already covers is not listed twice.

### Support sessions

Dan can open a shop as its owner from the admin app, to help (DAN-62). The admin app makes a one-time link to `/support#<token>`; the page trades it with the cloud for a sign-in that ends by itself after 30 minutes. The session is kept in this browser tab's own storage (`dan.support` in `sessionStorage`, `src/lib/storage.ts`): the sign-in and everything the tab saves while it lasts, so it never replaces a person's sign-in on the same browser, never follows into another tab, and is gone with the tab. A band at the top of every screen (`src/components/support-banner.tsx`) says it is Dan support, how long is left, and ends it; the cloud refuses the owner's own money and legal acts in it (`support_not_allowed`). `/support` with no link says the session has ended.

## The Dan cloud's API

Every shop runs in the [Dan cloud](https://github.com/DanPartners/cloud) (RK, 1 Dec 2026, DAN-94: there is no shop server). The dashboard talks to it over **GraphQL** at `<cloud>/graphql`. The wire contract is the shop's schema, from the dan-server crate the cloud runs for every shop (`dan-server schema`, in the cloud's repository); this repo's side is [`src/lib/graphql-client.ts`](src/lib/graphql-client.ts), which implements `DanClient` from [`src/lib/types.ts`](src/lib/types.ts). Screens only see `DanClient`.

- **Sign in** with the owner's email and password. The token goes in `Authorization: Bearer <token>`.
- **Live, over a WebSocket.** After sign-in the dashboard opens the shop's live channel (`<cloud>/graphql/ws`, the standard `graphql-transport-ws` protocol) and sends its token in the first message. New and moved orders arrive at once, in full; a menu or stamp card change arrives as a notice and the dashboard fetches just that part. Nothing polls. If the connection drops, the dashboard shows that the Dan cloud is not answering, reconnects by itself, and fetches everything again so nothing is missed. The client is [`src/lib/live.ts`](src/lib/live.ts), shared with the customer site. A new online order shows a banner.
- **Card payments** (owner, Settings, Integrations and Subscription) are fields of the shop's owner schema that the cloud answers (`payments`, `connectStripe`, `acceptTerms`; DAN-43), through [`src/lib/payments.ts`](src/lib/payments.ts).
- **Online orders** from the customer site show how they are paid: "Paid by card", or "To pay at the shop" with the amount, on the docket and on the order's page. One to pay at the counter waits in New, under **To pay**, with **Paid** and no Accept, until the shop marks it Paid (DAN-118); the cloud refuses to move it on before then (`payment_due`).
- **Errors** carry the cloud's code (`forbidden`, `locked`, `sold_out` …), and [`src/lib/i18n.ts`](src/lib/i18n.ts) turns it into copy.
- The cloud must list the dashboard's address in `DAN_DASHBOARD_ORIGINS`, or the browser refuses to connect. For local work with `npm run dev`, set `DAN_DASHBOARD_ORIGINS=http://localhost:3000` on the cloud.
- **Older clouds.** Where a field is new, a cloud from before it is asked again without it (photos, options, levels of add-ons, payment per way, open and closed, Paid only, the shop's colour and logo; [`src/lib/older-server.test.ts`](src/lib/older-server.test.ts)).

Prices are integer pence. Times are ISO-8601. The sales day and week are calendar days in `Europe/London`, Monday-start.

### The e2e suites

The Playwright suites in `e2e/` are 59 tests in 28 files against a local Dan cloud, plus the 5 in `e2e/ai-assistant.spec.ts`, which stands in for the shop and does not need a cloud. Since DAN-111 there is no demo in the browser to test on. A test that lacks what it needs skips itself and says why, so `npx playwright test` with nothing set runs only the assistant screens. On 3 Dec 2026 (DAN-111) all 48 cloud tests passed against a local Dan cloud, in 5 minutes.

| Group | Needs | Tests |
|---|---|---|
| Demo shops | MongoDB and a Dan cloud, which seeds its demo shops as it starts | 8 |
| A shop of its own | Also the stand-in Stripe and the ordering site as a production build (below) | 40 |

The demo shop group signs in as a demo shop's visitor, as **Try the demo** does (`openAsVisitor` in [`e2e/cloud-shop.ts`](e2e/cloud-shop.ts)): `smoke`, `focus`, two tests in `phone` and two in `visitor`. It needs only `DAN_E2E_CLOUD`. The demo shops are shared by every spec, so a spec moves the samples in its own tab, and finds an order of its own by its number.

The other group signs in to the cloud as a shop's owner: there is no shop server (DAN-94). `e2e/accounts.spec.ts` and the second test in `e2e/opening.spec.ts` join a new shop through the screens (`e2e/cloud-join.ts`). Every other owner test makes a shop of its own with [`e2e/cloud-shop.ts`](e2e/cloud-shop.ts), as Dan would: an invite from the cloud's command, joining, then the owner's own calls. The shop gets items 1, 2, 3, 42, 80 and 81 from Golden Dragon's menu (`server/demo/golden-dragon.csv` in the cloud's repository), takes collection orders paid in person or by card, and has Stripe connected through the stand-in, with Dan's deal accepted unless the spec asks otherwise (`deal.spec.ts` does). Its orders are made by the same calls the ordering site and New order send (`customerOrder`, `paidCardOrder`, `counterOrder`). The ordering page test in `visitor` is in this group too: it orders on a demo shop's ordering page.

To run them all:

1. MongoDB on `127.0.0.1:27017`.
2. The stand-in Stripe, [`e2e/stand-ins/fake-stripe.mjs`](e2e/stand-ins/fake-stripe.mjs): `node e2e/stand-ins/fake-stripe.mjs 9130`. It makes a Stripe account for each shop, takes payments and refunds, and holds one account's payouts, fails or holds its refunds (and settles a held one) when a test asks. It is never the real Stripe, and it takes no card: a test sends the cloud Stripe's own "payment succeeded" notice, signed with the cloud's webhook secret.
3. A Dan cloud built from the cloud's repository (`cargo build`), on port 2290, with a database of its own and Stripe pointed at the stand-in. The `sk_`, `pk_` and `whsec_` values are made up; the stand-in takes any:

   ```bash
   DAN_LISTEN=127.0.0.1:2290 DAN_MONGODB_URI=mongodb://127.0.0.1:27017 DAN_DATABASE=dan_e2e DAN_STORAGE_DIR=/tmp/dan-e2e-storage \
   DAN_ORDER_SITE=http://localhost:3001 DAN_DASHBOARD_ORIGINS=http://localhost:3000 \
   DAN_STRIPE_SECRET_KEY=sk_test_e2e DAN_STRIPE_PUBLISHABLE_KEY=pk_test_e2e DAN_STRIPE_WEBHOOK_SECRET=whsec_test_e2e \
   DAN_STRIPE_API_BASE=http://127.0.0.1:9130 target/debug/dan-cloud serve
   ```

4. The ordering site (the `order` repository) on port 3001 against the same cloud, as a production build. Under `next dev` the bill's dim layer can cover its menu on a phone, and the checkout steps fail:

   ```bash
   NEXT_PUBLIC_DAN_CLOUD_URL=http://localhost:2290 NEXT_PUBLIC_DAN_ORDER_HOST=localhost:3001 npx next build && npx next start --port 3001
   ```

5. This dashboard on port 3000, built for the same cloud: `NEXT_PUBLIC_DAN_CLOUD_URL=http://localhost:2290 npm run dev`. Left to start its own, Playwright runs a dashboard that calls the live cloud.
6. Then, from this repository:

   ```bash
   DAN_E2E_ACCOUNTS=1 DAN_E2E_CLOUD=http://localhost:2290 DAN_E2E_CLOUD_BIN=../cloud/target/debug/dan-cloud \
   DAN_E2E_CLOUD_MONGODB_URI=mongodb://127.0.0.1:27017 DAN_E2E_CLOUD_DATABASE=dan_e2e DAN_E2E_CUSTOMER_ORIGIN=http://localhost:3001 \
   DAN_E2E_FAKE_STRIPE=http://127.0.0.1:9130 DAN_E2E_STRIPE_WEBHOOK_SECRET=whsec_test_e2e \
   npx playwright test --timeout 150000
   ```

Things to know when running them:

- **Restart the cloud between full runs.** The cloud counts what one address does, in memory: joining (20 an hour), the waiting list (5 an hour), signing in (20 in 5 minutes), demo sign-ins (60 an hour) and orders (5 in 10 minutes, and 3 in 10 minutes from one phone number). A restart clears the counts; its data can stay, because every run makes new shops. The calls a spec makes itself each carry an `x-forwarded-for` address of their own (`caller()` in `e2e/cloud-shop.ts`), as different customers' would, and a local cloud takes the caller's address from that header (`DAN_CLIENT_IP_HEADER`; the live cloud uses DigitalOcean's `do-connecting-ip`, which a caller cannot set). So only the browser's own calls count together. The ordering site's own suite joins 3 more shops.
- Each spec makes its own shops, so the specs run in any order and a failed run leaves nothing in the way of the next. They also publish stand-in terms (`e2e-1`), which become the terms in force for every shop in that database: never point them at a cloud with shops in service.
- `e2e/global-setup.ts` publishes the stand-in terms once, before any spec, so a spec that joins a shop through the screens meets them while joining, never halfway through.
- Shared steps live in `e2e/create-order.ts` (open New order, place an order by saying whether it is paid, go back to the orders), `e2e/cloud-join.ts` (join a new shop through the screens and pass the guided setup), `e2e/cloud-shop.ts` (a shop of its own made by calls, its owner or a demo's visitor signed in, customers' and counter orders, table service and table orders) and `e2e/settings.ts`.
- `e2e/shots.spec.ts` and the first test in `e2e/options.spec.ts` write the pictures in `docs/screenshots/` each time they run: the owner's screens on a shop of their own named Golden Dragon, with that demo's whole menu (`goldenDragonMenu` in `e2e/cloud-shop.ts`), and the demo picker and a visitor's board on the cloud's demo shops. The spec turns on reduced motion and waits until nothing is moving before each picture, so no screen is caught mid-fade; the two boards (`visitor.png`, `orders.png`) are taken at 1536px wide, where To pay and Paid sit side by side and every order is in view (DAN-121). Keep the new pictures only when a screen has changed.
- `e2e/printing.spec.ts` stands in for the print dialog, which a test cannot drive: each page's `window.print` writes down the ticket that was on the paper.
- `e2e/ai-assistant-live.spec.ts` (DAN-140) stands in for the AI provider with [`e2e/stand-ins/fake-ai.mjs`](e2e/stand-ins/fake-ai.mjs) (`node e2e/stand-ins/fake-ai.mjs 9140`), in OpenAI's format. No model runs and no key leaves the machine. On a Dan Pro shop, the owner is refused a save with no model, tests a typed key and model (the stand-in sees both), saves them, marks a dish sold out from the chat and sees it on the ordering site, is refused a refund, finds the chat in the activity log, and imports a menu file as a draft, which is refused until the missing price is added, then published to the menu and the ordering site. It needs a debug build of the cloud started with `DAN_SECRETS_KEY` (any age key made for the run) and `DAN_AI_TEST_BASE_URL=http://127.0.0.1:9140` (a release build ignores it), and `DAN_E2E_FAKE_AI=http://127.0.0.1:9140` here; without them, it is skipped. With `DAN_SHOTS=1` it writes `ai-settings.png`, `ai-chat.png` and `ai-import-review.png` in `docs/screenshots/`, and `e2e/ai-assistant.spec.ts` writes `ai-settings-google-desktop.png` there (its other pictures too).
- `e2e/menu-import.spec.ts` (DAN-144): on Dan Basic, reading with AI is locked with Dan's sentence and a CSV is not. The CSV becomes a draft matched against the menu (2 new, 1 changed with its old and new price, 1 the same, a set and its printed allergens); item 42, not in the file, is ticked to hide; nothing reaches the ordering site until Publish, which merges the draft in; Undo puts the menu back, and the activity log says how each step was done. The second test makes the shop Dan Pro, saves the owner's key, and has the stand-in AI read a photo into a draft with a missing price, a line to check, sizes, an extra and a set; Publish waits for the owner's price. The second test needs the same cloud and `DAN_E2E_FAKE_AI` as `ai-assistant-live`. With `DAN_SHOTS=1` it writes `menu-import-csv.png`, `menu-import-review.png`, `menu-import-undo.png` and `menu-import-ai-review.png` in `docs/screenshots/`.
- `e2e/printers.spec.ts` stands in for a Star printer (DAN-129): its own calls to the address Settings, Printers shows, as CloudPRNT makes them. Nothing is bought.
- `e2e/floor-plan.spec.ts` (DAN-81): no Floor plan in the menu until table service is on; the owner adds two areas and their tables (one already there is said); orders at two tables, one not on the plan and one to collect show live, with the tabs' counts, the collection orders and the live bar; a table selected greys out the rest and shows its orders, and a tap elsewhere lets go; its bill prints on this device and is sent to a kitchen printer; Mark paid; Move to a free table; served and paid, a table is free by itself; a second device follows the plan; a busy table keeps its name; a free table's New order opens to eat in at it.

What some of them cover:

- `e2e/cloud-orders.spec.ts`: on a real shop, the owner edits an item; an online order arrives live and is numbered at once; a table's order, paid at the counter first, is marked Paid, accepted and served (DAN-118); the day's sales show the takings.
- `e2e/refund.spec.ts`: a customer's card order is paid; the owner cancels it from its page; the cloud refunds it once, in full, on the shop's own Stripe account, with Dan's fee returned; the tablet shows it with no reload. Then a refund that fails is shown on the order and on the Orders page.
- `e2e/reject.spec.ts` (DAN-131): the owner rejects a New card order from its ticket; the refund is said first, then made in full; the order is Rejected, in the record and in the activity log. Then a refund Stripe holds: the order says it is waiting at Stripe, Stripe's notice settles it, and the line changes with no reload. A ticket that has left New has no Reject.
- `e2e/deal.spec.ts`: card payments wait for the owner to accept Dan's terms and deal; then customers can pay by card.
- `e2e/touch.spec.ts` runs an owner's board on an iPad-sized touch screen: a double tap moves an order one step, the lock is held with a finger, nothing is selected by a long press, and controls are big enough.
- `e2e/orders.spec.ts` uses the order list on a shop of its own (search, day, status, a row's docket), creates orders from the menu, Paid and Not paid yet, marks one Paid from its card, finds it with To pay, and follows the old Till address. It also changes an order as the owner (details, items, what was paid, the record, a move back, a cancelled order), and cancels orders (the refund said first, a card given back what was taken, a New one turned down, a completed order).
- `e2e/focus.spec.ts` locks a demo shop's visitor to the orders board (a visitor has no New order to lock to) and unlocks it with a 3 second hold, opens a tablet locked to New order as locked to the board, and opens a tablet locked to the kitchen before DAN-93 as locked to the orders board.
- `e2e/board.spec.ts`: the one board (DAN-118): New split into To pay and Paid; a customer's order to pay at the counter waits under To pay with no Accept, the cloud refuses to move it (`payment_due`), and once marked Paid it crosses to Paid and is accepted; an order the owner took Not paid yet starts in Preparing; no Order columns setting, its old address goes to the board; on a phone, and below 1536px wide beside the sidebar, To pay sits above Paid with no sideways scroll; from 1536px they sit side by side.
- `e2e/own-domains.spec.ts` (DAN-123): Settings says what Dan Pro adds on Basic, then where the own address is on Pro; the owner adds `https://Order.<shop>.co.uk/` (tidied to the bare domain) and sees the CNAME to add at Cloudflare, with the proxy note; a Dan domain is refused in the owner's words; once the stand-in DNS has the record, Check now finds it; the domain itself gets an A record named `@`; a third fills the shop's 3; Remove asks first and makes room; connected (here with `dan-cloud shop domain-add`) it is Live and becomes the main address; removed, it stops and the main address is the always-on one; the Activity has both. It needs the cloud started with `DAN_DNS_URL=http://127.0.0.1:9150/resolve DAN_OWN_DOMAIN_CNAME=b9873fdfead3f38d.vercel-dns-017.com`, the admin app's stand-in DNS running (`node e2e/stand-ins/dns.mjs` there), and `DAN_E2E_DNS=http://127.0.0.1:9150`; without it, it is skipped.
- `e2e/visitor.spec.ts`: an order placed on Takoyaki Party's ordering page reaches its visitor's board live, without the customer's name, under To pay; the visitor marks it Paid and then accepts it; a sample marked Paid crosses to Paid and stays so in that tab only; the cloud refuses a visitor's menu change (`demo_read_only`); the menu and settings are switched off, and the till, the open switch and the activity log are not there.

## In the browser

| Screen | What it does |
| --- | --- |
| Orders | The same four columns for every shop (RK, 3 Dec 2026, DAN-118): **New, Preparing, Ready, Served**. New is split in two: **To pay** (an order to pay at the counter, not yet marked Paid) and **Paid**, side by side from 1536px wide, where New is two columns wide, and To pay above Paid below that (a tablet or small laptop beside the sidebar, where New is one column wide, and a phone, where New's tab counts both), so dockets keep room to be read. An order under To pay has **Paid** and no Accept: paid first, then it moves on. An order the shop takes itself starts in Preparing and is not held. Collection, delivery, and eat in (from a table's link on the customer site: the docket shows "Eat in · Table 3"). Accept, mark ready, then collected, delivered or served. Stamp a phone number from the docket. The board never squeezes a column narrower than a docket can be read: it scrolls sideways instead. |
| Orders, as a list | **Board** or **List**, kept per device. The list is every order the shop has, newest first, 50 at a time: number, time, customer, type, where it is on the board, payment, total. Search by order number, part of a name, or digits of a phone; narrow to a day and to open, completed or cancelled orders, or **To pay**: the orders still to pay in person (DAN-91). A row opens the order's docket, with the same buttons as the board. An order to pay has **Paid** on its card: one tap. A new order appears at the top by itself. Who took an order is named only when it was not whoever is signed in (DAN-94). Asked from the cloud (`orderHistory`); a server from before the list gets one made from the latest 200 orders. |
| Floor plan | `/shop/floor`, in the menu after Orders (on a phone, under **More**) while table service is on (RK, 6 and 7 Dec 2026, DAN-81). The shop's tables as tiles, in their areas (Inside, Outside, Bar, if the owner made any), with **All**, **Busy** and **Free** and how many of each. A tile says **Free**, or **Busy** with how long since its first open order, what its open orders come to, and **To pay** while anything is still to pay at the counter. A table with open orders that is not on the plan shows under **Not on the floor plan**. A table is busy while any order at it is not served (or cancelled) or anything is still to pay, and free again by itself once neither is true. Tapping a tile selects it and greys out the rest; its menu shows the table now (each open order, opening its own page; the total; what is to pay; when the first order came) and the options: **New order for this table** (New order, to eat in at it), **Mark paid** (everything still to pay, after the total is shown; refused with `total_changed` if it moved meanwhile), **Move to another table** (every open order, to a table on the plan, free ones first; owner only) and **Print the bill** (on this device, or on a kitchen printer, DAN-129). Tapping anywhere else or Escape lets go. The collection orders not yet collected or cancelled, or still to pay, sit beside the tables. A **live bar** along the bottom of the screen says how many orders are New, Preparing and Ready, how many tables are busy, what is to pay at tables and how many collection orders are going, and opens the Orders page. **Edit floor plan** (owner only): areas with a name each, tables added the way the QR codes take them ("1-12, 20, A1") into an area, each renamed, moved to another area or removed; a table with open orders keeps its name and place (`table_busy`). The page loads again when the live channel says `floor_plan` or an order changes, and every 30 seconds. A demo's visitor sees it and can mark a table paid. Logic in [`src/lib/floor.ts`](src/lib/floor.ts), the page in [`src/components/floor-plan.tsx`](src/components/floor-plan.tsx). |
| Create order | On the Orders page (**Create order**; on a phone, **New order** in the bottom bar). Items are tapped on the menu, by category, or searched by name or number; each tap adds one. There is no number keypad (RK, 1 Dec 2026, DAN-91). An item with options asks how it is taken first (see [Options and add-ons](#options-and-add-ons)); the slip shows what was chosen under each item, with **Change**, and the add-ons on the bill above the total. The kind of order follows the kind of shop (DAN-143): a cafe or a restaurant, or any shop with table service on, takes **Eat in** or **Takeaway**, the table asked with the items and left empty if need be (DAN-78) when table service is on, and no table for a cafe, which eats in at the counter; a takeaway takes **Collection**. No delivery and no phone order. A note, a name or a phone number can be added on the bill, or skipped. The form empties after each order. The order is placed **Paid**, or **Not paid yet** where the shop's payment rule allows paying in person (DAN-75, DAN-91); nothing asks cash or card machine; the page then says **Order placed**, with **View ticket**, which opens the order's own page. The old `/shop/till` address leads here. It is always there: the till switch is gone. |
| One order | `/shop/orders/<id>`: the order's docket, and who took it (the owner, Dan support, someone on an order from before DAN-94, or Online). **The owner** also gets **Change this order** (name, phone, address, an eat-in order's table, the note, the items: quantities, remove, add by name or number, and the add-ons on the bill), **Move the ticket** (to any column, back included; a completed order is reopened by moving it back) **Cancel this order**, and the **Record of changes**. The bill is shown as it will be before saving; items already on the order keep their price, added ones cost what the menu says now. The page shows the bill's charges and discounts above the total, and a set meal's parts in a quiet line under the set, as the board's docket does (DAN-93). **View ticket** on a docket, an order list row, New order's placed order and an online order's notice all open this page. Collection or delivery is not changed here. The address is locked while a courier is booked. A cancelled order cannot be changed. The owner opens it with **Edit** on a docket. |
| Changed orders | A docket the owner has changed says **Changed**, for everyone. When the bill of an order already paid has moved, the docket says what was taken, the bill now, and the difference to collect or refund ("Paid by card: £16.20. Bill is now £12.00. £4.20 to refund."). Dan charges and refunds nothing by itself: the owner takes the extra at the counter, or refunds in Stripe. |
| Cancelling an order | **Cancel this order** on the order's page, for the owner. Any order not already cancelled, a completed one included. The page says first what will happen to money paid online: a card payment is refunded in full by the Dan cloud, through Stripe, for what was taken; a bank transfer is the owner's to send back; otherwise there is nothing to refund. The second tap names the order and the refund ("Yes, cancel #1856 and refund £16.20"), with **Keep the order** beside it. It cannot be undone. Afterwards the docket says **Cancelled** and where the money stands: being refunded, waiting at Stripe (a refund Stripe holds, usually because the shop's Stripe balance is too low for now; the line changes by itself when it is done), refunded, or "The card refund failed. Refund this in Stripe". A failed refund is also flagged at the top of the Orders page. The cancel is in the record of changes, and the refund in the activity log. Cancelling an order still New rejects it (below). |
| Rejecting an order | **Reject** on a New ticket on the board, for the owner (RK, 7 Dec 2026, DAN-131). Dan never holds a card payment: the customer is charged when they order, and a reject gives it back. The ticket says what will happen (the card refunded in full, any courier called off, the customer told the shop could not take it) and asks once: **Yes, reject #1856 and refund £16.20**, or **Keep the order**. The order is then **Rejected**: cancelled for good, out of sales, and the customer's page says the shop could not take it this time. An order that has left New has no Reject; it is cancelled from its page. A demo's visitor does not see Reject; a Dan support session sees it only on an order with nothing to refund. It is in the record of changes and in the activity log. Logic in [`src/lib/order-edit.ts`](src/lib/order-edit.ts) (`canReject`). |
| Bank transfers | With bank transfer on, the orders board lists transfers waiting for payment (held in the Dan cloud): reference, amount, customer, when it lapses. **Paid** sends the order to the board, "Paid by bank transfer"; **Not received** tells the customer. Unmarked, it lapses after 30 minutes. Dockets also show "Delivery · Shop delivery" (or "Uber Direct", on an order from before Uber was parked), the delivery fee, and cash on delivery on an order from before it was switched off (DAN-118). |
| New-order sound | One built-in sound on the Orders page when an order is first seen in the New column (DAN-93): an online order (one to pay at the counter as it arrives under To pay; marking it Paid does not play it again, DAN-118), a card order once paid, a bank transfer once marked Paid. Not a manual order, not a ticket moved back, not a ticket the cloud moved for the shop (an old column preset's change), not a load or reconnect. On by default; each device can mute it from the Orders page's top row. Until the browser allows sound, a line on the Orders page says "Tap anywhere to turn on the new-order sound." |
| Printing | **Print** on every order's docket (the board, the list and the order's own page; not on a cancelled order) opens the device's own print dialog with the order's ticket alone on the paper, for whatever printer that phone, tablet or computer uses (RK, 2 Dec 2026, DAN-107). The ticket is the order with prices: the shop's name, the number, collection, delivery or the table, the time and where the order came from, the customer's name, each item with its choices and extras and what it came to, a set meal's items, the note, the charges and discounts, the delivery fee, the total, and Paid or Not paid yet. A phone number and address go on paper only for a delivery. It is up to 72 mm wide: it fits 80 mm and 58 mm receipt paper, and prints as a narrow slip on A4. **Print the orders you accept** (the printer icon beside the sound's mute; kept per device, off until switched on) prints an order once it is accepted on this device, on the board or by moving it on out of New on its page, and a manual order once it is placed here. Nothing prints silently: the dialog asks each time, unless the device is set up to print without asking (Chrome's kiosk printing). Logic in [`src/lib/printing.ts`](src/lib/printing.ts), the ticket in [`src/components/print-ticket.tsx`](src/components/print-ticket.tsx). It stays beside the kitchen printers (DAN-129). A table's bill from the floor plan prints the same way (DAN-81): every open order at the table with its items and subtotal, the total, what was paid and what is still to pay. |
| Kitchen printers | A strip under the support band on every device, only while printing needs someone (DAN-129): a printer that went quiet, has no paper, its cover open, a jam or another problem, with how many tickets wait, and each ticket the cloud gave up on (not printed within 30 minutes, or fetched three times), with why, **Try again**, **Print here** (this device's printing, above) and **Dismiss**. A table's bill from the floor plan that did not print says so ("Table 5's bill did not print on Kitchen."), with Try again and Dismiss. Paper low and never connected show only in Settings, Printers. Hidden for a demo's visitor. It reloads when the live channel says `printing`, and every 30 seconds. [`src/components/printing-strip.tsx`](src/components/printing-strip.tsx). |
| Menu | English and Traditional Chinese, item numbers, allergens, prices in pounds. Edit an item. Toggle sold out. An item's **options** (in its editor) and the shop's **add-ons** (under the menu): see [Options and add-ons](#options-and-add-ons). **Item photos** (owner): Add, Replace or Remove in the item's editor, with the tablet's camera or photos. Added only while the Dan cloud's light is green: the photo is shrunk on the device (and turned upright, HEIC included where the browser reads it), then sent to the cloud, which checks it, strips its metadata and keeps it. Shown as a thumbnail here and on New order's menu, and on the customer site. A cloud from before photos still works: the menu is asked for again without them. |
| Stamps | Customers by phone. Ten stamps, then a reward. **Switched off for now** (`FEATURES.stamps` in [`src/lib/features.ts`](src/lib/features.ts)): hidden everywhere, data kept. |
| Sales | Today and this week. Paying in person: **Paid in person** and **To pay** (DAN-91); orders marked cash or card machine before count as paid in person. |
| Settings | At the bottom of the menu (in **More** on a phone): every setting of the shop, one page per section, from a list (DAN-33). **Shop**: details, and the shop's colour and logo for its ordering site (DAN-92; the dashboard has no theme). **Ordering**: order types, ways to pay, delivery fee and minimum, bank details. **QR codes**: the skip-the-queue card and table cards. **Activity**: everything done in the shop (DAN-94). **Integrations**: Stripe, with its state and its own page. **Subscription**: Dan's deal and terms. See [Settings](#settings). |

### Dan Basic and Dan Pro

Every shop is on a plan (RK, 2 Dec 2026, DAN-109): **Dan Basic**, which every shop is on today, or **Dan Pro**, a subscription that unlocks every Pro feature at once. The Dan cloud keeps the plan and Dan sets it by hand (the admin app, or `dan-cloud shop plan`) until Pro has a price. The dashboard reads it from the owner's API (`plan`; [`src/lib/plans.ts`](src/lib/plans.ts)); a cloud from before plans counts as Basic.

Two Pro features are built: the shop's own address, its subdomain and its own domains (RK, 3 Dec 2026, DAN-121), and the AI assistant. On Basic, Settings, Domain shows the address locked with "Part of Dan Pro. Ask Dan to move your shop to Pro." and nothing to save; on Pro it works as before. One line at the top of Settings says where the shop stands and leads to Subscription (RK, 4 Dec 2026, DAN-123): on Basic "Dan Pro adds your own address and an AI assistant, and more as it arrives. Ask Dan to move your shop to Pro.", on Pro "Your shop is on Dan Pro. Your own address is in Settings, Domain. The AI assistant is in Settings, AI assistant." A demo's visitor does not see it.

**Your own domains** (DAN-52 part B, DAN-123; [`src/components/own-domains.tsx`](src/components/own-domains.tsx)). On Pro, the owner adds a domain of their own in Settings, Domain, up to 3 counting those waiting. The cloud answers with the one record to add (a CNAME named like `order` for a subdomain, an A record named `@` for the domain itself) and the DNS company it found from the domain's nameservers; the page shows the record with each value to copy, and what trips people up (the full name some companies want, old records with the same name, Cloudflare's proxy). The cloud checks every five minutes; **Check now** asks at once (at most every 20 seconds). What the last check found is said in the owner's words (not registered, no record yet, pointing elsewhere, could not check). Once the record is right it says Dan is connecting it: Dan adds it in Vercel and connects it in the admin app, and it then shows as Live and can be the main address. Dan can refuse one with a reason, shown on the page with **Ask again**. **Remove** asks first; a live domain stops at once, and if it was the main address the always-on one is again. Adding and removing go in the shop's Activity. The cloud's refusals (`bad_domain`, `domain_taken`, `too_many_domains`, `not_in_plan`) are in English and Traditional Chinese. Every other Pro feature shows where it will live ([`src/components/pro-feature.tsx`](src/components/pro-feature.tsx)): with a lock on Basic, and "Coming soon" on either plan, until its own ticket builds it and the cloud says it is built.

| Pro feature | Where it shows |
|---|---|
| Bookings | **Bookings** in the side menu (under More on a phone), its own page |
| Loyalty and stamp cards | **Loyalty** in the side menu (under More on a phone). The stamp book is built but switched off (`FEATURES.stamps`) |
| Sales analytics, Reports and exports | The Sales page, at the foot |
| Promo codes and offers | The Menu page, under the charges and discounts |
| Your own ordering site (Dan designs it and makes every change; no template or content system, DAN-125) | Settings, Shop, Your ordering site |
| Scheduled orders | Settings, Ordering |
| A lower card fee | Settings, Subscription, under "Your plan" |
| Your own address (built) | Settings, Domain: the subdomain and the shop's own domains |
| AI assistant (built) | A button on every page, and Settings, AI assistant |
| Reading a menu with AI (built) | Menu, Import a menu: a photo, a PDF, a link or pasted text. A CSV works on every plan |

A tap on one says "Part of Dan Pro. Coming soon." on Basic, and "Included in your plan. Coming soon." on Pro. Settings, Subscription names the plan. No price is shown: Pro's is undecided.

**AI assistant** (Dan Pro). A round button at the bottom right of every page opens a panel: a side panel on a desktop, a full sheet on a phone. On Dan Basic it says the assistant is part of Dan Pro and links to Subscription, with no price. With no key or no model saved, it explains and links to Settings, AI assistant. With both, it streams a reply. Reading the menu, sales or today's orders happens at once. A change to the menu (adding or editing an item, marking one sold out or back on sale) does not: it shows as a card saying what would change ("Mark 81 Egg fried rice sold out."), with **Confirm** and **Cancel**, and nothing changes until the owner taps Confirm (RK, 7 Dec 2026). Confirm asks the cloud to make it (`confirmAiChange`) and the card then says what was done ("Marked 81 Egg fried rice sold out."); a change that no longer fits the menu says why and changes nothing. Cancel (`cancelAiChange`) changes nothing. A change waits 15 minutes; after that the card says it has expired and to ask again. A tool Dan refused shows why (a refund: "Refunds stay in the Dan dashboard"). Suggested prompts are "How did we do today?", "Mark an item sold out" and "Import my menu". A photo, a PDF or a text file of a menu is sent with the message; the assistant saves it as a draft in the Dan cloud ("Saved a menu draft with 2 items (1 still need a price, 1 to check). Nothing was published."), and tapping that line opens the Menu page.

![The assistant shows a change to confirm: nothing is sold out until the owner taps Confirm](docs/screenshots/ai-chat-confirm.png)

![One change confirmed, one cancelled, and a refund refused](docs/screenshots/ai-chat.png)

The key and the model are the owner's (RK, 7 Dec 2026, DAN-140). Dan pays for no AI and names no model: the Model field starts empty, and saving or testing without one is refused (`AI_MODEL_REQUIRED`). **Test** tries the key, provider and model as typed, before they are saved, and the saved ones when nothing is typed. Choosing Google shows: "On Google's free tier, Google may use what you send to improve its products. Use a key with billing turned on." Only the key's last 4 characters are shown again.

![Settings, AI assistant: the owner's key, saved with the model id they typed](docs/screenshots/ai-settings.png)

![Google chosen: the free tier warning, and a save refused with no model id](docs/screenshots/ai-settings-google-desktop.png)

**Import a menu** (DAN-144; [`src/components/menu-import-dialog.tsx`](src/components/menu-import-dialog.tsx), [`src/components/imported-drafts.tsx`](src/components/imported-drafts.tsx), [`src/lib/menu-import.ts`](src/lib/menu-import.ts)). A button in the Menu page's tools opens it, for the owner only. There are four ways in (RK, 7 Dec 2026):

| From | Plan | What happens |
|---|---|---|
| Photo or PDF | Dan Pro | Up to 4 files, each up to 3.5 MB, read by the owner's own AI (`importMenu`) |
| Web page | Dan Pro | The cloud fetches the page's text only, and the owner's AI reads it. A page that will not open is not worked around: save it as a PDF or a screenshot instead |
| Text | Dan Pro | Pasted menu text, read by the owner's AI |
| CSV file | Every plan | Dan's menu columns, up to 1 MB, read with no AI (`importMenuCsv`) |

On Dan Basic the three AI ways show a lock and "Part of Dan Pro. Ask Dan to move your shop to Pro.", and the dialog opens on the CSV. Dan pays for no AI: reading uses the key and model the owner saved in Settings, AI assistant. Either way the result is a draft in the Dan cloud, and the Menu page shows it as **Imported menu draft**, the newest draft the cloud holds. A menu too long for the AI to read in one reply is refused with "That menu is too long to read in one go. Import it in parts, a page or a section at a time." (`import_too_long`).

![Import a menu on Dan Basic: a CSV chosen, the AI ways locked](docs/screenshots/menu-import-csv.png)

The draft is matched against the menu, by number and then by name: each line is **New**, **Changed** (with what changed, "Price: £3.90 → £4.20") or **Same as menu** (folded away). A line the AI was less than 70% sure of says **Check this**, and a line with no price says **No price**; Dan never guesses a price. Sizes, extras, a set meal's contents ("Has 1 × 81, 1 × 300") and the allergens printed on the menu are shown; a line with printed allergens says **Check allergens**, and Dan adds no allergen the menu did not print. Chinese is never translated. The owner fixes numbers, names and prices on the page. Items on the menu but not in the import stay; the owner can tick any to hide when the draft is published (`setMenuImportHidden`). Hidden items are kept, not deleted.

![The draft matched against the menu: new, changed and the same, and an item ticked to hide](docs/screenshots/menu-import-review.png)

![Dan Pro: a photo read by the owner's AI, with a missing price, a line to check, sizes, an extra and a set](docs/screenshots/menu-import-ai-review.png)

**Publish** is refused while any price is blank. Otherwise it saves the owner's fixes on the draft (`updateMenuImportItem`), then asks the cloud to publish it (`publishMenuImport`): new items are added, changed ones updated in place, ticked ones hidden. **Discard draft** drops it (`discardMenuImport`). Nothing reaches the menu or the ordering site until the owner publishes. After that, **Last import** offers **Undo last import** for the newest published import, once (`undoMenuImport`): it takes off the items it added, puts changed items back and shows hidden ones again, and names any item changed by hand since, which it puts back too. Every step goes in the shop's Activity, with how the draft was made: Import with AI, a CSV, the assistant's chat, a connected app, or Dan.

![Undo the last import: the menu goes back to how it was](docs/screenshots/menu-import-undo.png)

A draft the assistant saved from the chat shows the same way.

![Imported menu draft from the chat: a line to check and a missing price, before Publish](docs/screenshots/ai-import-review.png)

The chat is a subscription on the shop's live channel (`aiChat`); a held change's action carries `pendingId`, which the card passes to `confirmAiChange` or `cancelAiChange`. Settings calls `aiSettings`, `setAiKey`, `clearAiKey`, `testAiKey`, `mcpConnections` and `revokeMcpConnection`; the draft, `menuImports` and the three calls above. The MCP address is `https://<cloud host>/mcp/shop`. A cloud that does not know `aiSettings` yet leaves the button and the settings row hidden, so nothing else changes. `NEXT_PUBLIC_DAN_AI_MOCK=1`, or `sessionStorage` `dan.ai.mock` outside a production build, answers in the browser for review. Do not set the variable on the live dashboard. `e2e/ai-assistant.spec.ts` runs this way and does not need a Dan cloud; `e2e/ai-assistant-live.spec.ts` runs the same screens against a local Dan cloud (see [The e2e suites](#the-e2e-suites)).

### Open and closed

The owner opens and closes the shop (RK, 1 Dec 2026, DAN-88). Closed, customers can read the menu but cannot order online or at a table; the shop's own orders in New order still work.

- **The switch** sits under the shop's name in the side menu, at the top of More on a phone, and at the top of Settings, Ordering ([`src/components/open-switch.tsx`](src/components/open-switch.tsx)). Only the owner can flip it. A cloud from before open and closed shows no switch.
- **While closed**, a band on every screen says so, with Open the shop beside it. When the cloud closed the shop by itself, the band says when and why.
- **The cloud closes a shop nobody watches:** with no dashboard open for 5 minutes (no live channel to the shop), it closes the shop, so an order never waits with nobody to see it. While the shop is open, the browser asks before the dashboard is left; the browser words that question itself, and a page cannot add to it. A demo shop never closes, and nothing asks before it is left (see [Demo shops](#demo-shops)).
- Opening and closing are in the owner's activity log, the cloud's own closing as "Dan".

### Options and add-ons

Three things can change what an item or a bill comes to: an item's **options**, **extras** on an item or a category, and **charges and discounts** on the whole bill (RK, 1 Dec 2026, DAN-86). The owner sets all three on the **Menu** page, each on the thing it belongs to. The server calls extras, charges and discounts all "add-ons", at three levels: item, category and bill.

![Choosing how an item is taken: a size, and its extras](docs/screenshots/options.png)

![The slip, with what was chosen under the item and the charges on the bill](docs/screenshots/addons-slip.png)

![The owner's charges and discounts, under the menu](docs/screenshots/addons.png)

- **Constraints** (DAN-69) are what a customer reads and confirms before ordering, in groups: **Settings, Shop, Constraints**. Allergens are every shop's group, with the fourteen entries UK law names: its list and wording are fixed, and the owner says whether customers are asked and when (every order, or only when something ordered carries an allergen). The owner makes other groups (Legal with 18+, say): a name, entries, the sentence the customer agrees to, and when it is asked. A group asked on every order needs no entries (the shop's terms). In an item's editor each group is a list of ticks, on the item and on each option choice; a group or entry removed comes off every item. A tick is the customer's own word and checks nothing: the screen says so. A cloud from before constraints is sent the allergens alone, and shows the allergens group only.
- **Options** belong to an item (in its editor): groups of choices that are part of the item, such as Size or Filling. A group is **Choose one** (the first choice is the one taken when none is picked) or **Choose any**. A choice has a name in one or both languages, a price change (`1.50` adds, `-0.50` takes off, empty changes nothing) and what it brings: allergens, or an entry of any of the shop's groups of constraints. Up to 8 groups an item and 20 choices a group. A set meal has none.
- **Extras** are paid additions offered with an item: extra cheese, a dip, a takeaway box. They are set where they belong:
  - **On an item**: the **Extras** section of its editor. Offered with that item and no other. The section also lists what the item gets **from its category**, read-only. Like the photo, extras save at once, apart from the item's own Save.
  - **On a category**: **Edit categories**, then **Extras** on the category's row. Offered with every item in it. **Offered in** says **This category only** or **Every category**; one on every category shows in each category's list, and changing it there changes it everywhere.
- **Charges and discounts** are on the whole bill (the list under the menu): a service charge, a carrier bag, a promotion.
- **Each of them** has: a name in one or both languages; adds or takes off; a fixed amount or a percentage; **Ticked by default**; **Required** (always applied, and cannot be taken off when the order is created); and where it is used: online orders, the shop's own orders, or both. The amount is shown as an order will show it ("+10%", "-£1.00") before it is saved. Up to 100 in all. Removing an item or a category removes the extras that were only for it.
- **Taking an order.** An item with options, or with extras of its own or of its category, opens a chooser (choices, extras, how many) before it goes on the slip. Any other item goes straight on with the extras ticked by default (an extra on every category does not stop the till), and **Change** on its line opens the same chooser. This is deliberate: a tap still adds a plain item at once, and nothing that needs a decision (a size) is added without one. The same item taken two ways is two lines. The bill's charges and discounts are ticked on the slip; a required one is shown ticked and locked. New order offers the ones for the shop's own orders, never the online-only ones.
- **Afterwards, only the owner.** On the order's page the owner can take a required charge off the bill or put one on, and add an item with any extra that item has. A line already on the order keeps how it was taken; to change it, remove it and add the item again (at the menu's price now). Every such change is in the record.
- **Where they show.** Under the item on the board's dockets, New order's slip and the order's own page. The bill's add-ons are on the slip and the order's page, above the total.
- **One rule for money.** The shop's rules in the Dan cloud price every order (`server/src/pricing.rs` in the cloud's repository). [`src/lib/pricing.ts`](src/lib/pricing.ts) is the same rule, step for step, so the slip can show the bill before it is sent; [`src/lib/pricing.test.ts`](src/lib/pricing.test.ts) runs the server's own cases with the server's own figures. An order's figures always come from the server.
- **Older servers.** A shop with no options and no add-ons sends orders exactly as before, so a server from before DAN-32 still works; it is asked for orders and items without the new fields, and has no add-ons. One from before levels (DAN-86) knows the bill and "every item": its add-ons on items read as extras on every category, those can still be saved, and saving an extra for one item or one category says the server needs updating.
- Dan does not work out VAT. How a charge or a discount is taxed is for the shop and its accountant.

### The record of changes

Every change the owner makes to an order is recorded on the server: who, when, each detail before and after (the bill's add-ons among them), each item's quantity before and after (with how it was taken, where an item is on the order two ways), and the bill before and after. A move of the ticket by the owner is recorded too. The record is shown, newest first, on the order's page, to the owner only.

- Nothing in the dashboard removes or edits a record, and the server has no call for it. This is deliberate: a till that could quietly rewrite its sales would be a tool for hiding them.
- The same rules run in the browser ([`src/lib/order-edit.ts`](src/lib/order-edit.ts)) to show the bill before saving. The server decides.
- A server from before this is asked for orders without the new fields; the Edit page then says what the server answers.

### Settings

Decided 27 Nov 2026 (RK), built in DAN-33. Every setting of the shop in one place, `/shop/settings`: a list of sections, each its own page.

| Section | Address | What is there |
|---|---|---|
| Shop | `/shop/settings/shop` | Shop details, the colour and logo for the ordering site (DAN-92). |
| Ordering | `/shop/settings/ordering` | The kind of shop, saved at once (DAN-143); open or closed; **Collection**, **Table service** and **Delivery**, switches of their own, on alone or together (DAN-143; at least one stays on, `no_order_method`); delivery by the shop's own driver, with its fee and minimum; ways to pay for each; bank details. While Stripe is not connected, card says so with a link to connect it. New order is always there: there is no till switch (DAN-91). Uber Direct is parked (DAN-89): not offered here or anywhere. |
| QR codes | `/shop/settings/tables` | Every shop's **skip the queue** card for its ordering address, for the counter or the window, and a card per table only with table service on (DAN-89, DAN-143). The tables start as the floor plan's, when it has any a card can carry (DAN-81), until the owner types their own. An order's ticket prints from the order itself (DAN-107). |
| Printers | `/shop/settings/printers` | Kitchen printers that print by themselves (RK, 6 Dec 2026, DAN-129): Star printers with CloudPRNT, which ask the Dan cloud for tickets, so no device has to stay open. Each printer's state (Online, Out of paper, Offline and so on) and how many tickets wait, **Test print**, and **Add a printer** or **Edit**: a name, 58 or 80 mm paper, the whole order or chosen categories, the words (both, English or 中文; both unless set), 1 to 3 copies, **Open the cash drawer** for an order paid at the shop (off unless switched on) and **Prints orders**. A saved printer shows its private address to put in the printer, with Copy and New address. A ticket prints when an order is accepted or made here, never when it is turned down. Owner only. Logic in [`src/lib/printers.ts`](src/lib/printers.ts), the page in [`src/components/printers-section.tsx`](src/components/printers-section.tsx). |
| Activity | `/shop/settings/activity` | Everything done in the shop, newest first, by who (everyone, the owner, online customers) and by day (DAN-44; its own page since DAN-94, when staff went). |
| Integrations | `/shop/settings/integrations` | Stripe (`/stripe`), with its state: Connected, Needs attention, Not connected, or Needs the Dan cloud. Uber Direct's old page (`/uber`) leads here (DAN-89). |
| AI assistant | `/shop/settings/ai` | Dan Pro. The owner's own AI key and the model id they type (OpenAI, Anthropic or Google; Dan names no model; only the key's last 4 characters are shown again; usage is billed by that provider; Google warns about its free tier) or the shop's MCP address for Claude and ChatGPT, with connected apps to revoke. On Dan Basic the page says it is part of Dan Pro and links to Subscription, with no price. A cloud that does not know `aiSettings` yet hides this row. |
| Subscription | `/shop/settings/subscription` | The shop's deal on card payments in plain words (DAN-41: Dan's fee comes from Stripe through the cloud; today "Launch offer: your first 100 card orders each month are free of any Dan fee, until ... Otherwise, Dan's fee is 0.5% + 10p of each card payment, at most £1.00 per order.") with this month's free card orders used (or, on a deal accepted before, the free card orders used), Dan's terms and their acceptance, and "Dan charges nothing else today." There is no shop server to buy (DAN-94). |

- **Stripe** (owner, through the Dan cloud): connect the shop's own account; then whether card payments are on (or waiting for Dan's terms, accepted under Subscription), and whether **Stripe is paying out** to the shop's bank or has payouts **on hold** (it needs something from the owner), with a link to the owner's own Stripe dashboard. Stripe pays card takings straight into the shop's bank; Dan never holds the money. A payout hold makes the integration say Needs attention.
- **Old addresses forward**: `/shop/ordering`, `/shop/board`, `/shop/tools` and `/shop/payments` (where Stripe used to send owners back) go to their section, with the address's details. The Ticket page (`/shop/ticket?order=<id>`) goes to the order's own page, and the kitchen, the pass and the views (`/shop/kitchen`, `/shop/pass`, `/shop/view/<id>`) to the Orders page (DAN-93). The old Connect page (`/connect`) goes to the sign-in page, and Settings, Staff and its activity log (`/shop/settings/staff`, `/shop/settings/staff/activity`) to Settings, Activity (DAN-94). The forward is temporary (307), not permanent, because browsers remember a permanent one for good. See [`src/lib/old-addresses.ts`](src/lib/old-addresses.ts).
- Charges and discounts stay on the Menu page, beside the items. Extras are in the item's editor and on the category's row.

### The corner, and no header

There is no header (DAN-78): a phone taking orders needs the row. The top right corner of every screen holds three things: the Dan cloud's light (nothing to tap; on a phone the light alone, with its words for a screen reader), the lock that opens Focus mode, and **Full screen**. Full screen is the browser's own and needs a tap. An iPhone has none for web pages, so the button says how to get the same: Share, then Add to Home Screen. Opened from the home screen, the button is not shown. The shop's name and the clock are in the side menu, and on a phone the shop's name is under **More**. Page titles keep clear of the corner through the `--corner` variable the shell sets ([`src/components/corner-tools.tsx`](src/components/corner-tools.tsx)).

Controls are 44 pixels high everywhere, with 16 pixel text, so a phone shows more of the page. The bar at the bottom of a phone is 48.

On a phone the Orders page starts with one thin row (DAN-80): Board and List as two icons, then the board's columns, each a name and its count on one line. The row scrolls sideways when the columns do not all fit, and the column shown carries its colour as a line under its tab, so the heading beneath is not shown. **Create order** is a round button floating at the bottom right, above the bottom bar. Tablet and desktop keep the words, the button in the row and the column headings.

### New order as a till screen

On a tablet or desktop, new order is one screen and takes the whole of it (RK, 1 Dec 2026, DAN-82): Dan's side menu is not shown on this page, and **Back to orders** leaves it. The menu is on the left as a grid of tiles (number, name in both languages, price, the photo as a thumb beside the number, and how many are on the order), under the search and a strip of categories that wraps so none is out of sight. The order is on the right and stays in view. Its lines, bill add-ons and the note or customer's details scroll inside the panel, and a new line is scrolled to; the total and the buttons that place the order stay put beneath, **Not paid yet** first where the shop's payment rule offers it, then **Paid**. The panel is as tall as the screen below where it starts, measured, so the focus line or a notice above does not push the buttons off the screen (DAN-83). Once placed, the panel says so, and the next tile tapped starts the next order. There is no number keypad (DAN-91).

A phone keeps one section a page: the items as a list, then the bill. Which of the two is shown follows the window's width ([`src/lib/use-wide.ts`](src/lib/use-wide.ts)), so both are the same pieces of [`src/components/create-order.tsx`](src/components/create-order.tsx), placed differently.

### Focus mode

**Focus mode** locks a tablet to one job: **New order** or the **Orders board**. Locked to New order, the tablet shows New order; locked to the Orders board, it shows the board, not the list. Anyone signed in can turn it on (the lock in the top right corner). The tablet goes full screen with no menu, a line at the top says what it is locked to ("Focus mode on: Orders board · Hold the lock 3 seconds to exit"), and any other address sends it back. Each ticket on the board starts with the table, where it has one.

- **To leave:** hold the lock in the top right corner for 3 seconds. A tap only says to hold it. It stops accidents; it is not a security lock.
- The lock is saved on the tablet, so a reload stays locked. Browsers need a tap to go full screen again: a Full screen button shows until then. iPhones have no full screen for web pages; the simplified screen still applies.
- A tablet locked before DAN-93 to the kitchen, the pass or any view opens locked to the Orders board.
- Signing out unlocks the tablet.
- **Made for touch.** After a status button is tapped, the board ignores action taps for 0.7 seconds ([`src/lib/tap-guard.ts`](src/lib/tap-guard.ts)): the next step's button lands in the same spot, and a finished ticket slides the next one under the finger, so a double tap must count once. Locked screens have no pull-to-refresh or bounce (a reload leaves full screen) and no text selection or copy menu on a long press; New order's fields still type. Buttons visibly press. Every control on the board and New order is at least 44 by 44 pixels. Pinch zoom stays on, for anyone who needs it larger.
- Logic in [`src/lib/focus.ts`](src/lib/focus.ts).

UI copy is English, with Chinese beside the labels a shop already says. The language control switches the chrome to Traditional Chinese (`zh-Hant`). Strings live in [`src/lib/i18n.ts`](src/lib/i18n.ts), with the shop's words written in: Menu, Item, Items (餐牌, 項目; DAN-93). There is no Words editor. Item names are data, not chrome, and both languages are always stored on the menu.

## Look

The dashboard is always in Dan's look, for every shop: the website hero demo's warm paper, near-black ink and vermilion, in DM Sans (RK, 1 Dec 2026, DAN-92; the look and typeface since 3 Dec 2026, DAN-112). There is no theme and no typeface to pick. The shop's own colour and logo are for its ordering site only, set in **Settings, Shop, Your ordering site**: a colour (saved with **Save colour**, or back to Dan's with **Use Dan's colour**), shown on a sample of the site with its text kept readable, and a logo to upload, replace or remove, kept by the Dan cloud like an item photo (`POST <cloud>/logo`). A demo shop's visitor sees its colour and logo, switched off.

- **Derived and checked.** [`src/lib/theme.ts`](src/lib/theme.ts), shared with the ordering site, derives every colour role from paper, ink and accent and moves any that would be hard to read: body text aims for 7:1, nothing goes below 4.5:1. The ordering site paints Dan's paper and ink with the shop's colour as the accent through it; the sample in Settings uses the same rules.
- **Not themed.** The mark stays vermilion and the word "Dan" stays in its serif.
- **The hero demo's standard** (DAN-113; the rules are in the wiki's [UI and Motion Standard](https://github.com/DanPartners/wiki/blob/main/02-Engineering/Design-System/UI-and-Motion-Standard.md)). The tokens are in `src/app/globals.css`: five ink tints (`tint-1` to `tint-5`, 4% to 17%) for hover, the current menu row and quiet pills; radii by job (`rounded-control` 7px, `rounded-small` 5px, `rounded-row` 6px, `rounded-panel` 12px, `rounded-stamp` 3px); `shadow-float` for what floats; and the type steps `type-page`, `type-section`, `type-sub`, `type-number` and `type-amount`, figures tabular. The shared pieces are in [`src/components/ui.tsx`](src/components/ui.tsx): buttons, the switch, `Segmented` (a tinted track, the chosen segment on the surface), `Pill` (quiet, strong or accent), dialogs and sheets. Icons are [Lucide](https://lucide.dev) (`lucide-react`): a way back or on is an arrow icon beside its words, not a character in them. The heaviest mark goes on the one thing that is news: a fresh "Paid by card" is an ink stamp, a later one a quiet tint, and "Not paid yet" is outlined in the accent. On Sales only the takings is big.
- **Strips that scroll** (the board's column tabs on a phone, the menu's categories): `scroll-fade` scrolls them sideways and fades their last 2rem, so a cut-off chip reads as "more this way".

## Mark and icons

The mark is 單 drawn from flat strokes, with the last stroke falling as a torn receipt. `DanMark` is the seal (white on a vermilion rounded square) and `DanGlyph` is the character alone, both in [`src/components/mark.tsx`](src/components/mark.tsx). The same torn edge finishes order dockets and New order's slip (`torn` in `globals.css`).

`src/app/icon.svg` is the source. The favicon, the iOS home screen icon and the install icons in `public/icons/` are rendered from it:

```bash
node scripts/render-icons.mjs
```

The brand masters (app icon, Instagram square and circle) and the design language live in the [wiki](https://github.com/DanPartners/wiki), under `Attachments/` and `02-Engineering/Design-System/`.

## Motion

Nothing pops (DAN-57 and DAN-113, after the website's hero demo). The timings and curves are the wiki's [UI and Motion Standard](https://github.com/DanPartners/wiki/blob/main/02-Engineering/Design-System/UI-and-Motion-Standard.md). With reduced motion every change is simply there.

- **The board.** [`src/lib/use-board-travel.ts`](src/lib/use-board-travel.ts) follows every ticket from one render to the next. A ticket that changes column is lifted and carried there as one object (750ms near, up to 900ms across the board, `travelMs`) while its neighbours close up and make room; a new order opens its space, then fades in; a ticket that leaves fades where it stood (320ms); a column shown for the first time brings its tickets in a short step apart.
- **Opening and closing.** Counts roll and bands open their own height with the [StageShow](https://benji.org/stageshow) kit parts `Roll` and `Collapse`, vendored unchanged in `src/stageshow/kit` (MIT, see `src/stageshow/LICENSE`; ESLint skips that folder). `Collapse` opens the closed band, the server-error band, the sound notice and the list's docket, and holds what it showed while it folds shut.
- **The new-order toast** drops in whole over the top strip (the corner tools and the title), one line: a dot, Online, the number and what was ordered. Tapping it opens the order.
- **Pages** cross-fade with a short rise (200ms) through React's `ViewTransition` (`dan-page` in `globals.css`); taps pass through while it runs. An order's page says "Order" and the way back while it loads, never a blank page. Board and List cross-fade the same way with [`crossfade`](src/lib/crossfade.ts). The side menu changes at once.
- **The list** keeps a row that arrives or leaves in place while its space opens or folds ([`usePresence`](src/lib/use-presence.ts), 600ms). A new search or a list still loading simply shows.

## Fonts

DM Sans for headings and text (400, 500 and 600), Noto Sans TC for Chinese: DM Sans has no Chinese, so the stack falls to it (DAN-112, replacing IBM Plex Sans). [`src/app/globals.css`](src/app/globals.css) has one `[data-typeface]` block, `dm`, the one id in the shared `theme.ts` (DAN-92, DAN-95); the dashboard sets it on `<html>`.

- **Not themed:** the word "Dan" is the brand wordmark and stays in Bodoni Moda (`font-wordmark`).
- Latin fonts are loaded through `next/font`: DM Sans and the wordmark, nothing else. The printed ticket (DAN-107) is in DM Sans too: there is no mono face.
- Traditional Chinese is a subset of [Noto Sans TC](https://fonts.google.com/noto/specimen/Noto+Sans+TC) and [Noto Serif TC](https://fonts.google.com/noto/specimen/Noto+Serif+TC), shipped in `public/fonts/` under the SIL Open Font License (`OFL-noto-sans-tc.txt`, `OFL.txt`). The subsets hold the characters in the app's own source (`src/`). The files in `public/fonts/` were built while `src/` still held the old in-browser Golden Dragon menu, so they also carry that menu's characters until the next rebuild. Anything else a shop types falls back to the device's Chinese font. After adding Chinese copy, rebuild them:

```bash
pip install fonttools brotli
python3 scripts/subset-zh-fonts.py "NotoSansTC[wght].ttf" "NotoSerifTC[wght].ttf"
```

