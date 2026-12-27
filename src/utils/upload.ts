import type { Panel } from "kirby-types";
import type { UploadsConfig, EndpointsConfig } from "../types";
import { getFieldApiPath } from "./kirbyTags";

export interface UploadedFile {
	dragText?: string;
	filename?: string;
	[key: string]: unknown;
}

interface UploadHandlers {
	done: (tags: string[]) => void;
	cancel: () => void;
	error?: (error: Error) => void;
}

interface UploadOptions {
	url: string;
	accept?: string;
	multiple: boolean;
	on: {
		cancel: () => void;
		error?: (error: Error) => void;
		complete: (files: unknown[]) => void;
	};
}

export function buildUploadOptions(
	endpoints: EndpointsConfig,
	uploads: UploadsConfig,
	panel: Panel,
	handlers: UploadHandlers
): UploadOptions {
	return {
		url: `${panel.urls.api}/${getFieldApiPath(endpoints)}/upload`,
		accept: uploads.accept,
		multiple: true,
		on: {
			cancel: handlers.cancel,
			error: handlers.error,
			complete: (files: unknown[]) => {
				handlers.done((files as UploadedFile[]).map((file) => file.dragText).filter((text) => text !== undefined));
			},
		},
	};
}
