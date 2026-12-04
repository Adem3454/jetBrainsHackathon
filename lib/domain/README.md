# Draft domain engine

`createSeries` starts game 1; `applyAction` advances the configured sequence and
returns a new state. `getAvailableChampions` lists legal choices for the next
step, and `recordGameResult` records a completed draft and starts the next game
until a team wins a majority. All operations are synchronous and pure.

The default rules are hard Fearless in a best-of-five, with A on blue in game 1,
the standard 20-step sequence, and the previous game's loser on blue next.
Only picks lock: hard locks both teams; soft locks only the picking team, even
when sides change. Off and best-of-one never lock. Bans do not carry over, and
each champion may be used only once per game. Every action must be in the pool.
The caller can provide a different sequence, side policy, or next-game sides.

## Assumptions

- A ban is rejected by default only when a champion is locked for both teams;
  enabling `allowBanLockedChampions` permits such bans. Picks remain rejected
  for the acting team when that team has the champion locked.
- In soft mode, champions locked for one team can be banned because the other
  team could still pick them. Without a team argument, `getLockedChampions`
  returns the union of both teams' locks. Returned locks reflect previous
  games, not the current game's picks, including after the series ends.
- Game 1 always starts with A on blue. The default loser-gets-blue policy may
  preserve sides rather than swap them; explicit next sides take precedence.
  The caller supplies valid opposite sides and a pure side policy.
- Duplicate pool entries are collapsed in their original order. Rules, pool,
  winners, and side assignments are assumed valid; there is no separate
  configuration-validation error. A pool can be too small to finish a draft.
- A finished series takes precedence over all action/result errors; otherwise
  a finished draft takes precedence over champion validation. Champion errors
  are checked in pool, already-used, then locked order. No champions are
  available when the draft or series is complete.
- All games are played until a team reaches a majority, even if a custom draft
  sequence has no steps. A game's result is required before starting the next.