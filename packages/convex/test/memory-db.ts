// A minimal in-memory stand-in for a Convex `ctx.db`: enough of insert / get / patch / delete and
// `query(table).withIndex(name, (q) => q.eq(...).lt(...)).first() | .collect() | .take(n)` (plus `.filter()` and
// `.collect()` on a whole table, `.paginate()` and `.withSearchIndex(...).paginate()`) to run the component's functions
// for real.

type Document = Record<string, unknown> & { _id: string };

interface IndexRange {
	eq(field: string, value: unknown): IndexRange;
	lt(field: string, value: number): IndexRange;
}

interface SearchRange {
	search(field: string, text: string): SearchRange;
	eq(field: string, value: unknown): SearchRange;
}

interface FieldFilter {
	field(name: string): string;
	eq(field: string, value: unknown): [string, unknown];
}

export function memoryDb() {
	const tables = new Map<string, Document[]>();
	let nextId = 0;

	const rows = (table: string) => {
		const existing = tables.get(table);
		if (existing) return existing;
		const created: Document[] = [];
		tables.set(table, created);
		return created;
	};
	const findById = (id: string) => [...tables.values()].flat().find((document) => document._id === id);

	return {
		tables,
		async insert(table: string, fields: Record<string, unknown>) {
			const _id = `${table}:${nextId++}`;
			rows(table).push({ ...fields, _id });
			return _id;
		},
		async get(id: string) {
			return structuredClone(findById(id)) ?? null;
		},
		// Like Convex, a field patched to `undefined` is removed.
		async patch(id: string, fields: Record<string, unknown>) {
			const document = findById(id);
			if (!document) throw new Error(`No document ${id}`);
			for (const [name, value] of Object.entries(fields)) {
				if (value === undefined) delete document[name];
				else document[name] = value;
			}
		},
		async delete(id: string) {
			for (const documents of tables.values()) {
				const index = documents.findIndex((document) => document._id === id);
				if (index !== -1) documents.splice(index, 1);
			}
		},
		query(table: string) {
			const conditions: [string, unknown][] = [];
			const below: [string, number][] = [];
			// Copies, like Convex's: a document read before a write doesn't change with it.
			const matches = () =>
				rows(table)
					.filter(
						(document) =>
							conditions.every(([field, value]) => document[field] === value) &&
							below.every(([field, value]) => (document[field] as number) < value),
					)
					.map((document) => structuredClone(document));
			const range: IndexRange = {
				eq(field, value) {
					conditions.push([field, value]);
					return range;
				},
				lt(field, value) {
					below.push([field, value]);
					return range;
				},
			};
			// `order(...).paginate(...)`: the cursor is the offset of the page's end, as a string.
			const order = (direction: "asc" | "desc") => ({
				paginate: async ({ numItems, cursor }: { numItems: number; cursor: string | null }) => {
					const ordered = direction === "desc" ? matches().reverse() : matches();
					const start = cursor ? Number(cursor) : 0;
					const end = start + numItems;
					return { page: ordered.slice(start, end), isDone: end >= ordered.length, continueCursor: String(end) };
				},
			});
			// `withSearchIndex(name, (q) => q.search(field, text).eq(...))`: a document matches when each of the text's
			// words starts one of the field's words (an approximation of Convex's ranking, enough to filter on).
			const search: SearchRange = {
				search(field, text) {
					const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
					const words = (document: Document) => String(document[field] ?? "").split(/[^\p{L}\p{N}]+/u);
					searchMatches.push((document) =>
						terms.every((term) => words(document).some((word) => word.startsWith(term))),
					);
					return search;
				},
				eq(field, value) {
					conditions.push([field, value]);
					return search;
				},
			};
			const searchMatches: Array<(document: Document) => boolean> = [];
			return {
				withIndex(_index: string, select: (q: IndexRange) => IndexRange) {
					select(range);
					return {
						first: async () => matches()[0] ?? null,
						collect: async () => matches(),
						take: async (count: number) => matches().slice(0, count),
						order,
					};
				},
				withSearchIndex(_index: string, select: (q: SearchRange) => SearchRange) {
					select(search);
					const isMatch = (document: Document) => searchMatches.every((matcher) => matcher(document));
					return {
						paginate: async (options: { numItems: number; cursor: string | null }) => {
							const found = matches().filter(isMatch);
							const start = options.cursor ? Number(options.cursor) : 0;
							const end = start + options.numItems;
							return { page: found.slice(start, end), isDone: end >= found.length, continueCursor: String(end) };
						},
					};
				},
				order,
				paginate: (options: { numItems: number; cursor: string | null }) => order("asc").paginate(options),
				// Only `filter((q) => q.eq(q.field(name), value))`, the one filter the component uses.
				filter(select: (q: FieldFilter) => [string, unknown]) {
					conditions.push(select({ field: (name) => name, eq: (field, value) => [field, value] }));
					return { collect: async () => matches() };
				},
				collect: async () => matches(),
			};
		},
	};
}

export type MemoryDb = ReturnType<typeof memoryDb>;
