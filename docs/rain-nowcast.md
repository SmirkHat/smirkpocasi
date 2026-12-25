# Rain in the next two hours

`/api/home` carries `radarRain`: what the ČHMÚ radar says about the place in ten-minute steps. `rainNowcast()` in `src/utils/rainNowcast.ts` joins it with the merged hourly forecast into steps with an amount and a probability.

## Data

ČHMÚ open data, [CC BY 4.0](https://www.chmi.cz/vylou%C4%8Den%C3%AD-odpov%C4%9Bdnosti), so ČHMÚ must be credited next to the values. Every five minutes it publishes the MAX_Z picture (35 kB) and an archive with its extrapolation for 10 to 60 minutes (150 to 190 kB). The extrapolation only moves echo; it does not grow or decay it. `src/server/radarFiles.ts` downloads each file once, for all visitors and for the radar page, 10 seconds after its time at the earliest. On 25 December 2026 pictures came out 5 seconds after it and archives after 5 or 65.

The "nowcast" in Aladin's own answer is the same radar extrapolation, not the model: all 174 wet values in nine answers were radar classes converted to mm/h.

## Method

- Each step reads how much of the surroundings (3 and 15 km) reaches 8, 16 and 28 dBZ. The second hour carries the last picture on along the same motion.
- Steps end where the echo would have to come from outside the picture. That cuts about one forecast in six short near Cheb and one in a hundred in the east.
- A logistic regression per lead weighs the echo against the amount and chance of the hourly forecast. The chance is the one shown on the page, after the correction of its odds (`oddsFactor` in `robustAggregate.ts`).
- The probability of a step is that a gauge collects 0.1 mm in those ten minutes, or did within 20 minutes both before and after them. The amount is the expected one. The page's limit of 0.2 mm an hour drops 2.4 % of the steps that reach 30 % and changes no score.

## What it is worth

84 days from December 2025 to November 2026 (rainy, partly rainy and dry days, weighted back to a normal year), 15 ČHMÚ gauges, above 2 °C, scored on days left out of the fit. Radar history came from OPERA composites (CC BY 4.0), because ČHMÚ keeps eight days.

| Minutes ahead | Brier score against the hourly forecast alone | Against radar alone |
| --- | --- | --- |
| 0-10 | 28 % better (25-31) | 19 % better (13-23) |
| 20-30 | 23 % better (20-25) | 17 % better (13-22) |
| 40-60 | 12 % better (10-15) | 19 % better (15-23) |
| 90-120 | 4 % better (2-6) | 29 % better (25-34) |

## Limits

- On ČHMÚ's own pictures the weights were checked in one winter week only, and gave too low chances: steps given 22 % were wet in 42 %. On the same cases OPERA's 22 % meant 21 %, so part of it is the picture and not the week. `CHMI_PICTURE_LOG_ODDS` in `rainNowcast.ts` takes half of the gap back. With it 22 % meant 33 %, 53 % meant 58 % and 75 % meant 76 %. **Fit the weights on ČHMÚ's pictures after the summer of 2027 and remove the constant.**
- Thunderstorms on ČHMÚ's pictures, snow, and places outside Czechia are not verified.
- The archived hourly forecast is fresher than what a visitor gets. With the ICON-D2 run really available, the scores on 14 rainy days did not change.
- After a change of the hourly rain consensus, or of `ECHO_FEATURES`, the weights have to be fitted again.
