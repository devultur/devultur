/** What an extraction may still use, shared by all its pages. */
export interface Budget {
	items: number;
	characters: number;
	/** Throws once the extraction has to stop. */
	check: () => void;
	/** Checks, letting the app's own work in from time to time. */
	pause: () => Promise<void>;
}
