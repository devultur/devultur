// Spanish messages for Devultur errors (`describeDevulturError(error, devulturErrorLabels)`), attachment labels
// (`<AttachmentCard labels={attachmentLabels} />`), previews (`<PdfPreviewProvider labels={previewLabels}>`), the
// library's (`<MediaLibrary labels={mediaLibraryLabels} />`), the media picker's
// (`<MediaPicker labels={mediaPickerLabels} />`), the video player's (`<VideoPlayer labels={videoPlayerLabels} />`),
// the transcript's (`<Transcript labels={transcriptLabels} />`), the upload zone's
// (`<UploadZone labels={uploadZoneLabels} />`) and the crop controls' (imageCropperLabels and cropUploadLabels).
// Informal «tú»; `@devultur/convex/locales/es-formal` has «usted».
import type { ImageCropperLabels, VideoPlayerLabels } from "@devultur/react";
import type { TranscriptLabels } from "@devultur/react/transcript";
import type { UploadZoneLabels } from "@devultur/react/upload-zone";
import { type AttachmentKind, type AttachmentLabels, formatDuration, formatFileSize } from "../attachment-labels";
import type { CropUploadLabels } from "../crop-upload";
import type { DevulturErrorLabels } from "../error-labels";
import { describeDevulturError, formatBytes, formatDate, labelText } from "../error-labels";
import type { MediaLibraryLabels } from "../media-library-labels";
import type { MediaPickerLabels } from "../media-picker-labels";
import type { PreviewLabels } from "../preview-labels";

const LOCALE = "es";

export const devulturErrorLabels: DevulturErrorLabels = {
	file_too_large: (details) => {
		const limit = typeof details.limit === "number" ? formatBytes(details.limit, LOCALE) : null;
		return limit ? `El archivo supera el tamaño máximo (${limit}).` : "El archivo supera el tamaño máximo.";
	},
	content_type_not_allowed: "Este tipo de archivo no está permitido.",
	content_type_mismatch: "El contenido del archivo no coincide con su tipo.",
	content_unverified: "No se pudo verificar la subida. Vuelve a intentarlo.",
	unsupported_content_type: "Este tipo de archivo no es compatible.",
	media_type_mismatch: "El tipo de archivo no coincide con el tipo de contenido esperado.",
	already_exists: "Ya existe un archivo con este nombre.",
	write_conflict: "El archivo cambió mientras se guardaba. Vuelve a intentarlo.",
	upload_not_found: "No se encontró la subida o ya venció. Vuelve a empezarla.",
	invalid_upload_key: "Esta subida no es válida.",
	invalid_path: "La ruta del archivo no es válida.",
	path_required: "Esta subida necesita una ruta de archivo.",
	invalid_expires_in: "El tiempo de vencimiento no es válido.",
	invalid_file_expires_in: "El tiempo de vencimiento del archivo no es válido.",
	invalid_cache_control: "La configuración de caché no es válida.",
	invalid_limits: "Los límites de la subida no son válidos.",
	invalid_prefix: "La carpeta no es válida.",
	invalid_visibility: "La visibilidad debe ser pública o privada.",
	invalid_cursor: "La página de resultados no es válida. Vuelve a cargar la lista.",
	invalid_sha256: "La suma de verificación del archivo no es válida.",
	sha256_mismatch: "El archivo se dañó durante la subida. Vuelve a intentarlo.",
	max_files_reached: "Alcanzaste el número máximo de archivos para esta subida.",
	invalid_multipart: "La solicitud de subida no es válida.",
	invalid_size: "El tamaño del archivo no es válido.",
	invalid_part: "Una parte de la subida no es válida. Vuelve a intentarlo.",
	invalid_parts: "La subida está incompleta. Vuelve a intentarlo.",
	part_size_mismatch: "Una parte de la subida tiene un tamaño incorrecto. Vuelve a intentarlo.",
	part_sha256_required: "A una parte de la subida le falta la suma de verificación.",
	invalid_media_metadata: (details) => {
		if (details.field === "title") return "El título no puede tener más de 200 caracteres.";
		if (details.field === "alt") return "El texto alternativo no puede tener más de 1000 caracteres.";
		if (details.field === "tags") return "Usa como máximo 20 etiquetas, de hasta 50 caracteres cada una.";
		return "Los datos del archivo no son válidos.";
	},
	expired: "Este archivo ya venció.",
	invalid_key: "La referencia del archivo no es válida.",
	invalid_max_uses: "El número de usos no es válido.",
	link_exists: "Este enlace de descarga ya existe.",
	link_not_found: "Este enlace de descarga no existe.",
	link_expired: "Este enlace de descarga ya venció.",
	link_used: "Este enlace de descarga ya se usó.",
	file_gone: "El archivo de este enlace de descarga se eliminó.",
	not_configured: "Esta función no está configurada.",
	invalid_grant: "Este permiso de descarga no es válido.",
	grant_gone: "Este permiso de descarga ya no es válido.",
	grant_exhausted: "Este permiso de descarga ya emitió todos sus enlaces.",
	grant_exists: "Este permiso de descarga ya existe.",
	grant_in_query: "Envía el permiso de descarga en el encabezado Authorization, nunca en una URL.",
	grant_not_found: "Este permiso de descarga no existe.",
	grant_cannot_delete: "Este permiso de descarga no puede eliminar su archivo.",
	link_exceeds_grant: "El enlace de descarga supera lo que permite el permiso.",
	invalid_link_caps: "Los límites del enlace de descarga no son válidos.",
	invalid_max_links: "El número de enlaces no es válido.",
	invalid_can_delete: "Si el permiso puede eliminar su archivo debe ser verdadero o falso.",
	invalid_metadata: "Los metadatos no son válidos.",
	invalid_optimize: "La forma de guardar la imagen no es válida.",
	retention_active: (details) => {
		if (details.hold === true) return "Este archivo tiene una retención legal y no se puede modificar ni eliminar.";
		const until = formatDate(details.until, LOCALE);
		return until
			? `Este archivo está protegido hasta el ${until} y no se puede modificar ni eliminar antes de esa fecha.`
			: "Este archivo está protegido y no se puede modificar ni eliminar.";
	},
	lock_conflict: "La protección del archivo cambió mientras tanto. Vuelve a intentarlo.",
	compliance_extend_only: "La protección de este archivo solo se puede extender.",
	lock_privilege_required: "No tienes permiso para acortar ni quitar la protección de este archivo.",
	lock_record_unreadable: "No se pudo leer la protección del archivo.",
	lock_below_minimum: "Esta subida requiere una protección más estricta.",
	invalid_lock: "La configuración de protección no es válida.",
	invalid_hold: "La configuración de retención legal no es válida.",
	reserved_key: "Este nombre de archivo está reservado.",
	keys_bucket_missing: "En este momento no se pueden guardar archivos de forma segura.",
	encryption_key_missing: "Este archivo ya no se puede leer. Vuelve a subirlo.",
	encryption_required: "Este archivo debe guardarse cifrado, y en este momento no quedaría cifrado.",
	invalid_require_encryption: "La exigencia de cifrado no es válida.",
	unauthorized: "No tienes autorización para hacer esto.",
	session_mismatch: "Tu sesión cambió. Vuelve a cargar la página.",
	token_rejected: "Se denegó el acceso.",
	prefix_escalation: "Se denegó el acceso.",
	token_key_unsupported: "El servidor de medios está desactualizado y no permite esto.",
	reserved_user_id: "Este identificador de usuario está reservado.",
	invalid_scopes: "Los permisos solicitados no son válidos.",
	user_mismatch: "Solo puedes ver y cambiar tu propio progreso.",
	transcode_not_configured: "El procesamiento de video no está configurado.",
	transcode_runner_unavailable:
		"El procesamiento de video está ocupado en este momento. Vuelve a intentarlo más tarde.",
	transcode_launch_failed: "No se pudo procesar el video.",
	job_ticket_invalid: "No se pudo procesar el video.",
	original_not_retained:
		"El video original ya no está disponible, así que no se puede volver a procesar. Vuelve a subirlo.",
	locale_not_allowed: "Los subtítulos no están disponibles en este idioma.",
	captions_provider_rate_limited:
		"El servicio de subtítulos está ocupado en este momento. Vuelve a intentarlo más tarde.",
	captions_provider_error: "No se pudieron generar los subtítulos.",
	captions_failed: "No se pudieron generar los subtítulos.",
	webhook_secret_missing: "El procesamiento de video no está configurado.",
	worker_auth_secret_missing: "El servicio de medios no está configurado.",
	worker_error: "El servicio de medios no pudo completar la solicitud.",
	http_error: "No se pudo cargar el archivo.",
	too_large: "El archivo es demasiado grande para la vista previa.",
	unsupported_type: "Este tipo de archivo no tiene vista previa.",
	type_mismatch: "El contenido del archivo no coincide con su tipo.",
	token_unavailable: "No se pudo autorizar el acceso a este archivo. Vuelve a intentarlo.",
	page_cap: (details) => {
		const { shown, total } = details;
		if (typeof shown !== "number" || typeof total !== "number") return "Solo se muestran las primeras páginas.";
		return `Solo se muestran las primeras ${shown.toLocaleString(LOCALE)} de ${total.toLocaleString(LOCALE)} páginas.`;
	},
	render_failed: "No se pudo mostrar el archivo.",
	capability_unavailable: "Esta aplicación no puede hacer eso aquí.",
};

export const previewLabels: PreviewLabels = {
	document: (title, pageCount) => `${title}, ${pagesText(pageCount)}`,
	page: (page, pageCount) => `Página ${page} de ${pageCount}`,
	loading: "Cargando…",
	pageCap: (shown, total) => `Se muestran las primeras ${shown} de ${total} páginas.`,
	error: (code) =>
		code === "page_cap" ? "Descarga el archivo para ver todas las páginas." : labelText(devulturErrorLabels[code]),
	thumbnail: (title) => title,
	untitledPdf: "PDF",
	untitledMedia: "Vista previa",
	download: "Descargar",
};

function pagesText(pageCount: number): string {
	return pageCount === 1 ? "1 página" : `${pageCount.toLocaleString(LOCALE)} páginas`;
}

const KIND_TEXT: Record<AttachmentKind, string> = {
	image: "Imagen",
	video: "Video",
	pdf: "PDF",
	audio: "Audio",
	text: "Texto",
	file: "Archivo",
};

export const attachmentLabels: AttachmentLabels = {
	locale: LOCALE,
	size: formatFileSize,
	pages: pagesText,
	duration: formatDuration,
	kind: (kind) => KIND_TEXT[kind],
	download: "Descargar",
	open: "Abrir vista previa",
	untitled: "Archivo sin título",
};

export const mediaLibraryLabels: MediaLibraryLabels = {
	search: "Buscar archivos",
	searchPlaceholder: "Busca por título o nombre de archivo",
	typeFilter: "Tipo",
	allTypes: "Todos los tipos",
	types: { image: "Imágenes", video: "Videos", file: "Archivos" },
	results: "Archivos",
	loading: "Cargando archivos…",
	empty: "Todavía no hay archivos.",
	noResults: (search) => `Nada coincide con «${search}».`,
	loadMore: "Cargar más",
	loadingMore: "Cargando…",
	error: (error) => describeDevulturError(error, devulturErrorLabels) ?? "No se pudieron cargar los archivos.",
	retry: "Reintentar",
	size: (bytes) => formatFileSize(bytes, LOCALE),
};

export const mediaPickerLabels: MediaPickerLabels = {
	upload: (multiple) => (multiple ? "Subir archivos" : "Subir un archivo"),
	dropHint: (multiple) => (multiple ? "o suelta los archivos aquí" : "o suelta un archivo aquí"),
	uploads: "Subidas",
	progress: (filename) => `Subiendo ${filename}`,
	percent: (percent) => `${percent} %`,
	uploading: (filename) => `Subiendo ${filename}.`,
	uploaded: (filename) => `${filename} se subió y quedó seleccionado.`,
	cancel: "Cancelar",
	cancelUpload: (filename) => `Cancelar la subida de ${filename}`,
	cancelled: (filename) => `Se canceló la subida de ${filename}.`,
	notAccepted: (filename) => `${filename} no es un tipo de archivo que se pueda elegir aquí.`,
	uploadError: (error) => describeDevulturError(error, devulturErrorLabels) ?? "La subida falló. Vuelve a intentarlo.",
	retry: "Reintentar",
	dismiss: "Descartar",
	selection: "Archivos seleccionados",
	empty: "No hay nada seleccionado.",
	remove: "Quitar",
	removeItem: (name) => `Quitar ${name}`,
	clear: "Limpiar",
	replace: "Reemplazar",
	selected: (name) => `${name} seleccionado.`,
	removed: (name) => `${name} se quitó.`,
	cleared: "Se limpió la selección.",
};

export const videoPlayerLabels: VideoPlayerLabels = {
	player: "Reproductor de video",
	controls: "Controles del video",
	play: "Reproducir",
	pause: "Pausar",
	seek: "Posición del video",
	mute: "Silenciar",
	unmute: "Activar el sonido",
	volume: "Volumen",
	captions: "Subtítulos",
	captionsOff: "Desactivados",
	quality: "Calidad del video",
	qualityAuto: "Automática",
	speed: "Velocidad de reproducción",
	speedNormal: "Normal",
	fullscreen: "Pantalla completa",
	exitFullscreen: "Salir de pantalla completa",
};

export const transcriptLabels: TranscriptLabels = { transcript: "Transcripción" };

export const imageCropperLabels: ImageCropperLabels = {
	image: "Imagen para recortar",
	selection: "Recorte",
	selectionRole: "área de recorte",
	handleRole: "control de tamaño",
	handles: {
		nw: "Esquina superior izquierda",
		n: "Borde superior",
		ne: "Esquina superior derecha",
		e: "Borde derecho",
		se: "Esquina inferior derecha",
		s: "Borde inferior",
		sw: "Esquina inferior izquierda",
		w: "Borde izquierdo",
	},
	zoom: "Zoom",
	confirm: "Recortar imagen",
	processing: "Procesando…",
	describeCrop: ({ width, height, x, y }, part) => {
		const size = `${width} por ${height} píxeles`;
		return part === "selection" ? `${size}, en ${x}, ${y}` : size;
	},
};

export const cropUploadLabels: CropUploadLabels = {
	image: imageCropperLabels.image,
	selection: imageCropperLabels.selection,
	selectionRole: imageCropperLabels.selectionRole,
	describeCrop: imageCropperLabels.describeCrop,
	zoom: imageCropperLabels.zoom,
	processing: imageCropperLabels.processing,
	confirm: "Recortar y subir",
	cancel: "Cancelar",
};

export const uploadZoneLabels: UploadZoneLabels = {
	zone: "Subida de archivos",
	uploads: "Archivos",
	dropzone: "Suelta archivos aquí, o",
	browse: "Elige archivos",
	queued: "En espera",
	uploading: "Subiendo",
	done: "Subido",
	failed: "Falló",
	canceled: "Cancelado",
	cancel: "Cancelar",
	retry: "Reintentar",
	remove: "Quitar",
	cancelFile: (name) => `Cancelar la subida de ${name}`,
	retryFile: (name) => `Reintentar la subida de ${name}`,
	removeFile: (name) => `Quitar ${name}`,
	progressFile: (name) => `Subiendo ${name}`,
	uploaded: (names) => (names.length === 1 ? `${names[0]} se subió.` : `Se subieron ${names.length} archivos.`),
	uploadFailed: (names) =>
		names.length === 1 ? `No se pudo subir ${names[0]}.` : `No se pudieron subir ${names.length} archivos.`,
	removed: (names) => (names.length === 1 ? `${names[0]} se quitó.` : `Se quitaron ${names.length} archivos.`),
	accepted: (count) => (count === 1 ? "Se aceptó 1 archivo." : `Se aceptaron ${count} archivos.`),
	rejected: (count) => (count === 1 ? "Se rechazó 1 archivo." : `Se rechazaron ${count} archivos.`),
};
