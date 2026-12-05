/**
 * Copy Stockfish lite multi-threaded engine files to Vite's public directory.
 * Runs after installation and before development/production builds.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sourceDir = path.join(__dirname, "../node_modules/stockfish/bin");
const destDir = path.join(__dirname, "../public/stockfish");

fs.rmSync(destDir, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });

// Files to copy: lite multi-threaded engine
// Exclude the single-threaded variant and copy both the worker and its WASM.
const liteLiteRegex = /^stockfish-\d+-lite\.(js|wasm)$/;

try {
	const files = fs.readdirSync(sourceDir);
	let copiedCount = 0;

	let stockfishWorker = null;
	files.forEach((file) => {
		if (liteLiteRegex.test(file)) {
			const sourceFile = path.join(sourceDir, file);
			const destFile = path.join(destDir, file);

			if (path.extname(file) === ".js") {
				stockfishWorker = file;
			}
			if (fs.statSync(sourceFile).isFile()) {
				fs.copyFileSync(sourceFile, destFile);
				console.log(`✓ Copied ${file}`);
				copiedCount++;
			}
		}
	});

	if (copiedCount === 0) {
		console.warn("⚠ No lite engine files found matching pattern");
		process.exit(1);
	}

	console.log(`\n✓ Stockfish lite multi-threaded engine copied to ${destDir}`);

	if (stockfishWorker) {
		fs.writeFileSync(
			"js/stockfish_worker.js",
			`export default ${JSON.stringify(stockfishWorker)};\n`,
		);
	}
} catch (error) {
	console.error("✗ Error copying Stockfish files:", error.message);
	process.exit(1);
}
