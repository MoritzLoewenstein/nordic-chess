import assert from "node:assert/strict";
import { test } from "node:test";
import { ChessPosition, type Move, type Promotion } from "../js/chessgame.ts";
import { COLORS, PIECES } from "../js/constants.ts";
import { SquareStr2Square as sq } from "../js/funcs.ts";

function move(notation: string): Move {
	return [sq(notation.slice(0, 2)), sq(notation.slice(2, 4))];
}

function play(position: ChessPosition, moves: string): void {
	for (const notation of moves.split(" ")) position.move(move(notation));
}

function position(fen?: string): ChessPosition {
	const game = new ChessPosition(fen);
	assert.equal(game.error, false);
	return game;
}

test("Fool's mate ends the game and rejects further moves without changing the position", () => {
	const game = position();
	play(game, "f2f3 e7e5 g2g4 d8h4");
	assert.equal(game.isInCheck(), true);
	assert.equal(game.isCheckmate(), true);
	assert.deepEqual(game.result(), { kind: "checkmate", winner: COLORS.BLACK });
	const fen = game.toFen();
	assert.throws(() => play(game, "a2a3"), /Illegal move/);
	assert.equal(game.toFen(), fen);
});

test("a pinned rook cannot expose its king; check can be blocked but not ignored", () => {
	const pin = position("k3r3/8/8/8/8/8/4R3/4K3 w - - 0 1");
	assert.ok(
		!pin.getPossibleSquares(sq("e2")).some(([, to]) => to === sq("d2")),
	);
	assert.throws(() => play(pin, "e2d2"), /Illegal move/);
	play(pin, "e2e8");
	assert.equal(pin.board[sq("e8")], PIECES.whiteRook);

	const check = position("k3r3/8/8/8/8/8/3R4/4K3 w - - 0 1");
	assert.equal(check.isInCheck(), true);
	assert.equal(check.result(), null);
	assert.deepEqual(check.getPossibleSquares(sq("d2")), [move("d2e2")]);
	assert.ok(
		!check.getPossibleSquares(sq("e1")).some(([, to]) => to === sq("e2")),
	);
	play(check, "d2e2");
	assert.equal(check.isInCheck(COLORS.WHITE), false);
});

test("stalemate, insufficient material and fifty moves end play, with checkmate taking priority", () => {
	const stalemate = position("k7/8/1QK5/8/8/8/8/8 w - - 0 1");
	play(stalemate, "b6c7");
	assert.deepEqual(stalemate.result(), { kind: "draw", reason: "stalemate" });
	assert.equal(stalemate.isRemis(), true);
	assert.equal(stalemate.isInCheck(), false);

	const bare = position("k7/8/8/8/8/8/8/4KN2 w - - 0 1");
	assert.deepEqual(bare.result(), {
		kind: "draw",
		reason: "insufficient material",
	});
	assert.throws(() => play(bare, "f1h2"), /Illegal move/);
	assert.equal(position("k7/8/8/8/8/8/8/4KNN1 w - - 0 1").result(), null);

	const fifty = position("k7/8/8/8/8/8/8/R3K3 w - - 99 51");
	play(fifty, "a1b1");
	assert.deepEqual(fifty.result(), { kind: "draw", reason: "fifty-move rule" });
	const mate = position("k7/8/1QK5/8/8/8/8/8 w - - 99 51");
	play(mate, "b6b7");
	assert.deepEqual(mate.result(), { kind: "checkmate", winner: COLORS.WHITE });
});

test("repetition counts positions (not clocks or unavailable en passant), and FEN resets history", () => {
	const game = position();
	const cycle = "g1f3 g8f6 f3g1 f6g8";
	play(game, cycle);
	assert.equal(game.result(), null);
	play(game, cycle);
	assert.deepEqual(game.result(), {
		kind: "draw",
		reason: "threefold repetition",
	});
	assert.equal(position(game.toFen()).result(), null);

	for (const [fen, expected] of [
		["k5n1/8/8/4pP2/8/8/8/4K1N1 w - e6 0 1", null],
		["k5n1/8/8/K3pP1r/8/8/8/6N1 w - e6 0 1", "threefold repetition"],
	] as const) {
		const ep = position(fen);
		play(ep, `${cycle} ${cycle}`);
		const result = ep.result();
		assert.equal(result?.kind === "draw" ? result.reason : null, expected);
	}
});

test("all promotion choices work; black can promote on capture", () => {
	const promotions: [Promotion, number][] = [
		["q", PIECES.whiteQueen],
		["r", PIECES.whiteRook],
		["b", PIECES.whiteBishop],
		["n", PIECES.whiteKnight],
	];
	for (const [choice, piece] of promotions) {
		const game = position("8/P7/7k/8/8/8/8/4K3 w - - 0 1");
		assert.throws(() => game.move(move("a7a8")), /Invalid promotion/);
		assert.equal(game.board[sq("a7")], PIECES.whitePawn);
		game.move(move("a7a8"), choice);
		assert.equal(game.board[sq("a7")], PIECES.EMPTY);
		assert.equal(game.board[sq("a8")], piece);
	}
	const black = position("4k3/8/8/8/8/8/p7/1R2K3 b - - 0 1");
	black.move(move("a2b1"), "r");
	assert.equal(black.board[sq("b1")], PIECES.blackRook);
});

test("en passant is immediate, works on either side and cannot expose the king", () => {
	const game = position();
	play(game, "e2e4 a7a6 e4e5 d7d5");
	assert.equal(game.toFen().split(" ")[3], "d6");
	const delayed = position(game.toFen());
	play(delayed, "h2h3 a6a5");
	assert.throws(() => play(delayed, "e5d6"), /Illegal move/);
	play(game, "e5d6");
	assert.equal(game.board[sq("d6")], PIECES.whitePawn);
	assert.equal(game.board[sq("d5")], PIECES.EMPTY);
	assert.equal(game.toFen().split(" ")[3], "-");

	const black = position("4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1");
	play(black, "d4e3");
	assert.equal(black.board[sq("e3")], PIECES.blackPawn);
	assert.equal(black.board[sq("e4")], PIECES.EMPTY);

	const pin = position("k7/8/8/K3pP1r/8/8/8/8 w - e6 0 1");
	assert.throws(() => play(pin, "f5e6"), /Illegal move/);
});

test("only a legal castle moves a second piece, and castling rights belong to home rooks", () => {
	const rook = position("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
	play(rook, "a1c1");
	assert.equal(rook.toFen(), "4k3/8/8/8/8/8/8/2R1K2R b K - 1 1");
	const extraRook = position("4k3/8/8/8/8/8/R7/R3K2R w KQ - 0 1");
	play(extraRook, "a2b2");
	assert.equal(extraRook.toFen().split(" ")[2], "KQ");
	const capturedRook = position("r3k3/8/8/8/8/8/8/R3K2R b KQq - 0 1");
	play(capturedRook, "a8a1");
	assert.equal(capturedRook.toFen().split(" ")[2], "K");

	const castles = position("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
	play(castles, "e1g1 e8c8");
	assert.equal(castles.toFen(), "2kr3r/8/8/8/8/8/8/R4RK1 w - - 2 2");
	const attacked = position("k4r2/8/8/8/8/8/8/R3K2R w KQ - 0 1");
	assert.throws(() => play(attacked, "e1g1"), /Illegal move/);
	play(attacked, "e1c1");
});

test("FEN rejects missing kings or malformed individual ranks, and accepts outer whitespace", () => {
	assert.equal(
		typeof new ChessPosition("8/8/8/8/8/8/8/4K3 w - - 0 1").error,
		"string",
	);
	assert.equal(
		typeof new ChessPosition("8k/7/8/8/8/8/8/4K3 w - - 0 1").error,
		"string",
	);
	const fen = "4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1";
	assert.equal(position(` ${fen} `).toFen(), fen);
});
