# Web client

A single-page web app, written with React, for the HTTP API described in [http-api.md](http-api.md). It lives in `client/` and is a separate npm package with its own `package.json` and lockfile.

## Running it

Start the API, then the client in a second terminal:

```bash
# terminal 1, from the project root
MONGODB_URI="mongodb://127.0.0.1:27017/expenses" npm start

# terminal 2
cd client
npm install
npm run dev
```

Open <http://127.0.0.1:5173>.

| Command (in `client/`) | What it does |
|---|---|
| `npm run dev` | Development server on port 5173 with live reload. |
| `npm run build` | Production build into `client/dist/` (static files). |
| `npm run preview` | Serves the built files locally. |
| `npm test` | Runs the client's tests. |

In development the browser talks only to the Vite server. It passes the API's paths (`/groups`, `/expenses`, `/settlements`, `/auth`, `/health`) on to the API at `http://127.0.0.1:3000`, so everything is one origin and the API needs no CORS settings. Set `API_URL` to point at another API address. The production build contains no server: start the API with `CLIENT_DIST=client/dist` and it serves the built files together with the API on one origin (the files in `/assets` are cached for a year because their names change with their content; `index.html` is always fetched again). Allowing cross-origin requests is not supported. See [deployment.md](deployment.md).

## What you can do

- **Log in or create an account:** the first screen when nobody is logged in. A logged-in person sees their name and a *Log out* button in the header; if the login ends while they are using the app, they are taken back to the login screen.
- **Groups:** see your groups (only the ones you are a member of), start a new one by typing its name and the *other* members (one per line or separated by commas; you are added automatically).
- **One group:** everything on one screen, loaded together so the numbers always agree. On a wide screen the page has two columns (balances and expenses; payment history and members); on a phone it is one column.
  - **Balances:** one card per member with a coloured initial, the balance in words (*is owed ₹x by the group*, *owes the group ₹x*, *is settled*) and what the suggested payments ask of that person (*Pays Bela ₹x*, *Gets ₹x from Asha*). A balance is a person's position with the whole group, after every expense and payment, not a debt to one person; the screen says so. Below the cards are the **suggested payments**, each with a button to record it.
  - **Expenses:** add one (description, category, amount in rupees, who paid, who shares it, split equally or by exact amounts), edit it, void it, show voided ones (a switch under the button), and see an expense's earlier versions. An expense that has been edited says so ("edited", or "edited 3 times"); the version number the API uses to detect conflicting changes is not shown.
  - **Payment history:** the recorded payments with their dates; a button opens the form to record another payment between two members (it is closed until asked for); a mistaken payment can be voided.
  - **Members:** everyone in the group (your own entry says *(you)*; someone who left says *(left)*), and a box to add a member *by name* (someone who does not use the app) or *by email* (someone who has registered; the group then appears in their list). The group's leader also sees *Remove* next to each member and *Add back* next to each member who left.
  - **Leaving and deleting:** under the group's name, an ordinary member sees *Leave group* (it works when they are settled up; otherwise the screen shows why), and the leader sees *Delete group* (it asks first, and deletes the group and its records for everybody). Someone who left sees the group in read-only form: a note, the history, and *Remove from my list*; nothing can be added or changed, and the people who left are no longer offered when choosing who paid or who shares. An expense or payment that names someone who left cannot be edited or voided, and says so. The list of groups marks the ones you left.
- **Suggestions:** leaving the description box proposes a category (the person can change it; once they have, it is left alone), and *Quick add* above the expenses turns a sentence such as "dinner 900 with Bela, Dev paid" into a filled-in expense form with notes about whatever could not be understood, or a sentence such as "Dev paid me 1000" (one person paying another) into the filled-in *Record a payment* form. A draft is only a filled-in form: nothing is saved until *Add expense* or *Record payment*; a person the draft could not work out shows as "Choose…". They work without a language model (plain rules) and say which of the two answered; see [suggestions.md](suggestions.md).
- **Light and dark:** the page starts light. The button in the header switches to a dark version and back; the choice is remembered in the browser.

For an equal split the form shows each person's share before saving, with any odd paise given to the first people in the list (for example ₹100.00 between three: ₹33.34, ₹33.33, ₹33.33). For an exact split it shows how much of the total has been given out.

**Editing and conflicts.** Saving or voiding an expense tells the API which version the person was looking at. If somebody else changed the expense meanwhile, the API refuses; the screen shows the API's message, keeps what the person typed, and offers *Load the latest version*. Nothing is overwritten silently.

## How it is built

```
client/
  index.html, vite.config.js
  src/
    main.jsx             starts the app
    App.jsx              the shell: provides the API client, shows the page for the address
    router.js            the two addresses (#/ and #/groups/<id>)
    api/client.js        the only place that knows the API's URLs
    SessionContext.js    who is logged in, and what to do when the server says the login ended
    hooks/useLoginState.js  finds out at start-up whether the browser is logged in
    lib/auth.js          checks of the login and registration forms
    lib/money.js         rupee text <-> paise (the server's own rules), balances in words
    lib/forms.js         what the user typed -> what the API expects, and back
    lib/payments.js      what the suggested payments ask of one member
    lib/edits.js         how to say that an expense was edited, from its version
    lib/members.js       who is still in a group, who the user is in it, who leads it
    lib/avatars.js       a member's initial and colour
    lib/dates.js         dates in the Indian style (14 Oct 2026)
    hooks/useLoad.js     load data when a component appears; reload on request
    hooks/useAction.js   run something the user asked for; track busy / failed
    hooks/useTheme.js    light or dark, remembered in the browser
    styles.css           all the styling (colours are variables, so the dark version only changes them)
    pages/               AuthPage (log in / create account), GroupsPage, GroupPage
    components/          forms, lists, panels, small shared pieces
  test/                  the tests
```

Choices worth knowing:

- **Plain React, no extra libraries.** State lives in components and two small hooks; there is no state-management or data-fetching library and no routing library. The router is about 30 lines and uses the part of the address after `#`, which never reaches the server and so cannot clash with the API's paths.
- **One definition of the money rules.** The client imports the server's `src/money.js` and `src/splits.js`. What the form accepts and how it splits are therefore exactly what the API's code does. This is why the client is built from within this project folder and not on its own.
- **Logic is separate from drawing.** Turning form input into an API request (`lib/forms.js`) and talking to the API (`api/client.js`) are plain functions with no React in them. They are tested directly, and the root test suite also runs them against the real server.
- **The client checks only to save a round trip.** The API checks everything again and has the final word; its messages are shown as they are.
- **After every change the whole group screen is loaded again.** That is simple and keeps balances, suggested payments and lists consistent with each other, at the price of a few extra requests.
- **Dangerous actions ask first.** Voiding shows "Sure?" inline before anything is sent, and the button is drawn in red so it is not mistaken for an ordinary one.
- **Styling is plain CSS with no extra libraries.** The fonts are the system's own, so nothing is downloaded. Colours are CSS variables; the text and background pairs were chosen to have a contrast ratio of at least 4.5 : 1 in both versions (calculated, not audited with assistive technology). The colour of a member's avatar comes from their id, so a person has the same colour on every screen.
- **Server trouble is reported plainly.** Any 5xx answer, or an unreachable server, is shown as a short message with a *Try again* button; the API's own error messages (for mistakes by the user) are shown unchanged.
- **A failure while drawing a page** shows a message and a link back instead of an empty screen (an error boundary).

## Tests

The client's tests use Vitest with jsdom and React Testing Library. They cover the form and money logic, the avatar, date and suggested-payment helpers, the router, the API client (with a stand-in for `fetch`), the hooks (including the theme), and every screen: loading, empty and failed states, creating groups, adding, editing, voiding and viewing the history of expenses, conflicts, recording and voiding payments, adding members, and leaving, removing, adding back, taking a group off the list and deleting it. Screens are tested against a stand-in for the API with the same methods.

jsdom is a simulation of a browser, not a browser. The pieces that cross from the client to the real server are tested separately, in the server's own test suite, by running the client's API wrapper and form logic against the real API and a real database.

## Known limitations

- **Accounts are basic:** no email verification, no password reset, no way to hand over a group's leadership (see [accounts.md](accounts.md) and [group-lifecycle.md](group-lifecycle.md)). The login is a cookie the browser keeps; the client never sees or stores the session token (the cookie is `HttpOnly`) or the password after sending it.
- **No live updates.** Changes made by other people appear after a reload (or after the next action), not instantly.
- **Lists show at most 200 expenses and 200 payments** of a group; there is no paging.
- **Rupees only**, typed as digits with at most two decimals (no thousands separators). Dates are shown in the Indian style (for example 14 Oct 2026) in the browser's time zone.
- **Accessibility** has had the basics (labels on every field, alerts announced, keyboard use) but has not been audited with assistive technology.
- **No CORS:** the client works only from the address that serves it (the development server or the API with `CLIENT_DIST`).
- Verified with the Vite development server and the built-in jsdom tests, and by hand in Chromium-based browsers at desktop and phone widths, in both the light and the dark version; other browsers have not been tried.
- Tested with React 19.2.8, Vite 8.3.3 and Vitest 4.1.11 on Node.js 24.11.1.
