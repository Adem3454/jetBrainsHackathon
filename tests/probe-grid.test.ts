import { describe, expect, it } from 'vitest';
import {
  analyzeChampionRepetition,
  analyzeLoserNextSide,
  extractDraftSequence,
  parseCsv,
  summarizeGames,
} from '../scripts/probe-grid.mjs';

describe('GRID probe helpers', () => {
  it('parses quoted CSV fields, escaped quotes, and embedded newlines', () => {
    expect(parseCsv('title,name,note\r\nlol,"Team, A","said ""go""\nnow"\r\n')).toEqual([
      { title: 'lol', name: 'Team, A', note: 'said "go"\nnow' },
    ]);
  });

  it('summarizes game totals, unique series, false flags, and numeric patch bounds', () => {
    const summary = summarizeGames([
      { title: 'lol', series_id: 'a', patch: '15.10', finished: 'true', session_valid: 'true' },
      { title: 'lol', series_id: 'a', patch: '15.2', finished: 'false', session_valid: 'false' },
      { title: 'val', series_id: 'b', patch: '10.4', finished: 'true', session_valid: 'true' },
    ]);

    expect(summary.games).toBe(3);
    expect(summary.series).toBe(2);
    expect(summary.patchRange).toEqual({ min: '10.4', max: '15.10' });
    expect(summary.finishedFalse).toBe(1);
    expect(summary.sessionValidFalse).toBe(1);
    expect(summary.byTitle.lol.series).toBe(1);
  });

  it('extracts ordered side/action steps without including champion names', () => {
    expect(extractDraftSequence({
      teams: [{ id: 't1', side: 'BLUE' }, { id: 't2', side: 'RED' }],
      draftActions: [
        { teamId: 't1', action: 'team-picked-character', character: 'not included' },
        { team: { id: 't2' }, action: 'banned' },
      ],
    })).toEqual([['blue', 'pick'], ['red', 'ban']]);
  });

  it('classifies repeated champions across games and excludes missing rosters', () => {
    const games = [
      { title: 'lol', series_id: 'repeat', session: '1', game_id: 'g1', game_number: '1', finished: 'true', session_valid: 'true' },
      { title: 'lol', series_id: 'repeat', session: '1', game_id: 'g2', game_number: '2', finished: 'true', session_valid: 'true' },
      { title: 'lol', series_id: 'clean', session: '1', game_id: 'g3', game_number: '1', finished: 'true', session_valid: 'true' },
      { title: 'lol', series_id: 'clean', session: '1', game_id: 'g4', game_number: '2', finished: 'true', session_valid: 'true' },
      { title: 'lol', series_id: 'missing', session: '1', game_id: 'g5', game_number: '1', finished: 'true', session_valid: 'true' },
      { title: 'lol', series_id: 'missing', session: '1', game_id: 'g6', game_number: '2', finished: 'true', session_valid: 'true' },
      { title: 'lol', series_id: 'invalid', session: '1', game_id: 'g7', game_number: '1', finished: 'true', session_valid: 'false' },
      { title: 'lol', series_id: 'invalid', session: '1', game_id: 'g8', game_number: '2', finished: 'true', session_valid: 'false' },
      { title: 'lol', series_id: 'unfinished', session: '1', game_id: 'g9', game_number: '1', finished: 'false', session_valid: 'true' },
      { title: 'lol', series_id: 'unfinished', session: '1', game_id: 'g10', game_number: '2', finished: 'false', session_valid: 'true' },
    ];
    const rosters = [
      { title: 'lol', series_id: 'repeat', session: '1', game_id: 'g1', character_id: 'a' },
      { title: 'lol', series_id: 'repeat', session: '1', game_id: 'g2', character_id: 'a' },
      { title: 'lol', series_id: 'clean', session: '1', game_id: 'g3', character_id: 'b' },
      { title: 'lol', series_id: 'clean', session: '1', game_id: 'g4', character_id: 'c' },
      { title: 'lol', series_id: 'missing', session: '1', game_id: 'g5', character_id: 'd' },
    ];

    expect(analyzeChampionRepetition(games, rosters)).toMatchObject({
      candidateSeries: 3,
      eligibleSeries: 2,
      repeatedChampionSeries: 1,
      neverRepeatedSeries: 1,
      excludedInsufficientRosters: 1,
    });
  });

  it('uses the loser team identity to count its side in the next consecutive game', () => {
    const games = [
      {
        title: 'lol', series_id: 's', session: '1', game_id: 'g1', game_number: '1',
        finished: 'true', session_valid: 'true', winner_team_id: 'A', team1_id: 'A', team2_id: 'B',
      },
      {
        title: 'lol', series_id: 's', session: '1', game_id: 'g2', game_number: '2',
        finished: 'true', session_valid: 'true', team1_id: 'B', team1_side: 'blue', team2_id: 'A', team2_side: 'red',
      },
    ];

    expect(analyzeLoserNextSide(games)).toMatchObject({ blue: 1, red: 0 });
  });
});