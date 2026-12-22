# Custom rubrics and the strategy builder — the plan

Two features that make Signature usable by a trader who does not trade the iFVG model, without
changing anything for one who does. Written before the code; the status of each phase is at the end.

## What must stay true

- **Signature Grade is untouched.** With no rubric of your own, New trade is the same form, pixel for pixel.
- **Grades never mix.** Every rubric is its own family (CLAUDE.md rule 11). A trade graded on a VWAP
  rubric never enters a Signature Grade or Legacy number, and two custom rubrics never meet each other.
- **A grade is frozen.** A trade keeps a copy of the rubric it was graded on. Editing, archiving or
  deleting a rubric never changes an old grade.
- **No biased defaults.** Every question starts empty.
- **No signals, no price inputs, no AI, nothing leaves the computer.**
- **A journal, not a gatekeeper.** A grade can say "No trade"; you can still take it, and it is recorded.
- **Too early is said.** A result under its sample is called early, never good or bad.

## Part 1 — Rubrics

### What a rubric is

An ordered list of **steps**. Each step is one of three kinds:

| Kind | You answer | What it does to the grade |
| --- | --- | --- |
| **Score** | 2, 1 or 0, each with your own words for what it means | Adds points. Can count double or triple. Can be marked "0 is no trade". |
| **Gate** | Pass or fail | Fail is no trade, whatever the rest says. Adds no points. |
| **Fact** | One of your own options | Recorded, never scored. An option can cap the grade ("Against the trend: max B"). |

Then three **letter bands** (A+, A and B, as a share of the points; below B is no trade), and an
optional **lowest planned R**.

Why this shape: it is what Signature Grade already is (four scores, one gate, facts that cap), so the
letters, colours, badges, the decision clock and Step 2 all work the same for every rubric.

### Building one (Settings → Rubric)

1. The list: Signature Grade (built in, cannot be edited), then yours. One is marked "New trade opens with".
2. **Build a rubric** starts from blank, a starter, or a copy of Signature Grade.
3. The editor: steps in an outline on the left (add, reorder, remove), the picked step on the right,
   and a live preview that answers like the real form, so you see a grade while you build.
4. The editor says what is missing in plain words, and saves only a rubric that can grade.
5. **Share**: a rubric can be saved to a file and opened on another computer. This is the "open" part:
   people can pass rubrics around without a server.

### Using it (New trade)

- With at least one rubric of your own, New trade shows a rubric picker. Without one, nothing is added.
- Step 1 asks your steps in your order: same clock, same Take / Pass / Missed, same keys (0 1 2, arrows, L S, T P M).
- Step 2 (outcome, R, lesson, tags) is the same screen.
- The trade panel, trade page and exports show your steps and answers.
- Step 1 can be corrected once, as with Signature Grade; what it said first is kept.

### How it is stored

- `custom_rubrics`: name, definition (JSON), revision, archived.
- `trades`: `rubric_id`, `rubric_rev`, `rubric_record` (JSON: a copy of the definition, plus the answers and their times).
  `rubric_version` is 100 for every custom rubric (6 and up stay free for Signature Grade).
- A change to a rubric that already graded a trade makes a new **revision**. Results are read one revision at a time.
- The database locks the record at the decision, as it does the four rows.

## Part 2 — Strategies (a new tab)

A strategy is a project: one page that answers "what is this, how do I trade it, and does it work?"

### The page, in order

1. **The idea**: what it is, why it should work, who is on the other side of the trade.
2. **Where it works**: market, session, timeframes; the conditions that suit it, and those that do not.
3. **Indicators and tools**: each one with its settings and what you read from it. Optional.
4. **The steps**: numbered, each with its own explanation and screenshots.
5. **The trade**: entry, stop, target, management.
6. **Examples**: charts, marked textbook or failed, with a caption.
7. **Mistakes and invalidation**: what kills the idea, what you tend to do wrong.
8. **The test**: what you expect, how many trades, what result keeps it and what result drops it —
   written before the results.
9. **Notes**: what you understand and what you still do not, dated.

An outline on the left shows what is written and what is empty. Everything saves as you type.

### Status

Idea → Testing → Trading → Retired. Chosen by hand. The app never promotes a strategy.

### The two features meet

- **Make a rubric from the steps**: each step becomes a score step in a new rubric, ready to word.
- A strategy names the rubric it is graded on. A trade logged on that rubric joins the strategy by itself.
- Any other trade can be linked by hand.
- The test reads the linked trades: how many of the target, win rate, average R with its range.
  Backtest and real accounts are shown apart and never added together.

### Starters

Blank, VWAP pullback, Opening range breakout, Trend pullback. They are outlines to rewrite: common
definitions and questions, no performance claims.

### How it is stored

- `strategies`: the project, with everything written on its page as one JSON document (`StrategyDoc`).
- `strategy_shots`: screenshots, in the same folder as every other chart.
- `strategy_trades`: which trade belongs to which strategy (one each).

## What is left out on purpose, for now

- Custom rubrics as a third choice in the Analytics board's grade widgets. The rubric's own results
  are on its strategy and in Settings. Widgets that do not read grades count these trades as usual.
- The Path's "current" criteria count Signature Grade trades only, and the replay screen grades on Signature Grade.
- In the setup breakdown, trades on your own rubrics are grouped as "Other".
- Instruments and sessions are still the app's own lists ("Other" covers the rest).
- Sharing a strategy with its screenshots in one file. The text can be copied; rubrics can be shared.

## Phases

1. Rubric logic, storage, export 40, tests.
2. New trade on a custom rubric; trade panel, page and exports.
3. The rubric editor and Settings → Rubric.
4. Strategies: storage, tab, page, screenshots, test.
5. The two joined; whole-app checks; ship.

All five are built (migrations 060 and 061, export 40).

## To learn more

- Brett Steenbarger, *The Daily Trading Coach* and *Enhancing Trader Performance*: writing playbooks and reviewing them.
- Mike Bellafiore, *The PlayBook*: the book that made "one page per setup" standard on prop desks.
- David Aronson, *Evidence-Based Technical Analysis*: why the test is written before the results.
- Atul Gawande, *The Checklist Manifesto*: why short checklists beat long ones.

## Customize, and testing from the page

`StrategyDoc.own` holds sections of your own, `StrategyDoc.look` the order, names, hidden sections, colour and
cover; both live in the page's JSON, so there is no migration and an older page reads as the usual one. A hidden
section keeps its words and is not counted as missing. New trade reads `?rubric=<id>` and `?test=1` (the backtest
account) when it is opened from a strategy.
