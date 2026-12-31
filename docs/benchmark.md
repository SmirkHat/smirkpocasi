# Forecast accuracy benchmark

`/benchmark` compares what each source forecast with what ČHMÚ stations then measured: how accurate each source is, how far ahead it stays useful, and how it improves as the time approaches.

## Turning it on

The collector starts only where `BENCHMARK_DATA_DIR` is set, so Vercel and other short-lived hosts never run it.

- **Docker Compose:** `docker-compose.yml` sets the variable and a named volume. Nothing else to do.
- **Dokploy or a plain `docker run`:** add a volume mount at `/data/benchmark`, then set `BENCHMARK_DATA_DIR=/data/benchmark`. Without the mount, every redeploy deletes the data.

The UI on Vercel reads results from the API host through `VITE_API_BASE`. A short-lived host answers `{ "enabled": false }`.

It needs Node 22.13 or newer for the built-in `node:sqlite`. There is no new dependency. If storage or SQLite is unavailable, the API keeps running and the page shows the reason.

## Optional point forecasts

These settings belong on the API host alongside `BENCHMARK_DATA_DIR`. Each enabled provider gets up to four requests a day, at 07:20 and 19:20 UTC for Praha Ruzyně and Brno Tuřany. They have no weight in the home forecast. Disabled providers make no requests and create no failed snapshots.

| Provider | Required settings | What the live report compares |
| --- | --- | --- |
| [Foreca](https://developer.foreca.com/docs/point-forecasts) | `FORECA_BENCHMARK_ENABLED=1` and `FORECA_API_KEY` | Hourly Brier score against the full SmirkPočasí consensus under **Srážky** |
| [Météo-France](https://meteofrance.com/application-meteo-france-politique-de-confidentialite) | `METEOFRANCE_BENCHMARK_ENABLED=1` and `METEOFRANCE_POINT_TOKEN` | Temperature and wind for the point forecast, scored separately from AROME and ARPEGE |
| [Meteopress](https://www.meteopress.cz/kontakt/) | `METEOPRESS_BENCHMARK_ENABLED=1` | Temperature and wind for hours with an explicit UTC offset |

Use your own authorized access. Check that the agreement covers temporary storage and public aggregate accuracy results, including [Foreca's terms](https://business.foreca.com/weather-api/terms-of-service). The two undocumented point feeds need permission from their operators. A Météo-France open-model API key does not grant access to the point service. Credentials from other apps are never needed.

The saved Prague Météo-France sample has 119 **three-hourly** timestamps, of which 83 carry temperature or wind. The other 36 have null numerical forecasts. The six-hour rain totals overlap. Meteopress provides 57 hourly forecasts and nearby station metadata, but no station identifier and observation timestamp for its `actual` value. Neither source contributes measured rain.

### Hourly precipitation probability

The collector pairs forecasts for the same station, issue and hour through seven days ahead. Foreca marks the **end** of the hour. The collector adds one hour to the consensus timestamp and skips hours already in progress. Both predictions must be available. The event is a ČHMÚ gauge total of at least 0.2 mm across all six ten-minute readings, with the station above 2 °C. These are the app's verification thresholds.

Each score is the mean of `(probability - outcome)²`, with probabilities between zero and one and the observed outcome either zero or one. Lower scores are better. The report shows the number of matched forecasts and wet events by lead group. It stays empty until pairs can be evaluated. This score is separate from the existing six-hour rain totals. Paired probabilities are deleted on scoring or after 72 hours without observations. Only monthly totals by station and lead bucket remain.

## What runs

| Step | When | What |
| --- | --- | --- |
| Snapshot | 01:20, 07:20, 13:20 and 19:20 UTC | Stores each source's hourly forecast for 18 Czech and 3 Slovak stations, using the same parsing and merging as the home page. |
| Commercial and unofficial sources | 07:20 and 19:20 UTC, Praha and Brno only | Four loads a day per source, because of daily quotas and unclear terms. |
| Candidate sources | Every snapshot, all stations | Sources that visitors do not get yet, stored to decide their weight from data. Now DWD MOSMIX, twice: with the forecast for the station itself (`mosmix`) and only from the stations around (`mosmix_around`). About 1 MB per snapshot from DWD's open data, no quota. And the temperature of GeoSphere Austria's 1 km ensemble, below which 10, 50 and 90 % of its 17 runs stay (`claef_p10`, `claef_p50`, `claef_p90`), up to 60 hours: one request of 23 kB per snapshot for all stations. |
| Measurements | After each snapshot | Czech stations from ČHMÚ's 10-minute feed, which keeps three days, so a short outage loses nothing. Slovak stations from SHMÚ's per-minute feed: temperature and wind at the full hour, a few shared files per hour. Slovak stations get no rain score (the feed has no trustworthy hourly totals) and no archive (SHMÚ publishes no hourly history), and they stay out of the page's headline average until picked one by one. |
| Scoring | After each snapshot | Adds forecasts whose time has come to the error totals. A row is marked in the same transaction, so nothing is counted twice. |
| Archive | In the background | Scores Open-Meteo's Previous Runs for the last twelve finished months, one request per station and month, 30 s apart. New months join by themselves. |
| Stream sensors | Once an hour | Air temperature and humidity of about 70 flood sensors in the Ústí region, one file for all. Only stored, see below. |

## How it scores

- **Lead** is the time between storing a forecast and the hour it describes, not the age of the model run. That is what a visitor experienced.
- **Temperature and wind:** mean absolute error, bias and share of forecasts within ±2 °C or ±5 km/h, against the reading at the full hour.
- **Rain:** six-hour totals, with an event at 0.5 mm or more. One-hour windows would count a shower one hour off as both a miss and a false alarm, and sources disagree on whether a step's rain falls before or after its timestamp. The score is ETS, shown with hit rate and false alarm ratio because ETS alone is sensitive to bias.
- **Hours of rain:** the home page files rain under the start of its hour, the benchmark under the end. A source scored on its own keeps the hour its provider stamped, so scores stay comparable since the first snapshot, except for the two sources under "December 2026" below. Yr (one hour early) and Aladin (one hour late) are therefore scored slightly too low: one hour costs ICON 0.04 ETS on the first day and 0.01 on the second.
- **Cold rain is not scored:** if any hour of the window is at 2 °C or below, the window is skipped, because unheated gauges can miss snow.
- **Reach** is how far a source forecasts at all, up to the seven days the app asks for. **Useful horizon** is how far its bucket errors stay within 2 °C, 5 km/h or ETS 0.2.
- **Not scored:** the shift from current station readings that the home page adds to the first hours. The benchmark's stations are the ones it would be measured against, so the score would only show that a station agrees with itself.
- **Baseline:** "the same hour on the latest whole day known at issue". A source that does not beat it adds nothing.
- **Fair comparison:** commercial sources run at two stations only, so "Proti konsenzu" compares each source with the open consensus only on the station-months and leads where that source was measured.

**MOSMIX looks better here than it is.** DWD corrects it with the measurements of its stations, and the benchmark stands on the same ones. `mosmix_around` leaves out every station within 10 km, which is what most places would get. Decide its weight from that line. On 23 and 24 December 2026, the only days whose runs were still online, its temperature was off by 0.5 °C at its own stations and by 0.6 °C between them, no better than the consensus. Its wind is useless away from the station (off by 5 to 6 km/h instead of 3 to 4).

**The range of GeoSphere's ensemble.** Its archive holds four runs only, so it cannot be tested on the past. In one night 44 to 56 % of the measurements fell between its 10 and 90 % lines, where 80 % should. The edges are stored but not ranked, because an edge has no error of its own. The share inside the range, by day ahead:

```sql
SELECT (lo.valid - lo.issued) / 86400 AS day, AVG(o.temperature BETWEEN lo.temperature AND hi.temperature) AS inside, COUNT(*) AS n
FROM forecast lo
JOIN forecast hi ON hi.source = 'claef_p90' AND hi.station = lo.station AND hi.issued = lo.issued AND hi.valid = lo.valid
JOIN observation o ON o.station = lo.station AND o.valid = lo.valid
WHERE lo.source = 'claef_p10' GROUP BY day;
```

Raw forecasts are kept for 60 days, so run it before the first ones go.

Two consensus lines answer whether the commercial sources help: `consensus` uses every source and exists only at the two stations and two slots above, while `consensus_open` uses open sources and exists in every snapshot.

## Limits

- Results come from a point at a station, while a model describes a grid cell, so no source reaches zero error. Stations also feed the models' starting conditions.
- Ranks are withheld for 14 days or under 200 pairs. Hourly errors are strongly correlated, so a large pair count does not mean high certainty, and small differences between sources are not meaningful.
- Sources with 3-hourly steps (wttr.in, probably Počasí.cz at long leads) get no rain score, because a window with gaps has no total.
- WeatherAPI reports only the current day, and Pirate Weather 48 hours, so their curves stop there.
- The archive covers only Open-Meteo's deterministic models. Its day-sized buckets come from the age of the run, so it is not directly comparable with live numbers. Its reach stops at seven days because the old runs do, so seven days there means "at least seven".
- The archive's consensus is built from those models alone, with weights partly tuned on the same months. Treat its lead over single models as an upper estimate until live data confirms it.
- The archive's consensus uses the general weights, without ICON-D2's higher one for temperature and rain: with only ten models, weight 5 already gives ICON the share that weight 15 gives it on the home page.
- The archive's consensus keeps the same ten models in every month, GEM and KNMI HARMONIE included, although visitors in Czechia no longer get these two since December 2026. So months can be compared, and GEM stays measured in case the swap has to be reconsidered. AICON, the AIFS ensemble and C-LAEF are missing: asked for AICON in months before it existed, the archive did not answer within 40 seconds. One difference remains in rain: months scored from this version on count hours under 0.1 mm as dry, as the home page does.
- Changing how the consensus is calculated does not rescore finished months or past live forecasts. Compare a change only on forecasts issued after it went live.
- DWD ICON takes ICON-D2's values for as long as ICON-D2 reaches, so the two match in the first two days. Both still enter the consensus, as they do on the home page.
- AROME returned values only for Praha, Plzeň, České Budějovice, Cheb and Doksany, so it has fewer pairs than the other models.
- Pirate Weather's hourly block and all keyed sources were not exercised during development, because the keys live on the API host.

## December 2026: results that do not continue

The first start of the version with these changes moves two sets of live results to the dataset `live-before-2026-12-fix`. They stay in `benchmark.sqlite`, but no page shows or sums them, and the two sources start again from zero.

- **Aladin, rain.** Dry hours often arrive as -0.0002 mm. The old code dropped them, so a window with one such hour had no total, and mostly the wetter windows were scored. That made Aladin look 0.36 mm too wet. Its temperature and wind continue.
- **Meteosource, everything.** It answers in UTC without saying so, and the old code read that as Prague time, an hour off in winter.

Forecasts of both that were stored before the start and verified after it join the old dataset too. The days for the 14-day rule count from the start. If the previous version runs in between, the next start of this one repeats the move, and the few right results collected before that go with the old ones.

**The two consensus lines continue, but not with the same method.** Since the same version ICON-D2 weighs more for temperature and rain, an averaged hour below 0.1 mm counts as dry, and every source's rain is filed under the hour it falls in. Results before and after come from two different calculations and share one total for December 2026. Compare them by month, and use January 2027 as the first month of the new one.

That also moves "Proti konsenzu" of **every** source, because the open consensus is its base. From the same answers the new consensus scores 0.57 instead of 0.51 ETS for rain, and its error falls from 0.33 to 0.29 mm, so the others look about 15 % worse at rain from that day on without having changed; it is only fair again from January 2027 on. Temperature moves a little in the same way, wind not at all. The page says so with the date of the first snapshot of the new kind, which it takes from the data (`status.consensusChangedAt`): the first one after `misread_until`, the mark that the first start of the new version leaves in `meta`. A file without older snapshots has no such date and shows nothing.

## Stream sensors in the Ústí region

The flood sensors at `voda.portabo.org` also measure air temperature and humidity. They stand in valleys, typically 52 m below the land around them, where ČHMÚ has no thermometer. Nobody publishes their history, so `streamSensors.ts` stores every reading in the table `stream_reading`. **No page reads it.** A sensor over water or in the shade can be off by a constant amount, so its usual departure from the ČHMÚ stations around has to be learned before a value may be used. The night of 25 December showed −0.74 °C on average, too little to tell a cold valley from a wrong sensor. Judge them after about ten clear nights.

ČHMÚ readings and model values for the same hours can be downloaded later, so they are not stored here.

## Terms

Commercial forecasts are deleted as soon as they are scored, and the public target view shows only open sources. Their terms on storage and on publishing comparisons could not be confirmed, so check them if a provider objects to appearing on the page. DWD MOSMIX is CC BY 4.0, source Deutscher Wetterdienst, and so is the ensemble of GeoSphere Austria. Measured data is credited to ČHMÚ on the page, and to SHMÚ Open Data (CC BY 4.0) for the Slovak stations, and the archive to Open-Meteo (CC BY 4.0). The catalogue entry of the stream sensors states that they are neither a copyrighted work nor a protected database.

## Storage

`benchmark.sqlite` holds raw open forecasts for 60 days. One slot measured 1.2 MB with its indexes for 12 stations, so 18 stations level off at about 450 MB. Scores and measurements stay indefinitely and should add roughly 30 MB a year, estimated from row sizes. Back up the volume if the history matters, since live data cannot be recreated.

The stream sensors take 18 MB a year. Readings older than 400 days are deleted.
