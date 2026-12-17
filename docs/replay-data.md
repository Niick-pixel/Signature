# Replay data

The bars behind the Replay: 1-minute candles of Dukascopy's **US Tech 100 CFD** (`usatechidxusd`), bid side,
no volume, no spread. Close to NQ, **not** NQ futures — every screen that draws them says so.

## Getting them (rule 10: Signature downloads nothing)

The trader runs the script from the source folder:

```
npm run fetch-bars -- --year 2025 --data "<journal folder>"
```

`--data` pointing at the journal folder puts the bars straight where the app reads them. Any other folder
works too: Settings → Replay data → **Import a folder…** copies it in. Dukascopy answers too many requests
with HTTP 429; the script waits (60 s, 2 min, 5 min) and stops cleanly, and a re-run continues where it
stopped. The spike measured about 16 KB downloaded and 75 KB stored per day.

### Get bars (Settings → Replay data)

The same script, without typing. Three numbered parts:

1. **What to fetch**: one-click ranges (last week, 30 days, 3 and 6 months, this year, each of the last
   four years) or Custom from/to. The plan under them (`GET /api/market-bars/fetch?from&to`) counts the
   market days, the ones already here (day files plus the manifest's fetched and empty days), what is left,
   and the download, disk and time it should take (`lib/bars/fetchPlan.ts`, pure and tested).
2. **Where fetch-bars lives**: the source folder, found automatically when the app runs from a clone,
   or chosen once and remembered in `bars/fetch-source.json` beside the bars. It must hold
   `scripts/fetch-bars.mjs` and an installed `dukascopy-node` (`db/barsFetch.ts`).
3. **Run it**: **Open PowerShell and fetch** (Terminal on a Mac) writes `bars/fetch-bars.ps1` and opens it
   in a new, visible window the trader can watch and close; the panel re-reads the folder every 20 s until
   the range is complete. **Copy command** and **Save as .cmd** do the same by hand.

Still rule 10: Signature never makes the request. It opens the trader's own terminal on the trader's own
copy of the script. The command calls `node scripts/fetch-bars.mjs` directly rather than
`npm run fetch-bars --`, because Windows PowerShell drops the `--` when it runs npm's `.ps1` shim.

## On disk

`<journal>/bars/usatechidxusd/m1/YYYY/YYYY-MM-DD.csv` — one UTC day per file, header `t,o,h,l,c`, `t` the
minute's start in UTC ms. `manifest.json` beside it records the source, the label and the holidays (days
the fetch found empty). `index.json` caches each file's counts for the Settings summary (keyed by size and
modification time; safe to delete).

The files are **never rewritten** by the app. They are market data, not the journal: not in `journal.db`,
the daily backups, the second-folder zip or the export, and they can always be fetched again. The files
need no migration; the Replay sessions played on them do (below).

## Reading them (`lib/bars/bars.ts`, pure and tested)

- **Padding.** Dukascopy fills shut hours (the daily pause, after the Friday close, Sunday before the
  open) with flat bars carrying the last close forward. Runs of 5 or more flat bars (open = high = low =
  close) at the carried price are left out when read. No clock rules, so daylight saving (the close moves
  from 21:15 to 20:15 UTC), early closes and holidays need no special cases. A single quiet minute stays.
- **Trading day.** As futures count it: 18:00 New York the evening before to 17:00 New York. Monday's
  starts on Sunday evening, so it needs Sunday's file.
- **Timeframes.** 1m, 5m, 15m, 1H on the clock; **4H anchored to 18:00 New York** (18, 22, 02, 06, 10,
  14), in winter and summer. A candle the market shut part-way through stays short, never filled.
- **Time shown.** On the trader's clock (`lib/traderZone.ts`): the chart gets bars shifted onto it and is
  told UTC.

## Drawing them

`components/bars/BarsChart.tsx` (KLineChart). Used only by the new Replay screens and the Settings preview;
the trade page's own chart (`TradeChart`) is untouched.

## The Replay (`/replay`)

Blind sessions on these bars. Opened from Settings → Replay data → **Open the Replay** (shown once there
are more than ten trading days) or at `/replay`, and it is the last tab (key 8).

1. **Start.** A trading day not played before is picked at random from those with ten trading days
   behind it. The session is numbered ("Session #12"); its date is stored but never sent to the screen
   until it ends. Playback starts at 07:00 New York with the ten days drawn behind it.
2. **Plan first, in the existing replay plan builder** (Scenario A/B: 4H, 1H, taken, news, open, draw,
   then each scenario's zone, target and kill switch), in its **blind mode**: no date field, no date
   anywhere. Lock & play locks it as a normal replay day (`replay_days`) dated with the session's day on
   the server, so the Replay's trades join the existing Replay-plan stats. As anywhere, an open replay
   day must be closed first. Play is locked until the plan is.
3. **Play.** 1×, 2×, 5×, 10×, 30× minutes per second, +1m, Next candle. Never backwards. Keys: Space,
   →, **D**. The Replay listens in the capture phase, so its D decides instead of the app-wide D (Day).
   Drawings: line, box, FVG box; right-click removes one; they are saved with the session.
4. **Decide (D).** The clock (Settings → decision seconds, 40 by default) and Step 1 as the trade form
   asks it: direction, the four rows, the singular gap, the scenario (the plan's A/B cards above it, as
   Step 1 shows a replay day's; A, B or Unplanned picked every time, nothing pre-picked; a no-bias plan
   caps both at B), leg, HTF origin, target, planned R. Take (with the override
   prompt when the grade asks for one), Pass with reasons, or "Not a setup" while nothing is answered.
   At zero the decision is logged as **missed**.
5. **Order with clicks.** "Market at close" or "Limit at click", nothing pre-picked. Clicks set the
   entry (limit only), stop and target, rounded to 0.25; the order is checked (stop and target on the
   right sides) and its R shown. No typed prices (rule 2): the clicked prices go into the existing
   `entry_price`, `stop_loss`, `take_profit` columns.
6. **Fills** (`lib/bars/sim.ts`, pure and tested): no spread; stop first when one candle reaches both;
   a gap through the stop fills at the open; the target fills at the target, never better. A market
   order enters at the last close and is judged from the next candle. A limit fills at its price, can
   be stopped on the fill candle but not reach its target there, and is cancelled if the target trades
   first. An open position at the end of the session closes at the last close (Time).
7. **End.** The date appears. Each decision was logged **when it was made**, as a backtest like any
   other (account Backtest, reason "Backtest replay", NAS100, dated on the day played), so the calendar,
   Home and Stats treat it exactly as before. Step 2 opens the existing form with the R and the exit the
   bars gave; outcome and lesson are written there. Step 2 waits until the end because it shows the date.
   The plan's day is then closed with the existing "what played out?" step; the next session waits for it.

### Stored (migration 057, rollback in `db/rollback/`)

- `bar_sessions`: id, number, day, plan, cursor, tf, drawings, replay_day_id (the locked plan), ended_at, created_at.
- Trades taken in a session carry the existing `replay_day_id` and `plan_scenario`.
- On `trades`, new columns only: `bar_session_id`, `entry_type`, `bar_mfe_points`, `bar_mae_points`,
  `bar_mfe_r`, `bar_mae_r`, `bar_reached_1r`, `bar_max_r`, `bar_measure` (`replay` exact, `approx`
  measured afterwards on the CFD). They never feed `mfe_r` / `mae_r` / `reached_1r`, the execution checks
  or the Flaw Deck.
- Export **version 37**: `bar_sessions` and `bar_fills` (each replayed trade's columns by id). Restore
  is idempotent and never writes over replay columns a trade already has. The bar files themselves stay
  out of the export.

## On the trade page (new sections, below everything that was there)

`components/trade-bars/TradeBarsSection.tsx`, mounted after `TradeView` on `/trade/[id]`. Nothing above it
moves or changes; with no Replay data imported at all it doesn't render.

- **MFE / MAE on the bars.** A replayed trade shows its exact numbers (filled on these bars). Any other NQ,
  MNQ or NAS100 trade with an entry, a stop and entry/exit times can be **measured from the bars**: the CFD
  is moved onto the trade's prices (its entry less the CFD's close in the entry minute) and read from the
  entry to the exit, stop first; stored as `approx` and labelled approximate. It never writes over an
  exact one, and it never touches `mfe_r` / `mae_r` / `reached_1r`, the execution checks or the Flaw Deck.
- **On the bars** (collapsed): three hours before the entry to two after the exit, 1m or 5m, with the
  entry, stop and target drawn from the entry candle and the exit marked. KLineChart; `TradeChart` stays
  as it is.

## Cold Read (Study → Cold Read)

A past decision, read again without knowing how it went. Logic in `lib/coldRead.ts` (pure, tested); the database side in `db/coldRead.ts`; table `cold_reads` (migration 058, rollback in `db/rollback/`).

- **Items.** (a) Replay trades from an ended session, the chart frozen at the decision candle; (b) screenshot trades with an entry line marked on the trade page ("Entry candle"), everything right of the line masked. The home card counts the screenshots that could join once their line is marked.
- **The read.** A random item, no date or account, the 40 s clock (the decision-clock setting). Grade the four Rubric v2 rows, then Take (with a target) or Pass. The clock is measured on the server from when the item was dealt; an answer more than 3 s past the limit is stored as a timeout.
- **The reveal.** The date, what happened (a replayed trade's result comes from the bars once they closed it, Step 2 written or not; any other trade once Settled), my call, and the four rows cold beside the rows logged, with the letter from the rows on each side. Trades graded before Rubric v2 are shown but never compared (rule 11).
- **Stats, each with its n.** Median decision time (timeouts excluded), cold vs logged letter agreement (v2 trades only), skipped winners (a winner passed or left to the clock), taken losers.
- **No repeats.** An item isn't dealt again for 30 days.
- Export **version 38**: `cold_reads`. Restore adds the reads it does not already have (by id).
