# New England Day Trips

A web app that suggests day trips from Lebanon, NH, fitted to the date's season, weather and daylight.

Live site: https://trgreiss.github.io/day-trip-planner/

## What it does

- **Plan:** pick a date, a rough departure time and a focus. You get three itineraries, each in a different region, with a timeline, drive times, the forecast at each stop, sunrise and sunset, and reasons it fits that day.
- **Rules it never breaks:** home the same night, at most 6 hours of driving, hikes finished before dark (with a wider margin in winter), one big hike per day, and meals at sensible times. How far it reaches depends on daylight: about 2 hours each way in December, up to 3 hours in summer.
- **Weather:** it uses the free [Open-Meteo](https://open-meteo.com/) forecast for 30 regions. When the mountains look bad it looks for better weather elsewhere, such as the coast or the valleys; when it's bad everywhere it leans indoors. Beyond the 16-day forecast it uses typical weather for the season.
- **Seasons:** foliage timing by latitude and elevation, sugaring season, apple season, holiday events, winter carnivals and fairs, plus seasonal closures (mud season on Vermont's high trails, the Mt Washington Auto Road, the Kancamagus and more).
- **Coverage:** log trips, including ones planned outside the app. A map shows which regions you've covered, and the planner favors places and regions you haven't seen yet.
- **AI planner (optional):** paste an Anthropic API key in Settings and Claude assembles the itineraries. It starts from the curated list, and can search the web for other places, this year's event dates and opening hours. The app then checks its plans against the drive, daylight, hours and meal rules above. Without a key, a rule-based planner does the work.

## Data

`src/data/places/` holds about 200 hand-picked places across all six states: hikes, towns, museums, historic sites, farm stands, sugarhouses, cheesemakers, seafood shacks, breweries, winter sports and yearly events. Each place has its location, a typical drive time from Lebanon, the months it's open, typical hours and tags. Events use the dates their organizers have published where we have them (`dates`), and otherwise their usual pattern (`rule`, or `window` and `days`). On Thanksgiving, Christmas and New Year's Day the app leaves out places that usually close (`src/lib/holidays.ts`). **Hours and dates are typical, not live.** The app always tells you to check before going. To add a place, add an entry to the right state file. `npm test` checks every entry (valid region, plausible drive time, valid months and hours).

## Privacy

Everything is stored in your browser (`localStorage`). Your API key never leaves the browser except in requests to Anthropic, and backups never include it. Settings can download and restore a backup file.

## Development

```
npm install
npm run dev      # http://localhost:5173/day-trip-planner/
npm test
npm run build
```

Pushing to `main` builds the site, runs the tests and deploys to GitHub Pages (`.github/workflows/deploy.yml`).

Stack: Vite, React and TypeScript; Leaflet with OpenStreetMap; suncalc; the Anthropic TypeScript SDK.
