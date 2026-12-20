import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { fetchCaptionCues, Transcript, UploadZone, VideoPlayer, type VttCue } from "@devultur/react";
import { TranscriptCue } from "@devultur/react/transcript";
import { VideoPlayerVideo } from "@devultur/react/video-player";

export function FocusTracks({
	source,
	keyBy,
	sharedFile = false,
}: {
	source?: string;
	keyBy?: "start" | "locale";
	sharedFile?: boolean;
}) {
	const [phase, setPhase] = useState<"first" | "pending" | "detached" | "restored">("first");
	return (
		<>
			{phase !== "detached" && (
				<VideoPlayer
					controller={window.player}
					src={source}
					metrics={false}
					defaultCaption={phase === "restored" ? "en" : "es"}
					captions={[
						{ locale: "es", label: "ES", src: phase === "pending" ? "/short.vtt" : "/transcript.vtt" },
						{ locale: "en", label: "EN", src: sharedFile ? "/transcript.vtt" : "/replacement.vtt" },
					]}
				>
					<VideoPlayerVideo />
				</VideoPlayer>
			)}
			<Transcript player={window.player} style={{ height: 160, width: 260 }}>
				{keyBy === "locale"
					? ({ cues, locale }) =>
							cues.map((cue, index) => (
								<TranscriptCue
									key={`${locale}:${cue.start}`}
									value={index}
									data-locale={locale}
									style={{ height: locale === "en" ? 80 : 32 }}
								/>
							))
					: keyBy === "start"
						? ({ cues }) => cues.map((cue, index) => <TranscriptCue key={cue.start} value={index} />)
						: undefined}
			</Transcript>
			<button type="button" onClick={() => setPhase("pending")}>
				Start loading
			</button>
			<button type="button" onClick={() => setPhase("detached")}>
				Disconnect
			</button>
			<button type="button" onClick={() => setPhase("restored")}>
				Reconnect
			</button>
			<div style={{ height: 1200 }} />
		</>
	);
}

export function ReplacedPlayer({ source }: { source?: string }) {
	const [phase, setPhase] = useState<"initial" | "retry" | "replacement">("initial");
	const [caption, setCaption] = useState<string | null>("es");
	const [changes, setChanges] = useState(0);
	return (
		<>
			<VideoPlayer
				key={phase === "replacement" ? "new" : "old"}
				controller={window.player}
				src={source}
				metrics={false}
				token={phase}
				captions={[{ locale: "es", label: "ES", src: "/short.vtt" }]}
				caption={caption}
				onCaptionChange={(locale) => {
					setChanges((count) => count + 1);
					setCaption(locale);
				}}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={window.player} />
			<output>{changes}</output>
			<button type="button" onClick={() => setPhase("retry")}>
				Retry track
			</button>
			<button type="button" onClick={() => setPhase("replacement")}>
				Replace player
			</button>
		</>
	);
}

export function ShorterTrack({ source }: { source?: string }) {
	const [shortened, setShortened] = useState(false);
	const [english, setEnglish] = useState(false);
	const src = english ? "/replacement.vtt" : shortened ? "/short.vtt" : "/transcript.vtt";
	return (
		<>
			<VideoPlayer
				controller={window.player}
				src={source}
				metrics={false}
				defaultCaption="es"
				captions={[{ locale: english ? "en" : "es", label: english ? "EN" : "ES", src }]}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={window.player} style={{ height: 160 }} />
			<button type="button" onClick={() => setShortened(true)}>
				Shorten track
			</button>
			<button type="button" onClick={() => setEnglish(true)}>
				Offer English only
			</button>
			<div style={{ height: 1200 }} />
		</>
	);
}

export function TrackLifecycle({ source }: { source?: string }) {
	const [phase, setPhase] = useState<"initial" | "removed" | "restored" | "renamed" | "pending" | "detached">(
		"initial",
	);
	const track = {
		locale: "es",
		label: phase === "renamed" ? "Español" : "ES",
		src: phase === "pending" ? "/long.vtt" : "/short.vtt",
	};
	return (
		<>
			{phase !== "detached" && (
				<VideoPlayer
					controller={window.player}
					src={source}
					metrics={false}
					token={phase === "initial" ? "old" : "fresh"}
					captions={phase === "removed" ? [] : [track]}
				>
					<VideoPlayerVideo />
				</VideoPlayer>
			)}
			<Transcript player={window.player} />
			<button type="button" onClick={() => setPhase("removed")}>
				Remove and renew
			</button>
			<button type="button" onClick={() => setPhase("restored")}>
				Restore track
			</button>
			<button type="button" onClick={() => flushSync(() => setPhase("renamed"))}>
				Rename track
			</button>
			<button type="button" onClick={() => setPhase("pending")}>
				Load another file
			</button>
			<button type="button" onClick={() => setPhase("detached")}>
				Detach player
			</button>
		</>
	);
}

export function LinkedTracks({ source }: { source?: string }) {
	const [locale, setLocale] = useState("es");
	const [replaced, setReplaced] = useState(false);
	const [token, setToken] = useState("fresh");
	const spanish = replaced ? "/refused.vtt" : "/short.vtt?v=1&token=old#cue";
	return (
		<>
			<VideoPlayer
				controller={window.player}
				src={source && replaced ? "/classic.webm" : source}
				metrics={false}
				token={token}
				sessionSecret="session"
				defaultCaption="es"
				captions={[
					{ locale: "es", label: "Español", src: spanish },
					{ locale: "en", label: "English", src: "/long.vtt" },
					{ locale: "it", label: "Italiano", src: "https://captions.example.invalid/external.vtt" },
				]}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={window.player} locale={locale} />
			<button type="button" onClick={() => setLocale("en")}>
				English lines
			</button>
			<button type="button" onClick={() => setLocale("es")}>
				Spanish lines
			</button>
			<button type="button" onClick={() => setReplaced(true)}>
				Replace lesson
			</button>
			<button type="button" onClick={() => setToken("renewed")}>
				Renew access
			</button>
		</>
	);
}

export function ReadingPanel() {
	const [cues, setCues] = useState(() =>
		Array.from({ length: 20 }, (_, index) => ({ start: index, end: index + 1, text: `Line ${index + 1}` })),
	);
	return (
		<>
			<Transcript cues={cues} currentTime={3} style={{ height: 160 }} />
			<button type="button" onClick={() => setCues((lines) => [...lines, { start: 20, end: 21, text: "Line 21" }])}>
				Append
			</button>
			<button
				type="button"
				onClick={() =>
					setCues((lines) =>
						lines.map((line, index) => (index === lines.length - 1 ? { ...line, text: "Corrected" } : line)),
					)
				}
			>
				Edit
			</button>
		</>
	);
}

export function Panel() {
	const [cues, setCues] = useState<VttCue[]>([]);
	const [seeks, setSeeks] = useState<number[]>([]);
	const time = seeks.at(-1) ?? 41;
	useEffect(() => {
		void fetchCaptionCues({ locale: "en", label: "English", src: "/transcript.vtt" }).then(setCues);
	}, []);
	return (
		<>
			<Transcript
				cues={cues}
				currentTime={time}
				onSeek={(seconds) => setSeeks((previous) => [...previous, seconds])}
				style={{ height: 160 }}
			/>
			<output data-seeks={JSON.stringify(seeks)}>{time}</output>
			<div style={{ height: 1200 }} />
		</>
	);
}

export function Uploads() {
	const [rejected, setRejected] = useState<string[]>([]);
	const [completed, setCompleted] = useState<string[]>([]);
	return (
		<>
			<UploadZone
				multiple
				accept={["image/svg+xml", ".jpg"]}
				getUploadUrl={async (file) => ({
					url: `/test-upload/${encodeURIComponent(file.name)}`,
					key: `stored/${file.name}`,
				})}
				onReject={(items) => setRejected(items.map(({ file }) => file.name))}
				onComplete={({ file, target }) => setCompleted((names) => [...names, `${file.name}=${target.key}`])}
			/>
			<output data-name="rejected">{rejected.join(",")}</output>
			<output data-name="completed">{[...completed].sort().join(",")}</output>
		</>
	);
}
