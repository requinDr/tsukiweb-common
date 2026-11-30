import { Block, CommandToken, TextToken, Token } from './parsers/utils.ts'

type Section = {
	/** index in the block of each text token of the section */
	texts: number[]
	/** number of text lines of the section placed before each page break,
	 * associated with the index of the page break in the block */
	breaks: Map<number, number>
}

type PageLayout = {
	/** commands delimiting the sections */
	anchors: string[]
	/** sections[i] is placed right before anchors[i] */
	sections: Section[]
}

const IGNORED_COMMANDS = ['br']

function isPageBreak(token: Token|undefined): token is CommandToken {
	return token instanceof CommandToken && token.cmd == '\\'
}

function getPageLayout(block: Block): PageLayout {
	const anchors: string[] = []
	let section: Section = { texts: [], breaks: new Map() }
	const sections = [section]
	for (const [i, token] of block.tokens.entries()) {
		if (token instanceof TextToken) {
			section.texts.push(i)
		} else if (isPageBreak(token)) {
			section.breaks.set(section.texts.length, i)
		} else if (!(token instanceof CommandToken && IGNORED_COMMANDS.includes(token.cmd))) {
			anchors.push(token.toString())
			section = { texts: [], breaks: new Map() }
			sections.push(section)
		}
	}
	return { anchors, sections }
}

/**
 * Longest common subsequence.
 * @returns for each item of `a`, the index of the matching item in `b`, or -1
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
 * List the pairs of sections surrounded by the same commands in both scripts.
 */
function* matchSections(ref: PageLayout, layout: PageLayout): Generator<[Section, Section]> {
	const matches = matchSequences(ref.anchors, layout.anchors)
	const refCount = ref.anchors.length, count = layout.anchors.length
	for (let i = 0; i <= refCount; i++) {
		const j = (i < refCount) ? matches[i] : count
		if (j < 0)
			continue
		const sameStart = (i == 0) ? j == 0 : matches[i-1] == j-1 && j > 0
		if (sameStart)
			yield [ref.sections[i], layout.sections[j]]
	}
}

/**
 * Move the page breaks of the block to the same positions as in the reference
 * block: insert the missing ones, and replace the extra ones with click waits.
 * @param reference page layout of the same block in the reference language
 * @param block block of the translated script to fix
 * @returns the number of inserted and removed page breaks
 */
function alignPageBreaks(reference: PageLayout, block: Block): number {
	const changes: [number, boolean][] = []
	for (const [refSection, section] of matchSections(reference, getPageLayout(block))) {
		if (refSection.texts.length != section.texts.length)
			continue
		for (const [n, index] of section.breaks) {
			if (n > 0 && !refSection.breaks.has(n))
				changes.push([index, false])
		}
		for (const n of refSection.breaks.keys()) {
			if (n > 0 && !section.breaks.has(n))
				changes.push([section.texts[n-1] + 1, true])
		}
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