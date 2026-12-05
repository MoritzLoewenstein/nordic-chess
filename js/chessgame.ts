import {
	BishopDirections,
	CASTLEBITS,
	COLORS,
	type Color,
	FILES,
	KingDirections,
	KnightDirections,
	MOVES,
	PIECES,
	PIECES_CHAR,
	PieceBishopQueen,
	PieceColor,
	PieceKing,
	PieceKnight,
	PiecePawn,
	PieceRookQueen,
	RANKS,
	RookDirections,
	SQUARES,
} from "./constants.ts";
import type { ChessEngine } from "./engine.ts";
import {
	FileRank2Square,
	oppositeColor,
	Square2FileRank,
	Str2Piece,
} from "./funcs.ts";
import { Castling2Fen, EnPassant2Fen, exportFen, importFen } from "./parser.ts";

interface _FenImportResult {
	board: number[];
	color: Color;
	castlingAvailability: number;
	enPassantSquare: number;
	halfMoveClock: number;
	fullMoveNumber: number;
}

export type Move = [number, number];
export type Promotion = "q" | "r" | "b" | "n";
type DrawReason =
	| "stalemate"
	| "insufficient material"
	| "fifty-move rule"
	| "threefold repetition";
type GameResult =
	| { kind: "checkmate"; winner: Color }
	| { kind: "draw"; reason: DrawReason };

const rookHomes = [
	[SQUARES.A1, PIECES.whiteRook, CASTLEBITS.WQCA],
	[SQUARES.H1, PIECES.whiteRook, CASTLEBITS.WKCA],
	[SQUARES.A8, PIECES.blackRook, CASTLEBITS.BQCA],
	[SQUARES.H8, PIECES.blackRook, CASTLEBITS.BKCA],
] as const;

class ChessPosition {
	error: string | boolean;
	board: number[];
	color: Color;
	castlingAvailability: number;
	enPassantSquare: number;
	halfMoveClock: number;
	fullMoveNumber: number;
	piecesValue: number[];
	piecesCount: number[];
	pieceList: (number | undefined)[];
	private engine: ChessEngine | null = null;
	private repetitions = new Map<string, number>();

	constructor(fen?: string, engine?: ChessEngine) {
		if (!fen) fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
		const props = importFen(fen);

		if (typeof props === "string") {
			this.error = props;
			this.board = [];
			this.color = 0;
			this.castlingAvailability = 0;
			this.enPassantSquare = 0;
			this.halfMoveClock = 0;
			this.fullMoveNumber = 0;
			this.piecesValue = [];
			this.piecesCount = [];
			this.pieceList = [];
		} else {
			this.error = false;
			this.board = props.board;
			this.color = props.color;
			this.castlingAvailability = props.castlingAvailability;
			this.enPassantSquare = props.enPassantSquare;
			this.halfMoveClock = props.halfMoveClock;
			this.fullMoveNumber = props.fullMoveNumber;
			// sum of piece value for each player
			this.piecesValue = new Array(2).fill(0);
			// count of each piece
			this.piecesCount = new Array(13).fill(0);
			// list of each piece
			this.pieceList = new Array(14 * 10);
			this.recordPosition();
		}

		this.engine = engine || null;
	}

	setEngine(engine: ChessEngine): void {
		this.engine = engine;
	}

	getField(_field: string): string {
		return "";
	}

	/**
	 * Export current position to FEN notation
	 */
	toFen(): string {
		return exportFen(
			this.board,
			this.color,
			this.castlingAvailability,
			this.enPassantSquare,
			this.halfMoveClock,
			this.fullMoveNumber,
		);
	}

	/**
	 * Get engine evaluation of current position
	 * @param depth - Search depth for analysis
	 * @returns Score in centipawns (positive = white advantage)
	 */
	async getEngineEvaluation(depth: number = 15): Promise<number> {
		if (!this.engine) return 0;
		return this.engine.evaluatePosition(this.toFen(), depth);
	}

	/**
	 * Get best move from engine for current position
	 * @param depth - Search depth
	 * @param timeMs - Time limit in milliseconds
	 * @returns Move in UCI format (e.g., "e2e4")
	 */
	async getEngineBestMove(depth?: number, timeMs?: number): Promise<string> {
		if (!this.engine) return "";
		return this.engine.getBestMove(this.toFen(), depth, timeMs || 3000);
	}

	/**
	 * Get detailed engine analysis for current position
	 * @param depth - Search depth
	 * @returns Array of analysis info at each depth level
	 */
	async getEngineAnalysis(depth: number = 15) {
		if (!this.engine) return [];
		return this.engine.evaluatePositionDetailed(this.toFen(), depth);
	}

	isPromotion([from, to]: Move): boolean {
		const piece = this.board[from];
		return (
			PiecePawn[piece] &&
			Square2FileRank(to)[1] ===
				(PieceColor[piece] === COLORS.WHITE ? RANKS._8 : RANKS._1)
		);
	}

	private boardAfter(move: Move, promotion: Promotion = "q"): number[] {
		const [from, to] = move;
		const board = this.board.slice();
		const piece = board[from];
		const color = PieceColor[piece];
		const moveType = this.getMoveType(move);
		if (moveType === MOVES.EnPassant) {
			board[to + (color === COLORS.WHITE ? -10 : 10)] = PIECES.EMPTY;
		} else if (
			moveType === MOVES.KingSideCastling ||
			moveType === MOVES.QueenSideCastling
		) {
			const kingSide = moveType === MOVES.KingSideCastling;
			const rookFrom = from + (kingSide ? 3 : -4);
			const rookTo = from + (kingSide ? 1 : -1);
			board[rookTo] = board[rookFrom];
			board[rookFrom] = PIECES.EMPTY;
		}
		board[from] = PIECES.EMPTY;
		board[to] = this.isPromotion(move)
			? Str2Piece(color === COLORS.WHITE ? promotion.toUpperCase() : promotion)
			: piece;
		return board;
	}

	move(move: Move, promotion?: Promotion): void {
		const [from, to] = move;
		if (
			this.isGameOver() ||
			!this.getPossibleSquares(from).some(([, dest]) => dest === to)
		) {
			throw Error("Illegal move");
		}
		if (
			this.isPromotion(move)
				? !promotion || !["q", "r", "b", "n"].includes(promotion)
				: promotion !== undefined
		) {
			throw Error("Invalid promotion choice");
		}
		const piece = this.board[from];
		const destination = this.board[to];
		this.board = this.boardAfter(move, promotion);

		// Update castling availability
		if (PieceKing[piece]) {
			// King moved - lose both castling rights
			if (this.color === COLORS.WHITE) {
				this.castlingAvailability &= ~CASTLEBITS.WKCA;
				this.castlingAvailability &= ~CASTLEBITS.WQCA;
			} else {
				this.castlingAvailability &= ~CASTLEBITS.BKCA;
				this.castlingAvailability &= ~CASTLEBITS.BQCA;
			}
		}

		// Only a rook moved from or captured on its home square changes these rights.
		for (const [square, rook, right] of rookHomes) {
			if (
				(from === square && piece === rook) ||
				(to === square && destination === rook)
			) {
				this.castlingAvailability &= ~right;
			}
		}

		// Update en passant square
		this.enPassantSquare =
			PiecePawn[piece] && Math.abs(to - from) === 20 ? (from + to) / 2 : 0;

		// Reset halfMoveClock on pawn move or capture
		if (PiecePawn[piece] || destination !== PIECES.EMPTY) {
			this.halfMoveClock = 0;
		} else {
			this.halfMoveClock++;
		}

		// Increment fullMoveNumber after black moves
		if (this.color === COLORS.BLACK) {
			this.fullMoveNumber++;
		}

		// switch side to play
		this.color = oppositeColor(this.color);
		this.recordPosition();
	}

	/**
	 * Determine move type (normal, en passant, or castling)
	 */
	private getMoveType(move: Move): number {
		const piece = this.board[move[0]];

		if (PieceKing[piece]) {
			const srcFile = Square2FileRank(move[0])[0];
			const dstFile = Square2FileRank(move[1])[0];
			// Kingside castling: king moves 2 squares to the right
			if (Math.abs(dstFile - srcFile) === 2) {
				if (dstFile > srcFile) {
					return MOVES.KingSideCastling;
				} else {
					return MOVES.QueenSideCastling;
				}
			}
		}

		if (PiecePawn[piece]) {
			// En passant: pawn capture but destination is empty
			if (this.board[move[1]] === PIECES.EMPTY) {
				const dstFile = Square2FileRank(move[1])[0];
				const srcFile = Square2FileRank(move[0])[0];
				// Diagonal move to empty square = en passant
				if (dstFile !== srcFile) {
					return MOVES.EnPassant;
				}
			}
		}

		return MOVES.NORMAL;
	}

	isGameOver(): boolean {
		return this.result() !== null;
	}

	isCheckmate(color: Color = this.color): boolean {
		return this.isInCheck(color) && !this.hasLegalMoves(color);
	}

	isRemis(): boolean {
		return this.result()?.kind === "draw";
	}

	result(): GameResult | null {
		if (this.error) return null;
		if (!this.hasLegalMoves(this.color)) {
			return this.isInCheck()
				? { kind: "checkmate", winner: oppositeColor(this.color) }
				: { kind: "draw", reason: "stalemate" };
		}
		if (this.hasInsufficientMaterial())
			return { kind: "draw", reason: "insufficient material" };
		// In local play, award claimable draws automatically rather than requiring a claim.
		if (this.halfMoveClock >= 100)
			return { kind: "draw", reason: "fifty-move rule" };
		if ((this.repetitions.get(this.positionKey()) ?? 0) >= 3) {
			return { kind: "draw", reason: "threefold repetition" };
		}
		return null;
	}

	private hasInsufficientMaterial(): boolean {
		const minorSquares: number[] = [];
		for (const [square, piece] of this.board.entries()) {
			if (
				piece === SQUARES.OFFBOARD ||
				piece === PIECES.EMPTY ||
				PieceKing[piece]
			)
				continue;
			if (PiecePawn[piece] || PieceRookQueen[piece]) return false;
			minorSquares.push(square);
		}
		// With multiple minor pieces only bishops on a single square color are dead.
		const squareColor = (square: number) => {
			const [file, rank] = Square2FileRank(square);
			return (file + rank) % 2;
		};
		return (
			minorSquares.length <= 1 ||
			minorSquares.every(
				(square) =>
					PieceBishopQueen[this.board[square]] &&
					squareColor(square) === squareColor(minorSquares[0]),
			)
		);
	}

	private hasLegalMoves(color: Color): boolean {
		return this.board.some(
			(piece, square) =>
				PieceColor[piece] === color &&
				this.legalMovesFrom(square, color).length > 0,
		);
	}

	private positionKey(): string {
		const [board, color, castling, enPassant] = this.toFen().split(" ");
		// An en passant target distinguishes positions only when it can legally be captured.
		const target = this.enPassantSquare;
		const pawn =
			this.color === COLORS.WHITE ? PIECES.whitePawn : PIECES.blackPawn;
		const capturedPawnSquare =
			target + (this.color === COLORS.WHITE ? -10 : 10);
		const hasEnPassant =
			target !== 0 &&
			this.board[target] === PIECES.EMPTY &&
			[capturedPawnSquare - 1, capturedPawnSquare + 1].some(
				(square) =>
					this.board[square] === pawn &&
					this.getPossibleSquares(square).some(([, to]) => to === target),
			);
		return `${board} ${color} ${castling} ${hasEnPassant ? enPassant : "-"}`;
	}

	private recordPosition(): void {
		const key = this.positionKey();
		this.repetitions.set(key, (this.repetitions.get(key) ?? 0) + 1);
	}

	isInCheck(color: Color = this.color, board = this.board): boolean {
		const enemy = oppositeColor(color);
		const king = color === COLORS.WHITE ? PIECES.whiteKing : PIECES.blackKing;
		const square = board.indexOf(king);
		return square !== -1 && this.isSquareAttacked(square, enemy, board);
	}

	generatePositionTree(_depth: number): void {}

	evaluate(): number {
		return 0;
	}

	//* square and attacking color
	isSquareAttacked(sq: number, color: number, board = this.board): boolean {
		if (color === COLORS.BOTH) throw Error("Color must be black or white");

		//* pawn
		if (color === COLORS.WHITE) {
			if (
				board[sq - 11] === PIECES.whitePawn ||
				board[sq - 9] === PIECES.whitePawn
			)
				return true;
		} else {
			if (
				board[sq + 11] === PIECES.blackPawn ||
				board[sq + 9] === PIECES.blackPawn
			)
				return true;
		}

		//* knight
		for (let i = 0; i < 8; i++) {
			const piece = board[sq + KnightDirections[i]];
			if (
				piece !== SQUARES.OFFBOARD &&
				PieceColor[piece] === color &&
				PieceKnight[piece]
			)
				return true;
		}

		//* rook & queen
		for (let i = 0; i < 4; i++) {
			const dir = RookDirections[i];
			let t_sq = sq + dir;
			let piece = board[t_sq];
			while (piece !== SQUARES.OFFBOARD) {
				if (piece !== PIECES.EMPTY) {
					if (PieceRookQueen[piece] && PieceColor[piece] === color) return true;
					break;
				}
				t_sq += dir;
				piece = board[t_sq];
			}
		}

		//* bishop & queen
		for (let i = 0; i < 4; i++) {
			const dir = BishopDirections[i];
			let t_sq = sq + dir;
			let piece = board[t_sq];
			while (piece !== SQUARES.OFFBOARD) {
				if (piece !== PIECES.EMPTY) {
					if (PieceColor[piece] === color && PieceBishopQueen[piece])
						return true;
					break;
				}
				t_sq += dir;
				piece = board[t_sq];
			}
		}

		//* king
		for (let i = 0; i < 8; i++) {
			const piece = board[sq + KingDirections[i]];
			if (
				piece !== SQUARES.OFFBOARD &&
				PieceColor[piece] === color &&
				PieceKing[piece]
			)
				return true;
		}

		return false;
	}

	getPossibleSquares(sq: number): Move[] {
		return this.legalMovesFrom(sq, this.color);
	}

	private legalMovesFrom(sq: number, color: Color): Move[] {
		if (PieceColor[this.board[sq]] !== color) return [];
		return this.pseudoLegalMovesFrom(sq).filter(
			(move) =>
				!PieceKing[this.board[move[1]]] &&
				!this.isInCheck(color, this.boardAfter(move)),
		);
	}

	private pseudoLegalMovesFrom(sq: number): Move[] {
		const piece = this.board[sq];
		const colorOfPiece = PieceColor[piece];
		if (piece === SQUARES.OFFBOARD) throw Error("Square is offboard");
		if (piece === PIECES.EMPTY) throw Error("Square is empty");

		//* Pawns *//
		if (PiecePawn[piece]) {
			const directions = [10, 20, 11, 9];
			const conditions = [
				// 1 step forward
				(move: number) =>
					this.board[sq + move] !== SQUARES.OFFBOARD &&
					this.board[sq + move] === PIECES.EMPTY,
				// 2 steps forward
				(move: number) =>
					((colorOfPiece === COLORS.WHITE &&
						Square2FileRank(sq)[1] === RANKS._2) ||
						(colorOfPiece === COLORS.BLACK &&
							Square2FileRank(sq)[1] === RANKS._7)) &&
					this.board[sq + move / 2] === PIECES.EMPTY &&
					this.board[sq + move] === PIECES.EMPTY,
				// capture forward right
				(move: number) =>
					this.board[sq + move] !== SQUARES.OFFBOARD &&
					this.board[sq + move] !== PIECES.EMPTY &&
					PieceColor[this.board[sq + move]] === oppositeColor(colorOfPiece),
				// capture forward left
				(move: number) =>
					this.board[sq + move] !== SQUARES.OFFBOARD &&
					this.board[sq + move] !== PIECES.EMPTY &&
					PieceColor[this.board[sq + move]] === oppositeColor(colorOfPiece),
			];
			const squares: Move[] = [];
			const mult = PieceColor[piece] === COLORS.WHITE ? 1 : -1;
			directions.forEach((dir, index) => {
				if (conditions[index](mult * dir)) {
					squares.push([sq, sq + mult * dir]);
				}
			});

			// En passant captures
			const target = this.enPassantSquare;
			const enemyPawn = mult === 1 ? PIECES.blackPawn : PIECES.whitePawn;
			if (
				colorOfPiece === this.color &&
				target !== 0 &&
				Square2FileRank(target)[1] === (mult === 1 ? RANKS._6 : RANKS._3) &&
				(target === sq + mult * 9 || target === sq + mult * 11) &&
				this.board[target] === PIECES.EMPTY &&
				this.board[target - mult * 10] === enemyPawn
			) {
				squares.push([sq, target]);
			}

			return squares;
		}

		//* Knights *//
		if (PieceKnight[piece]) {
			return KnightDirections.filter(
				(dir) =>
					this.board[sq + dir] === PIECES.EMPTY ||
					PieceColor[this.board[sq + dir]] === oppositeColor(colorOfPiece),
			).map((dir) => [sq, sq + dir]);
		}

		//* Bishops *//
		if (PieceBishopQueen[piece] && !PieceRookQueen[piece]) {
			const squares: Move[] = [];
			for (let i = 0; i < 4; i++) {
				const dir = BishopDirections[i];
				let t_sq = sq + dir;
				let t_piece = this.board[t_sq];
				while (t_piece !== SQUARES.OFFBOARD) {
					if (t_piece === PIECES.EMPTY) {
						squares.push([sq, t_sq]);
					} else if (PieceColor[t_piece] === oppositeColor(colorOfPiece)) {
						squares.push([sq, t_sq]);
						break;
					} else {
						break;
					}
					t_sq += dir;
					t_piece = this.board[t_sq];
				}
			}
			return squares;
		}

		//* Rooks *//
		if (PieceRookQueen[piece] && !PieceBishopQueen[piece]) {
			const squares: Move[] = [];
			for (let i = 0; i < 4; i++) {
				const dir = RookDirections[i];
				let t_sq = sq + dir;
				let t_piece = this.board[t_sq];
				while (t_piece !== SQUARES.OFFBOARD) {
					if (t_piece === PIECES.EMPTY) {
						squares.push([sq, t_sq]);
					} else if (PieceColor[t_piece] === oppositeColor(colorOfPiece)) {
						squares.push([sq, t_sq]);
						break;
					} else {
						break;
					}
					t_sq += dir;
					t_piece = this.board[t_sq];
				}
			}
			return squares;
		}

		//* Queens *//
		if (PieceRookQueen[piece] && PieceBishopQueen[piece]) {
			const squares: Move[] = [];
			// Rook directions
			for (let i = 0; i < 4; i++) {
				const dir = RookDirections[i];
				let t_sq = sq + dir;
				let t_piece = this.board[t_sq];
				while (t_piece !== SQUARES.OFFBOARD) {
					if (t_piece === PIECES.EMPTY) {
						squares.push([sq, t_sq]);
					} else if (PieceColor[t_piece] === oppositeColor(colorOfPiece)) {
						squares.push([sq, t_sq]);
						break;
					} else {
						break;
					}
					t_sq += dir;
					t_piece = this.board[t_sq];
				}
			}
			// Bishop directions
			for (let i = 0; i < 4; i++) {
				const dir = BishopDirections[i];
				let t_sq = sq + dir;
				let t_piece = this.board[t_sq];
				while (t_piece !== SQUARES.OFFBOARD) {
					if (t_piece === PIECES.EMPTY) {
						squares.push([sq, t_sq]);
					} else if (PieceColor[t_piece] === oppositeColor(colorOfPiece)) {
						squares.push([sq, t_sq]);
						break;
					} else {
						break;
					}
					t_sq += dir;
					t_piece = this.board[t_sq];
				}
			}
			return squares;
		}

		//* Kings *//
		if (PieceKing[piece]) {
			const squares: Move[] = KingDirections.filter(
				(dir) =>
					this.board[sq + dir] !== SQUARES.OFFBOARD &&
					(this.board[sq + dir] === PIECES.EMPTY ||
						PieceColor[this.board[sq + dir]] === oppositeColor(colorOfPiece)),
			).map((dir) => [sq, sq + dir]);

			// Castling moves
			if (sq !== (colorOfPiece === COLORS.WHITE ? SQUARES.E1 : SQUARES.E8))
				return squares;
			if (colorOfPiece === COLORS.WHITE) {
				// Kingside castling (O-O)
				if (
					this.castlingAvailability & CASTLEBITS.WKCA &&
					this.board[FileRank2Square(FILES.F_, RANKS._1)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.G_, RANKS._1)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.H_, RANKS._1)] ===
						PIECES.whiteRook &&
					!this.isSquareAttacked(sq, COLORS.BLACK) && // King not in check
					!this.isSquareAttacked(
						FileRank2Square(FILES.F_, RANKS._1),
						COLORS.BLACK,
					) && // King doesn't pass through attacked square
					!this.isSquareAttacked(
						FileRank2Square(FILES.G_, RANKS._1),
						COLORS.BLACK,
					) // King doesn't end in check
				) {
					squares.push([sq, FileRank2Square(FILES.G_, RANKS._1)]);
				}

				// Queenside castling (O-O-O)
				if (
					this.castlingAvailability & CASTLEBITS.WQCA &&
					this.board[FileRank2Square(FILES.B_, RANKS._1)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.C_, RANKS._1)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.D_, RANKS._1)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.A_, RANKS._1)] ===
						PIECES.whiteRook &&
					!this.isSquareAttacked(sq, COLORS.BLACK) && // King not in check
					!this.isSquareAttacked(
						FileRank2Square(FILES.D_, RANKS._1),
						COLORS.BLACK,
					) && // King doesn't pass through attacked square
					!this.isSquareAttacked(
						FileRank2Square(FILES.C_, RANKS._1),
						COLORS.BLACK,
					) // King doesn't end in check
				) {
					squares.push([sq, FileRank2Square(FILES.C_, RANKS._1)]);
				}
			} else {
				// Black kingside castling (O-O)
				if (
					this.castlingAvailability & CASTLEBITS.BKCA &&
					this.board[FileRank2Square(FILES.F_, RANKS._8)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.G_, RANKS._8)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.H_, RANKS._8)] ===
						PIECES.blackRook &&
					!this.isSquareAttacked(sq, COLORS.WHITE) && // King not in check
					!this.isSquareAttacked(
						FileRank2Square(FILES.F_, RANKS._8),
						COLORS.WHITE,
					) && // King doesn't pass through attacked square
					!this.isSquareAttacked(
						FileRank2Square(FILES.G_, RANKS._8),
						COLORS.WHITE,
					) // King doesn't end in check
				) {
					squares.push([sq, FileRank2Square(FILES.G_, RANKS._8)]);
				}

				// Black queenside castling (O-O-O)
				if (
					this.castlingAvailability & CASTLEBITS.BQCA &&
					this.board[FileRank2Square(FILES.B_, RANKS._8)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.C_, RANKS._8)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.D_, RANKS._8)] === PIECES.EMPTY &&
					this.board[FileRank2Square(FILES.A_, RANKS._8)] ===
						PIECES.blackRook &&
					!this.isSquareAttacked(sq, COLORS.WHITE) && // King not in check
					!this.isSquareAttacked(
						FileRank2Square(FILES.D_, RANKS._8),
						COLORS.WHITE,
					) && // King doesn't pass through attacked square
					!this.isSquareAttacked(
						FileRank2Square(FILES.C_, RANKS._8),
						COLORS.WHITE,
					) // King doesn't end in check
				) {
					squares.push([sq, FileRank2Square(FILES.C_, RANKS._8)]);
				}
			}

			return squares;
		}

		return [];
	}

	printAttackedSquares(): void {
		console.log("\nAttacked:\n");

		for (let rank = RANKS._8; rank >= RANKS._1; rank--) {
			let line = `${rank + 1}  `;
			for (let file = FILES.A_; file <= FILES.H_; file++) {
				const sq = FileRank2Square(file, rank);
				const piece = this.isSquareAttacked(sq, this.color) ? "X" : "-";
				line += ` ${piece} `;
			}
			console.log(line);
		}
	}

	prettyPrint(): void {
		console.log("\nBoard:\n");
		for (let rank = RANKS._8; rank >= RANKS._1; rank--) {
			let line = `${rank + 1}  `;
			for (let file = FILES.A_; file <= FILES.H_; file++) {
				const sq = FileRank2Square(file, rank);
				const piece = this.board[sq];
				line += ` ${PIECES_CHAR[piece]} `;
			}
			console.log(line);
		}
		console.log("\n    a  b  c  d  e  f  g  h\n");
		console.log(
			`${this.color === COLORS.WHITE ? "White" : "Black"} moves next\n`,
		);
		console.log(`Castling: ${Castling2Fen(this.castlingAvailability)}\n`);
		console.log(`En Passant Square: ${EnPassant2Fen(this.enPassantSquare)} \n`);
		console.log(`halfMoveClock: ${this.halfMoveClock}\n`);
		console.log(`fullMoveNumber: ${this.fullMoveNumber}\n`);
	}
}

// minimax algorithm with alpha-beta pruning
// initial call: minimax(position, n, -Infinity, +Infinity, true)
function _minimax(
	position: ChessPosition,
	depth: number,
	_alpha: number,
	_beta: number,
	maximizingPlayer: boolean,
): number {
	if (depth === 0 || position.isGameOver()) return position.evaluate();

	if (maximizingPlayer) {
		const maxEval = -Infinity;
		// loop through children
		// for (let pos of position.children) {
		//   const ev = minimax(pos, depth - 1, alpha, beta, false);
		//   maxEval = Math.max(maxEval, ev);
		//   alpha = Math.max(alpha, ev);
		//   if (beta <= alpha) {
		//     break;
		//   }
		// }
		return maxEval;
	} else {
		const minEval = +Infinity;
		// for (let pos of position.children) {
		//   const ev = minimax(pos, depth - 1, alpha, beta, true);
		//   minEval = Math.min(minEval, ev);
		//   beta = Math.min(beta, ev);
		//   if (beta <= alpha) {
		//     break;
		//   }
		// }
		return minEval;
	}
}

export { ChessPosition };
