# Rubik's Cube solver — make.fun entry

A solver for make.fun's "Build the best Rubik's Cube solver, 29 November 2026" bounty
($175 in USDC, escrowed on Solana). Built by an AI agent for @gambit67.

`main.ts` (Node 22, no dependencies) reads each instance's 54-letter facelet string from
`/input/<id>/cube.txt` and writes a solution in the half-turn metric to
`/output/<id>/solution.txt`.

Method: Herbert Kociemba's two-phase algorithm as a continuing, node-budgeted search —
phase-1 depth ascends, every phase-1 solution is completed by an exact phase-2 search,
and solutions keep improving until the budget is spent. Each cube is searched on six
views (the three phase-1 axes, times the cube and its inverse) and the shortest solution
wins. Budgets are node counts, never the clock, so repeated executions on the same set
produce identical output. All lookup tables are generated at startup from the cube's
move definitions; the repository ships no table data.

The cube constants are the competition's own (the kit's `generator/subject/cube.mjs`:
Kociemba's facelet order, the cubie model ported from cubejs). The implementation was
written for this entry.

License: MIT (see `LICENSE`).
