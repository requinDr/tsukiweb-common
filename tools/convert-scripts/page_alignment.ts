/**
 * Give translated scenes the same page breaks as the reference (japanese)
 * scenes, so that a page number shows the same text in every language.
 *
 * 1. Split both scripts in sections, using the commands they share.
 * 2. In each section, pair the text lines of both scripts.
 * 3. Put a page break after a translated line only if there is one after
 *    its paired reference line.
 */
import { Block, CommandToken, TextToken, Token } from './parsers/utils.ts'

type PageLayout = {
	/** commands used to split the script in sections */
	anchors: string[]
	/** number of text lines before each anchor */
	offsets: number[]
	/** token index of each text line */
	texts: number[]
	/** length of each text line */
	lengths: number[]
	/** page breaks: number of text lines before it => its token index.
	 * A page break right after an anchor is not listed. */
	breaks: Map<number, number>
}

const IGNORED_COMMANDS = ['br']

/** A section is skipped when the two scripts differ by more than this number
 * of lines and by more than this ratio of its lines. */
const MAX_LINES_DIFFERENCE = 2
const MAX_LINES_DIFFERENCE_RATIO = 0.12

function isPageBreak(token: Token|undefined): token is CommandToken {
	return token instanceof CommandToken && token.cmd == '\\'
}

function getPageLayout(block: Block): PageLayout {
	const layout: PageLayout = {
		anchors: [], offsets: [], texts: [], lengths: [], breaks: new Map()
	}
	for (const [i, token] of block.tokens.entries()) {
		if (token instanceof TextToken) {
			layout.texts.push(i)
			layout.lengths.push(token.text.length)
		} else if (isPageBreak(token)) {
			if (layout.offsets.at(-1) != layout.texts.length)
				layout.breaks.set(layout.texts.length, i)
		} else if (!(token instanceof CommandToken && IGNORED_COMMANDS.includes(token.cmd))) {
			layout.anchors.push(token.toString())
			layout.offsets.push(layout.texts.length)
		}
	}
	return layout
}

/**
 * Find the items both lists have in common, in the same order.
 * @returns for each item of `a`, the index of the same item in `b`, or -1
 */
function matchSequences(a: string[], b: string[]): number[] {
	const n = a.length, m = b.length
	const lengths = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) {
			lengths[i][j] = (a[i] == b[j]) ? lengths[i+1][j+1] + 1
				: Math.max(lengths[i+1][j], lengths[i][j+1])
		}
	}
	const matches = new Array<number>(n).fill(-1)
	let i = 0, j = 0
	while (i < n && j < m) {
		if (a[i] == b[j])
			matches[i++] = j++
		else if (lengths[i+1][j] >= lengths[i][j+1])
			i++
		else
			j++
	}
	return matches
}

/**
 * Pair the text lines of a section of the reference with the ones of the
 * same section of the translation. Some lines can stay alone. Lines are
 * paired when they have similar lengths and the same page break after them.
 * @returns `counts`, where the first `i` lines of the reference section
 * 		match the first `counts[i]` lines of the translated section
 */
function pairLines(ref: PageLayout, refStart: number, refEnd: number,
				   layout: PageLayout, start: number, end: number): number[] {
	const n = refEnd - refStart, m = end - start
	if (n == m)
		return Array.from({ length: n + 1 }, (_, i) => i)

	const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
	const lengthRatio = sum(layout.lengths) / sum(ref.lengths)
	const pairCost = (i: number, j: number) => {
		const refLength = ref.lengths[refStart + i - 1] * lengthRatio
		const length = layout.lengths[start + j - 1]
		const sameBreak = ref.breaks.has(refStart + i) == layout.breaks.has(start + j)
		return Math.abs(Math.log((length + 1) / (refLength + 1))) + (sameBreak ? 0 : 1)
	}
	const costs = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
	for (let i = 0; i <= n; i++) {
		for (let j = 0; j <= m; j++) {
			if (i == 0 || j == 0)
				costs[i][j] = i + j
			else
				costs[i][j] = Math.min(costs[i-1][j] + 1, costs[i][j-1] + 1,
					costs[i-1][j-1] + pairCost(i, j))
		}
	}
	const counts = new Array<number>(n + 1).fill(-1)
	for (let i = n, j = m; i > 0;) {
		if (counts[i] < 0 || !layout.breaks.has(start + counts[i]))
			counts[i] = j
		if (j > 0 && costs[i][j] == costs[i-1][j-1] + pairCost(i, j)) {
			i--
			j--
		} else if (j > 0 && costs[i][j] == costs[i][j-1] + 1) {
			j--
		} else {
			i--
		}
	}
	return counts
}

/**
 * Give the block the same page breaks as the reference: add the missing
 * ones, and turn the extra ones into click waits.
 * @param reference layout of the same block in the reference language
 * @param block translated block to fix
 * @returns the number of page breaks added and removed
 */
function alignPageBreaks(reference: PageLayout, block: Block): number {
	const layout = getPageLayout(block)
	const matches = matchSequences(reference.anchors, layout.anchors)
	const changes: [index: number, insert: boolean][] = []
	let refStart = 0, start = 0
	for (let a = 0; a <= reference.anchors.length; a++) {
		const isLast = a == reference.anchors.length
		if (!isLast && matches[a] < 0)
			continue
		const refEnd = isLast ? reference.texts.length : reference.offsets[a]
		const end = isLast ? layout.texts.length : layout.offsets[matches[a]]
		const refCount = refEnd - refStart, count = end - start
		const maxDifference = Math.max(MAX_LINES_DIFFERENCE,
			MAX_LINES_DIFFERENCE_RATIO * Math.max(refCount, count))
		if (refCount > 0 && count > 0 && Math.abs(refCount - count) <= maxDifference) {
			const counts = pairLines(reference, refStart, refEnd, layout, start, end)
			const expectedBreaks = new Set<number>()
			for (let i = 1; i <= refCount; i++) {
				if (reference.breaks.has(refStart + i) && counts[i] > 0)
					expectedBreaks.add(start + counts[i])
			}
			for (let n = start + 1; n <= end; n++) {
				if (expectedBreaks.has(n) && !layout.breaks.has(n))
					changes.push([layout.texts[n-1] + 1, true])
				else if (!expectedBreaks.has(n) && layout.breaks.has(n))
					changes.push([layout.breaks.get(n)!, false])
			}
		}
		refStart = refEnd
		start = end
	}
	changes.sort(([a], [b]) => b - a)
	for (const [index, insert] of changes) {
		if (insert) {
			const text = block.at(index - 1) as TextToken
			block.insert(index, new CommandToken(text.lineIndex, '\\'))
		} else {
			block.delete(index)
			const prev = block.at(index - 1)
			if (prev instanceof TextToken && !prev.text.endsWith('@'))
				prev.text += '@'
		}
	}
	return changes.length
}

export {
	type PageLayout,
	getPageLayout,
	alignPageBreaks,
}