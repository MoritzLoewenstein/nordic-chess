import { ChessPosition, type Move, type Promotion } from "./chessgame.ts";
import {
	COLORS,
	FILES_CHAR,
	PIECES,
	PieceColor,
	RANKS_CHAR,
} from "./constants.ts";
import type { ChessEngine } from "./engine.ts";
import { closeEngine, getEngine, isEngineReady } from "./engineManager.ts";
import {
	FileRank2Square,
	Square2SquareStr,
	SquareStr2Square,
} from "./funcs.ts";

let chess: ChessPosition;
let engine: ChessEngine | null = null;
let playerMoves: Move[] = [];
const promotionDialog = document.getElementById(
	"promotion",
) as HTMLDialogElement;
let pendingPromotion: Move | null = null;

window.addEventListener("load", async () => {
	// Initialize engine
	try {
		engine = await getEngine();
		updateEngineStatus("Ready");
	} catch {
		updateEngineStatus("Engine unavailable");
	}

	loadFen(true);
	const setFenBtn = document.getElementById("set-fen") as HTMLElement;
	setFenBtn.addEventListener("click", () => loadFen());

	const flipBoardBtn = document.getElementById("flip-board") as HTMLElement;
	flipBoardBtn.addEventListener("click", () => flipBoard());

	const newGameBtn = document.getElementById("new-game") as HTMLElement;
	newGameBtn.addEventListener("click", () => loadFen(true));

	const infoExpand = document.getElementById("info-expand") as HTMLElement;
	infoExpand.addEventListener("click", () => {
		const info = document.getElementById("info") as HTMLElement;
		const expanded = info.classList.toggle("expanded");
		infoExpand.classList.toggle("expanded", expanded);
		infoExpand.setAttribute("aria-expanded", String(expanded));
	});

	// Add engine hint button if available
	const hintBtn = document.getElementById("hint");
	if (hintBtn) {
		hintBtn.addEventListener("click", () => getHint());
	}

	// Add analyze button if available
	const analyzeBtn = document.getElementById("analyze");
	if (analyzeBtn) {
		analyzeBtn.addEventListener("click", () => analyzePosition());
	}

	document.getElementById("board").addEventListener("click", onSquareClick);
	promotionDialog.addEventListener("submit", (event: SubmitEvent) => {
		event.preventDefault();
		const choice = (event.submitter as HTMLButtonElement).value as Promotion;
		const move = pendingPromotion;
		pendingPromotion = null;
		promotionDialog.close();
		if (move) playMove(move, choice);
	});
	promotionDialog.addEventListener("cancel", () => {
		pendingPromotion = null;
	});
});

// Cleanup on page unload
window.addEventListener("beforeunload", async () => {
	await closeEngine();
});

function loadFen(loadDefault: boolean = false): void {
	// ts syntax: let fen = (<HTMLInputElement>document.getElementById("fen")).value;
	const fenInput = document.getElementById("fen") as HTMLInputElement;
	const fen = loadDefault ? "" : fenInput.value;
	const errorDiv = document.getElementById("error") as HTMLElement;
	errorDiv.textContent = "";
	const position = new ChessPosition(fen, engine || undefined);
	if (typeof position.error === "string") {
		errorDiv.textContent = position.error;
		return;
	}
	chess = position;
	pendingPromotion = null;
	promotionDialog.close();
	fenInput.value = "";
	renderPosition();
}

function renderPosition(): void {
	clearSelection();
	updateTurnIndicator();
	for (const el of document.querySelectorAll(".hint-from, .hint-to")) {
		el.classList.remove("hint-from", "hint-to");
	}
	const piecesStr = [
		"",
		"wP",
		"wN",
		"wB",
		"wR",
		"wQ",
		"wK",
		"bP",
		"bN",
		"bB",
		"bR",
		"bQ",
		"bK",
	];
	for (let rank = 0; rank < 8; rank++) {
		for (let file = 0; file < 8; file++) {
			const pieceNum = chess.board[FileRank2Square(file, rank)];
			const el = document.getElementById(
				`${FILES_CHAR[file]}${RANKS_CHAR[rank]}`,
			);
			el.style.backgroundImage =
				pieceNum === PIECES.EMPTY
					? "none"
					: `url(images/${piecesStr[pieceNum]}.svg)`;
		}
	}
}

function flipBoard(): void {
	document
		.querySelectorAll("#board, #board-rows, #board-columns, .square")
		.forEach((el) => {
			el.classList.toggle("flipped");
		});
}

/**
 * Update evaluation bar based on engine score (centipawns)
 * Positive = white better, Negative = black better
 */
function setProbabilities(score: number): void {
	const whiteToWin = score / 100;
	const normalizedScore = 1 / (1 + Math.exp(-score / 150));
	const el = document.getElementById("prob-white") as HTMLElement;
	el.style.width = `${normalizedScore * 30}vw`;
	// Update evaluation text
	const evalText = document.getElementById("eval-text");
	const evalScore = whiteToWin.toFixed(2);
	const evalStr = score > 0 ? `+${evalScore}` : evalScore;
	evalText.textContent = `Eval: ${evalStr}`;
}

function _getRandomInt(max: number): number {
	return Math.floor(Math.random() * Math.floor(max));
}

function playMove(move: Move, promotion?: Promotion): void {
	chess.move(move, promotion);
	renderPosition();
}

function onSquareClick(e: Event): void {
	const target = e.target as HTMLElement;
	if (!target.classList.contains("square") || chess.isGameOver()) return;
	const square = SquareStr2Square(target.id);
	const piece = chess.board[square];
	const move = playerMoves.find(([, to]) => to === square);
	if (move) {
		if (chess.isPromotion(move)) {
			pendingPromotion = move;
			promotionDialog.showModal();
		} else {
			playMove(move);
		}
		return;
	}
	clearSelection();
	if (PieceColor[piece] !== chess.color) return;
	playerMoves = chess.getPossibleSquares(square);
	target.classList.add("active");
	playerMoves.forEach(([from, to]) => {
		const el = document.getElementById(Square2SquareStr(to));
		const capture =
			chess.board[to] !== PIECES.EMPTY ||
			(to === chess.enPassantSquare &&
				(piece === PIECES.whitePawn || piece === PIECES.blackPawn) &&
				Math.abs(to - from) !== 10);
		el.classList.add(capture ? "capturable" : "possible");
	});
}

function clearSelection(): void {
	playerMoves = [];
	document.querySelectorAll(".square").forEach((el) => {
		el.classList.remove("active", "possible", "capturable");
	});
}

/**
 * Update engine status display
 */
function updateEngineStatus(status: string): void {
	const statusEl = document.getElementById("engine-status");
	if (statusEl) {
		statusEl.textContent = status;
	}
}

/**
 * Update turn indicator to show whose side to move
 */
function updateTurnIndicator(): void {
	const indicator = document.getElementById("turn-indicator");
	const result = chess.result();
	const white = chess.color === COLORS.WHITE;
	indicator.classList.toggle("white-turn", !result && white);
	indicator.classList.toggle("black-turn", !result && !white);
	if (result?.kind === "checkmate") {
		indicator.textContent = `Checkmate — ${result.winner === COLORS.WHITE ? "White" : "Black"} wins`;
	} else if (result?.kind === "draw") {
		indicator.textContent = `Draw — ${result.reason}`;
	} else {
		indicator.textContent = `${white ? "White" : "Black"} to move${chess.isInCheck() ? " — check" : ""}`;
	}
	(document.getElementById("hint") as HTMLButtonElement).disabled = !!result;
}

/**
 * Get hint move from engine and highlight it
 */
async function getHint(): Promise<void> {
	if (!engine || !isEngineReady()) {
		alert("Engine not ready");
		return;
	}

	const board = chess.board;
	updateEngineStatus("Analyzing...");

	try {
		const move = await chess.getEngineBestMove(15, 1000); // 1 second
		if (move && chess.board === board) {
			showMoveHint(move);
			updateEngineStatus("Hint ready");
		} else {
			updateEngineStatus("Ready");
		}
	} catch (error) {
		console.error("Hint error:", error);
		updateEngineStatus("Analysis failed");
	}
}

/**
 * Show hint by highlighting the suggested move
 */
function showMoveHint(moveUci: string): void {
	if (moveUci.length < 4) return;

	const fromSquare = moveUci.substring(0, 2);
	const toSquare = moveUci.substring(2, 4);

	// Highlight the hint move
	const fromEl = document.getElementById(fromSquare) as HTMLElement;
	const toEl = document.getElementById(toSquare) as HTMLElement;

	if (fromEl && toEl) {
		fromEl.classList.add("hint-from");
		toEl.classList.add("hint-to");

		// Clear hint after 3 seconds
		setTimeout(() => {
			fromEl.classList.remove("hint-from");
			toEl.classList.remove("hint-to");
		}, 3000);
	}
}

/**
 * Analyze current position and display evaluation
 */
async function analyzePosition(): Promise<void> {
	if (!engine || !isEngineReady()) {
		alert("Engine not ready");
		return;
	}

	updateEngineStatus("Deep analysis (20 seconds)...");

	try {
		const analysis = await chess.getEngineAnalysis(20);
		if (analysis.length > 0) {
			const lastInfo = analysis[analysis.length - 1];
			const score = (lastInfo.score / 100).toFixed(2);
			const eval_ = lastInfo.score > 0 ? `+${score}` : score;
			updateEngineStatus(`Eval: ${eval_} | Depth: ${lastInfo.depth}`);
			setProbabilities(lastInfo.score);
		}
	} catch (error) {
		console.error("Analysis error:", error);
		updateEngineStatus("Analysis failed");
	}
}
