/** A file or folder in the organization's Team space in Drive. */
export type FileItem = {
  readonly object: "file_item";
  readonly id: string;
  readonly kind: "file" | "folder";
  readonly name: string;
  /** The folder that holds the item. Null at the Team root. */
  readonly parent_id: string | null;
  /** `pending` while an upload runs, `trashed` in Trash. */
  readonly status: "pending" | "ready" | "trashed";
  readonly size_bytes: number;
  readonly content_type: string | null;
  /** A folder's ready items, one level down. Null for a file. */
  readonly child_count: number | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly trashed_at: string | null;
  readonly updated_by: { readonly user_id: string; readonly name: string } | null;
};

export type ListFilesParams = {
  /** A Team folder. Omit it for the Team root. */
  readonly folder_id?: string | undefined;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
};

export type CreateFileFolderParams = {
  readonly name: string;
  /** A Team folder. Null or omitted means the Team root. */
  readonly parent_id?: string | null | undefined;
};

/** Send `name`, `parent_id`, or both. A null `parent_id` moves the item to the Team root. */
export type UpdateFileParams = {
  readonly name?: string | undefined;
  readonly parent_id?: string | null | undefined;
};

export type FileDownload = {
  readonly object: "file_download";
  /** Expires after 5 minutes. Fetch it without the API key. */
  readonly url: string;
  readonly expires_at: string;
};

export type CreateFileUploadParams = {
  readonly name: string;
  /** The exact size, up to 2 GB. */
  readonly size_bytes: number;
  readonly content_type?: string | null | undefined;
  readonly parent_id?: string | null | undefined;
};

export type FileUpload = {
  readonly object: "file_upload";
  /** The upload ID, which is also the pending item's ID. */
  readonly id: string;
  readonly item: FileItem;
  readonly part_size_bytes: number;
  readonly part_count: number;
  readonly expires_at: string;
};

export type SignFileUploadPartParams = {
  readonly part_number: number;
  /** The base64 MD5 of the part's bytes. */
  readonly content_md5: string;
};

export type FileUploadPart = {
  readonly object: "file_upload_part";
  readonly part_number: number;
  readonly method: "PUT";
  /** Valid 15 minutes. PUT the part's bytes with `headers`, without the API key. */
  readonly url: string;
  readonly size_bytes: number;
  readonly headers: Readonly<Record<string, string>>;
};

export type UploadFileParams = {
  readonly name: string;
  readonly data: Uint8Array | ArrayBuffer;
  readonly content_type?: string | null | undefined;
  readonly parent_id?: string | null | undefined;
};
