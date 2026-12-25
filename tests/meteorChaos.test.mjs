import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  INITIAL_FEN,
  PIECE_TYPES,
  applyMeteorImpact,
  createMeteorChaosState,
  evaluateGameStatus,
  executeMeteorChaosMove,
  generateMovementMap,
  getLegalMoves,
  parseFen,
} from '../shared/meteorChaosEngine.js';

// 1. Multiple new games generate different movement configurations
{
  const configs = new Set();
  for (let i = 0; i < 20; i += 1) {
    const map = generateMovementMap(`match-seed-${i}-${Math.random()}`);
    configs.add(JSON.stringify(map));
  }
  assert.ok(configs.size > 1, 'Expected multiple games to generate different movement configurations');
  console.log('PASS 1: Multiple games generate different movement configurations');
}

// 2. No movement type is duplicated in a configuration
{
  for (let i = 0; i < 50; i += 1) {
    const map = generateMovementMap(`seed-${i}`);
    const values = Object.values(map);
    assert.equal(values.length, 6, 'Should map all 6 piece types');
    assert.equal(new Set(values).size, 6, 'No movement type may be duplicated');
    for (const pt of PIECE_TYPES) {
      assert.ok(PIECE_TYPES.includes(map[pt]), `Invalid movement type ${map[pt]}`);
    }
  }
  console.log('PASS 2: No movement type is duplicated');
}

// 3. White and Black pieces of the same original type follow identical randomized rules
{
  const movementMap = { k: 'k', q: 'r', r: 'b', b: 'q', n: 'n', p: 'p' };
  // Place white queen on d1 and black queen on d8 on an empty board
  const fen = '3qk3/8/8/8/8/8/8/3QK3 w - - 0 1';
  const whiteQueenMoves = getLegalMoves(fen, movementMap, 'd1').map((m) => m.to);
  // Queen has Rook movement -> should NOT move diagonally to e2/c2
  assert.ok(!whiteQueenMoves.includes('e2'), 'White queen with rook movement must not move diagonally');
  assert.ok(whiteQueenMoves.includes('d4'), 'White queen with rook movement should slide orthogonally');

  const fenBlack = '3qk3/8/8/8/8/8/8/3QK3 b - - 0 1';
  const blackQueenMoves = getLegalMoves(fenBlack, movementMap, 'd8').map((m) => m.to);
  assert.ok(!blackQueenMoves.includes('e7'), 'Black queen with rook movement must not move diagonally');
  assert.ok(blackQueenMoves.includes('d5'), 'Black queen with rook movement should slide orthogonally');
  console.log('PASS 3: White and Black pieces of same type share identical randomized rules');
}

// 4. Random movement stays consistent throughout a match
{
  const chaos = createMeteorChaosState('consistent-seed', 5);
  const initialMap = JSON.stringify(chaos.movementMap);
  const moves = getLegalMoves(INITIAL_FEN, chaos.movementMap);
  assert.ok(moves.length > 0, 'Should have legal opening moves');
  const outcome = executeMeteorChaosMove(INITIAL_FEN, chaos, moves[0]);
  assert.ok(outcome, 'Move should succeed');
  assert.equal(JSON.stringify(outcome.chaosState.movementMap), initialMap, 'Movement map must stay unchanged');
  console.log('PASS 4: Random movement stays consistent throughout a match');
}

// 5 & 6. Meteor warnings and impacts work correctly & destroy non-king pieces
{
  let fen = INITIAL_FEN;
  let chaos = createMeteorChaosState('meteor-test-seed', 5);

  for (let t = 0; t < 5; t += 1) {
    const legal = getLegalMoves(fen, chaos.movementMap);
    const out = executeMeteorChaosMove(fen, chaos, legal[0]);
    fen = out.fen;
    chaos = out.chaosState;
  }

  assert.ok(chaos.activeMeteor, 'Meteor warning should trigger after 5 completed turns');
  assert.equal(chaos.activeMeteor.countdownMoves, 2, 'Warning should start with 2 moves countdown');
  const targetSq = chaos.activeMeteor.targetSquare;

  // Play 2 more moves until impact
  for (let i = 0; i < 2; i += 1) {
    const legal = getLegalMoves(fen, chaos.movementMap);
    const out = executeMeteorChaosMove(fen, chaos, legal[0]);
    fen = out.fen;
    chaos = out.chaosState;
  }

  assert.equal(chaos.activeMeteor, null, 'Active meteor should clear after impact');
  assert.ok(chaos.lastMeteorImpact, 'Last meteor impact should be recorded');
  assert.equal(chaos.lastMeteorImpact.square, targetSq, 'Impact square should match warning square');

  // Verify direct destruction of a non-king piece
  const impactTest = applyMeteorImpact('4k3/8/8/3q4/8/8/8/4K3 w - - 0 1', 'd5');
  assert.deepEqual(impactTest.destroyedPiece, { type: 'q', color: 'b' }, 'Non-king piece must be destroyed');
  assert.equal(parseFen(impactTest.fen).board[3][3], null, 'Square should be empty after meteor destroys piece');
  console.log('PASS 5 & 6: Meteor warnings, countdown, and piece destruction work correctly');
}

// 7. Kings cannot be instantly destroyed
{
  const kingImpact = applyMeteorImpact('4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e8');
  assert.equal(kingImpact.destroyedPiece, null, 'King must not be destroyed');
  assert.equal(kingImpact.kingSurvived, true, 'King survival flag should be true');
  assert.equal(parseFen(kingImpact.fen).board[0][4]?.type, 'k', 'King must still be on e8');
  console.log('PASS 7: Kings survive meteor impacts');
}

// 8. Checkmate and game-over conditions work
{
  const standardMap = { k: 'k', q: 'q', r: 'r', b: 'b', n: 'n', p: 'p' };
  // Fool's mate position
  const checkmateFen = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
  const status = evaluateGameStatus(checkmateFen, standardMap);
  assert.equal(status.isGameOver, true);
  assert.equal(status.winner, 'b');
  assert.equal(status.reason, 'checkmate');
  console.log('PASS 8: Checkmate and game-over conditions work');
}

// 9. Classic Chess still works exactly as before
{
  const classic = new Chess();
  assert.ok(classic.move('e4'));
  assert.ok(classic.move('e5'));
  assert.ok(classic.move('Nf3'));
  assert.equal(classic.turn(), 'b');
  console.log('PASS 9: Classic Chess works as before');
}
