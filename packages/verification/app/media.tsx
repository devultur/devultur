import { useEffect, useState } from "react";
import { fetchCaptionCues, Transcript, UploadZone, type VttCue } from "@devultur/react";

export function Panel() {
	const [cues, setCues] = useState<VttCue[]>([]);
	const [time, setTime] = useState(41);
	useEffect(() => {
		void fetchCaptionCues({ locale: "en", label: "English", src: "/transcript.vtt" }).then(setCues);
	}, []);
	return (
		<>
			<Transcript cues={cues} currentTime={time} onSeek={setTime} style={{ height: 160 }} />
			<output>{time}</output>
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
				getUploadUrl={async (file) => ({ url: `/test-upload/${encodeURIComponent(file.name)}`, key: file.name })}
				onReject={(items) => setRejected(items.map(({ file }) => file.name))}
				onComplete={({ target }) => setCompleted((names) => [...names, target.key ?? ""])}
			/>
			<output data-name="rejected">{rejected.join(",")}</output>
			<output data-name="completed">{[...completed].sort().join(",")}</output>
		</>
	);
}
