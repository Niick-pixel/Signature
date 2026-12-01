/**
 * Shapes to start a page from.
 *
 * A blank page is why journals stop getting written. These are prompts, not
 * forms — every one of them is editable to nothing, and the point is only to
 * get past the first sentence.
 */
export interface Template {
  key: string;
  /** Where it sits in the picker. */
  group: 'Every day' | 'After a trade' | 'Looking back' | 'Building the edge' | 'The mind';
  label: string;
  hint: string;
  title: (day: string) => string;
  body: string;
}

const heading = (text: string) => `<h3>${text}</h3><p><br></p>`;

export const TEMPLATES: Template[] = [
  {
    key: 'blank',
    group: 'Every day',
    label: 'Blank page',
    hint: 'Nothing on it. Sometimes that is the right shape.',
    title: () => '',
    body: '',
  },
  {
    key: 'session',
    group: 'Every day',
    label: 'Session recap',
    hint: 'What the market did, what you did, and whether those were the same thing.',
    title: (day) => `Session — ${day}`,
    body: heading('What the market did')
      + heading('What I did')
      + heading('What I would repeat'),
  },
  {
    key: 'week',
    group: 'Looking back',
    label: 'Week in review',
    hint: 'The one you write on a Sunday and read on a Wednesday.',
    title: (day) => `Week ending ${day}`,
    body: heading('The number')
      + heading('What actually drove it')
      + heading('One thing to change')
      + heading('One thing to leave alone'),
  },
  {
    key: 'debrief',
    group: 'After a trade',
    label: 'Post-loss debrief',
    hint: 'Written after the loss, before the next trade.',
    title: (day) => `Debrief — ${day}`,
    body: heading('What happened, plainly')
      + heading('Where the decision actually went wrong')
      + heading('What I felt at the time')
      + heading('What would have stopped me'),
  },
  {
    key: 'idea',
    group: 'Building the edge',
    label: 'New idea',
    hint: 'Before it becomes a rule, and before you risk anything on it.',
    title: () => 'Idea — ',
    body: heading('The observation')
      + heading('Why it might work')
      + heading('How I would know it does not')
      + heading('What I need to see before risking anything'),
  },
  {
    key: 'premarket',
    group: 'Every day',
    label: 'Pre-market notes',
    hint: 'Before the open: the story the chart is telling, in your own words.',
    title: (day) => `Pre-market — ${day}`,
    body: heading('The higher-timeframe story')
      + heading('Where liquidity is resting')
      + heading('What would make me sit on my hands')
      + heading('My one job today'),
  },
  {
    key: 'nosession',
    group: 'Every day',
    label: 'Day I did not trade',
    hint: 'Sitting out is a decision too. Write down why it was the right one, or not.',
    title: (day) => `No trade — ${day}`,
    body: heading('Why I stayed out')
      + heading('What the market did without me')
      + heading('Would my setup have triggered?'),
  },
  {
    key: 'bigwin',
    group: 'After a trade',
    label: 'After a big win',
    hint: 'The page that keeps one good day from becoming three careless ones.',
    title: (day) => `Big win — ${day}`,
    body: heading('Was it the plan, or was it luck?')
      + heading('What I did that I want to repeat')
      + heading('What I am tempted to do next, and should not'),
  },
  {
    key: 'rulebreak',
    group: 'After a trade',
    label: 'Rule I broke',
    hint: 'Name it, find the moment it happened, and what was going on just before.',
    title: (day) => `Rule broken — ${day}`,
    body: heading('The rule')
      + heading('The exact moment I broke it')
      + heading('What I was feeling or telling myself')
      + heading('What I will do the next time I feel that'),
  },
  {
    key: 'missed',
    group: 'After a trade',
    label: 'A trade I missed',
    hint: 'The A+ setup you watched go without you — hesitation has a cause.',
    title: (day) => `Missed — ${day}`,
    body: heading('The setup, and where it triggered')
      + heading('Why I did not take it')
      + heading('Was the hesitation information, or fear?'),
  },
  {
    key: 'month',
    group: 'Looking back',
    label: 'Month in review',
    hint: 'Numbers first, then the one or two habits behind them.',
    title: (day) => `Month ending ${day}`,
    body: heading('The month in numbers')
      + heading('Best trade, and why')
      + heading('Worst trade, and why')
      + heading('The habit that moved the numbers most')
      + heading('Next month, one focus'),
  },
  {
    key: 'sunday',
    group: 'Looking back',
    label: 'Sunday prep for the week',
    hint: 'The week ahead: calendar, levels, and the one thing to practise.',
    title: (day) => `Week ahead — ${day}`,
    body: heading('Red-folder news this week')
      + heading('Weekly levels and the draw')
      + heading('What I am practising this week')
      + heading('What a good week looks like, without P&L'),
  },
  {
    key: 'prop',
    group: 'Looking back',
    label: 'Evaluation check-in',
    hint: 'Where the eval stands against its rules, and whether the pace is safe.',
    title: (day) => `Eval check-in — ${day}`,
    body: heading('Balance, target and room to the floor')
      + heading('Am I trading the plan, or the target?')
      + heading('The pace for the days left'),
  },
  {
    key: 'study',
    group: 'Building the edge',
    label: 'Backtest study notes',
    hint: 'What a block of replay days showed, written while it is fresh.',
    title: (day) => `Backtest notes — ${day}`,
    body: heading('Days replayed and the sample')
      + heading('What held up')
      + heading('What did not')
      + heading('One change to test next'),
  },
  {
    key: 'setup',
    group: 'Building the edge',
    label: 'Setup anatomy',
    hint: 'One setup taken apart: the conditions, the trigger, the failure modes.',
    title: () => 'Setup — ',
    body: heading('The conditions that must be true')
      + heading('The trigger')
      + heading('Where it fails, and what that looks like early')
      + heading('An A+ example, and a C example'),
  },
  {
    key: 'lesson',
    group: 'Building the edge',
    label: 'From a book or video',
    hint: 'What someone else taught you, and how it changes one thing you do.',
    title: () => 'Notes — ',
    body: heading('Source')
      + heading('The idea in one sentence')
      + heading('Where it agrees or clashes with my rules')
      + heading('One thing I will try'),
  },
  {
    key: 'mind',
    group: 'The mind',
    label: 'Mindset check',
    hint: 'Sleep, stress, focus: the state you are trading in, before it trades for you.',
    title: (day) => `Mindset — ${day}`,
    body: heading('How I slept, how I feel')
      + heading('What is on my mind outside trading')
      + heading('Should I size down today?'),
  },
  {
    key: 'tilt',
    group: 'The mind',
    label: 'Tilt log',
    hint: 'When it gets hot: what set it off, and what you did with it.',
    title: (day) => `Tilt — ${day}`,
    body: heading('The trigger')
      + heading('What I wanted to do')
      + heading('What I actually did')
      + heading('The circuit-breaker for next time'),
  },
  {
    key: 'wins',
    group: 'The mind',
    label: 'What went right',
    hint: 'Process wins, not money: the stop you respected, the trade you skipped.',
    title: (day) => `Process wins — ${day}`,
    body: heading('Three things I did well')
      + heading('The rule that saved me')
      + heading('Why it matters for the long run'),
  },
];
