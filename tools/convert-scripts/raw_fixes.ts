/**
 * Same as `text.replace`, but throws when the searched text is missing.
 */
function replaceOnce(text: string, search: string|RegExp, replacement: string): string {
	const found = typeof search == 'string' ? text.includes(search) : search.test(text)
	if (!found)
		throw Error(`Cannot find ${search} in the script`)
	return text.replace(search, replacement)
}

const rawFixHelpers = {
	replaceOnce,
}

type RawFixHelpers = typeof rawFixHelpers

export {
	type RawFixHelpers,
	rawFixHelpers,
}
