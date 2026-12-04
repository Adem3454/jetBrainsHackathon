import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createInitialSeriesState, useDraftStore } from '../store/useDraftStore.ts';

const champion = (id) => ({ id, name: id });

function resetStore() {
  useDraftStore.setState(createInitialSeriesState());
}

beforeEach(resetStore);

test('initializes five independent games', () => {
  const { games } = useDraftStore.getState();
  assert.equal(games.length, 5);
  assert.notStrictEqual(games[0], games[1]);
  assert.notStrictEqual(games[0].picks.team1, games[1].picks.team1);
  assert.deepEqual(games[0].sideAssignment, { blue: 'team1', red: 'team2' });
});

test('changes active game only for valid game numbers', () => {
  const store = useDraftStore.getState();
  store.setActiveGame(4);
  assert.equal(useDraftStore.getState().activeGame, 4);
  store.setActiveGame(6);
  store.setActiveGame(0);
  assert.equal(useDraftStore.getState().activeGame, 4);
});

test('swaps sides without changing stable team picks or their fearless locks', () => {
  const store = useDraftStore.getState();
  store.setPick('team1', 'TOP', champion('aatrox'), 1);
  store.swapSides(1);
  assert.deepEqual(useDraftStore.getState().games[0].sideAssignment, { blue: 'team2', red: 'team1' });
  assert.equal(useDraftStore.getState().games[0].picks.team1.TOP.id, 'aatrox');
  assert.deepEqual(useDraftStore.getState().getLockedChampionIds('team1', 2), ['aatrox']);
});

test('computes hard locks from both teams and soft locks from the requested team across prior games', () => {
  const store = useDraftStore.getState();
  store.setPick('team1', 'TOP', champion('aatrox'), 1);
  store.setPick('team2', 'JUNGLE', champion('lee-sin'), 1);
  store.setPick('team1', 'MID', champion('ahri'), 2);

  assert.deepEqual(store.getLockedChampionIds('team1', 3), ['aatrox', 'lee-sin', 'ahri']);
  store.setDraftMode('soft');
  assert.deepEqual(useDraftStore.getState().getLockedChampionIds('team1', 3), ['aatrox', 'ahri']);
  assert.deepEqual(useDraftStore.getState().getLockedChampionIds('team2', 3), ['lee-sin']);
});

test('rejects duplicate and locked picks while allowing a slot to be cleared', () => {
  const store = useDraftStore.getState();
  store.setPick('team1', 'TOP', champion('aatrox'), 1);
  store.setPick('team2', 'TOP', champion('aatrox'), 1);
  assert.equal(useDraftStore.getState().games[0].picks.team2.TOP, null);

  store.toggleDraftMode();
  assert.equal(useDraftStore.getState().draftMode, 'soft');
  store.setPick('team2', 'TOP', champion('aatrox'), 2);
  store.setPick('team1', 'MID', champion('aatrox'), 2);
  assert.equal(useDraftStore.getState().games[1].picks.team2.TOP.id, 'aatrox');
  assert.equal(useDraftStore.getState().games[1].picks.team1.MID, null);

  store.setDraftMode('hard');
  assert.equal(useDraftStore.getState().games[1].picks.team2.TOP.id, 'aatrox');
  assert.deepEqual(store.getLockedChampionIds('team2', 2), ['aatrox']);

  store.setDraftMode('soft');
  store.setPick('team2', 'TOP', null, 2);
  assert.equal(useDraftStore.getState().games[1].picks.team2.TOP, null);
});

test('updates and clears bans, and ignores invalid ban slots and game numbers', () => {
  const store = useDraftStore.getState();
  store.setBan('team1', 0, champion('ashe'), 1);
  store.setBan('team1', -1, champion('braum'), 1);
  store.setBan('team1', 5, champion('caitlyn'), 1);
  store.setBan('team1', 1, champion('diana'), 6);
  assert.equal(useDraftStore.getState().games[0].bans.team1[0].id, 'ashe');
  assert.equal(useDraftStore.getState().games[0].bans.team1[1], null);

  store.setBan('team1', 0, null, 1);
  assert.equal(useDraftStore.getState().games[0].bans.team1[0], null);
});

test('updates coach notes on only the selected game', () => {
  const store = useDraftStore.getState();
  store.setCoachNotes('Prioritize mid control.', 3);
  assert.equal(useDraftStore.getState().games[2].coachNotes, 'Prioritize mid control.');
  assert.equal(useDraftStore.getState().games[1].coachNotes, '');
});

test('updates immutably and preserves previous game snapshots', () => {
  const previousGames = useDraftStore.getState().games;
  useDraftStore.getState().setPick('team1', 'TOP', champion('aatrox'), 1);
  const nextGames = useDraftStore.getState().games;

  assert.notStrictEqual(nextGames, previousGames);
  assert.notStrictEqual(nextGames[0], previousGames[0]);
  assert.strictEqual(nextGames[1], previousGames[1]);
  assert.equal(previousGames[0].picks.team1.TOP, null);
});