import {test, expect} from 'bun:test';
import {findNearestHole, getAllBoardHoles, getBoardWidth} from './geometry';

for (const board of ['400','830'] as const) {
  test('spatial snap agrees with brute force including exact ties on ' + board, () => {
    const holes = getAllBoardHoles(board);
    // Cover each row, rail split, trench and outside edges at and around midpoints.
    for (let x = -12; x <= getBoardWidth(board) + 12; x += 4.5) {
      for (const y of [-5,38,47,56,77,98,107,161,170,196.999,197,197.001,224,296,317,338,347,356,390]) {
        for (const radius of [13, 100]) {
          let limit = radius**2;
          let expected;
          for (const hole of holes) {
            const d = (hole.x-x)**2 + (hole.y-y)**2;
            if (d <= limit) { expected = hole; limit = d; }
          }
          expect(findNearestHole(x,y,board,radius)).toBe(expected ?? null);
        }
      }
    }
  });
}
