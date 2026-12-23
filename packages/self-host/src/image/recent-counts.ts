/** How many times each key was counted, for the last `maxKeys` keys it counted. */
export function recentCounts(maxKeys: number) {
	const counts = new Map<string, number>();
	return {
		of: (key: string) => counts.get(key) ?? 0,
		add(key: string): void {
			const count = (counts.get(key) ?? 0) + 1;
			// A `Map` keeps the order of the first `set`: the key goes back to the end.
			counts.delete(key);
			counts.set(key, count);
			const [oldest] = counts.keys();
			if (counts.size > maxKeys) counts.delete(oldest);
		},
	};
}
