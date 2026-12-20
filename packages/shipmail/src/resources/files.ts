import type { RequestOptions } from "../client.js";
import { ShipmailError } from "../errors.js";
import { Page } from "../pagination.js";
import { ApiResource } from "../resource.js";
import type { MethodOptions, PaginatedResponse } from "../types/common.js";
import type {
  CreateFileFolderParams,
  CreateFileUploadParams,
  FileDownload,
  FileItem,
  FileUpload,
  FileUploadPart,
  ListFilesParams,
  SignFileUploadPartParams,
  UpdateFileParams,
  UploadFileParams,
} from "../types/file.js";

async function md5Base64(bytes: Uint8Array): Promise<string> {
  const { createHash } = await import("crypto");
  return createHash("md5").update(bytes).digest("base64");
}

function createUploadRequest(
  params: CreateFileUploadParams,
  options: MethodOptions | undefined,
): RequestOptions {
  return { method: "POST", path: "/files/uploads", body: params, methodOptions: options };
}

function signUploadPartRequest(
  id: string,
  params: SignFileUploadPartParams,
  options: MethodOptions | undefined,
): RequestOptions {
  return {
    method: "POST",
    path: `/files/uploads/${encodeURIComponent(id)}/parts`,
    body: params,
    methodOptions: options,
  };
}

function completeUploadRequest(id: string, options: MethodOptions | undefined): RequestOptions {
  return {
    method: "POST",
    path: `/files/uploads/${encodeURIComponent(id)}/complete`,
    methodOptions: options,
  };
}

/** Team files and folders in Drive. */
export class Files extends ApiResource {
  list(params?: ListFilesParams, options?: MethodOptions): Promise<PaginatedResponse<FileItem>> {
    return this.client.request<PaginatedResponse<FileItem>>({
      method: "GET",
      path: "/files",
      query: { folder_id: params?.folder_id, cursor: params?.cursor, limit: params?.limit },
      methodOptions: options,
    });
  }

  listAutoPaginating(params?: Omit<ListFilesParams, "cursor">): Page<FileItem> {
    return new Page<FileItem>(this.client, "/files", {
      folder_id: params?.folder_id,
      limit: params?.limit,
    });
  }

  get(id: string, options?: MethodOptions): Promise<FileItem> {
    return this.client.request<FileItem>({
      method: "GET",
      path: `/files/${encodeURIComponent(id)}`,
      methodOptions: options,
    });
  }

  createFolder(params: CreateFileFolderParams, options?: MethodOptions): Promise<FileItem> {
    return this.client.request<FileItem>({
      method: "POST",
      path: "/files/folders",
      body: params,
      methodOptions: options,
    });
  }

  update(id: string, params: UpdateFileParams, options?: MethodOptions): Promise<FileItem> {
    return this.client.request<FileItem>({
      method: "PATCH",
      path: `/files/${encodeURIComponent(id)}`,
      body: params,
      methodOptions: options,
    });
  }

  /** Moves the item, and a folder's content, to Trash for 30 days. */
  trash(id: string, options?: MethodOptions): Promise<FileItem> {
    return this.client.request<FileItem>({
      method: "DELETE",
      path: `/files/${encodeURIComponent(id)}`,
      methodOptions: options,
    });
  }

  /** A 5-minute URL that downloads the file. */
  getDownloadUrl(id: string, options?: MethodOptions): Promise<FileDownload> {
    return this.client.request<FileDownload>({
      method: "GET",
      path: `/files/${encodeURIComponent(id)}/download`,
      methodOptions: options,
    });
  }

  /**
   * The file's bytes. The transfer from storage fails after `timeout`, or the client's timeout,
   * without a new chunk; a slow transfer that keeps sending has no limit. Node.js and Bun.
   */
  async download(id: string, options?: MethodOptions): Promise<Uint8Array> {
    const { url } = await this.getDownloadUrl(id, options);
    const response = await this.client.fetchExternal(url, {
      method: "GET",
      signal: options?.signal,
      timeout: options?.timeout,
    });
    if (!response.ok) {
      throw new ShipmailError(`Download failed with status ${response.status}`, {
        status: response.status,
      });
    }
    return response.bytes;
  }

  createUpload(params: CreateFileUploadParams, options?: MethodOptions): Promise<FileUpload> {
    return this.client.request<FileUpload>(createUploadRequest(params, options));
  }

  signUploadPart(
    id: string,
    params: SignFileUploadPartParams,
    options?: MethodOptions,
  ): Promise<FileUploadPart> {
    return this.client.request<FileUploadPart>(signUploadPartRequest(id, params, options));
  }

  completeUpload(id: string, options?: MethodOptions): Promise<FileItem> {
    return this.client.request<FileItem>(completeUploadRequest(id, options));
  }

  cancelUpload(id: string, options?: MethodOptions): Promise<void> {
    return this.client.request<void>({
      method: "DELETE",
      path: `/files/uploads/${encodeURIComponent(id)}`,
      methodOptions: options,
    });
  }

  /**
   * Uploads a file of up to 2 GB into Team in one call: starts the upload, sends each part with its
   * MD5, and completes it. A failed upload is cancelled, so its start, part and complete calls send
   * no `Idempotency-Key`, even from the default headers: a replayed start would return the
   * cancelled upload. `timeout` limits each API call. If you set it here or on the client, it also
   * limits how long a storage transfer can stall. A name already used gets a numbered suffix.
   * Node.js and Bun.
   */
  async upload(
    params: UploadFileParams,
    options?: Omit<MethodOptions, "idempotencyKey">,
  ): Promise<FileItem> {
    const bytes = params.data instanceof Uint8Array ? params.data : new Uint8Array(params.data);
    const upload = await this.client.request<FileUpload>({
      ...createUploadRequest(
        {
          name: params.name,
          size_bytes: bytes.byteLength,
          content_type: params.content_type,
          parent_id: params.parent_id,
        },
        options,
      ),
      omitIdempotencyKey: true,
    });
    try {
      for (let partNumber = 1; partNumber <= upload.part_count; partNumber += 1) {
        const start = (partNumber - 1) * upload.part_size_bytes;
        const part = bytes.subarray(start, start + upload.part_size_bytes);
        const signed = await this.client.request<FileUploadPart>({
          ...signUploadPartRequest(
            upload.id,
            { part_number: partNumber, content_md5: await md5Base64(part) },
            options,
          ),
          omitIdempotencyKey: true,
        });
        const response = await this.client.fetchExternal(signed.url, {
          method: signed.method,
          headers: signed.headers,
          body: part,
          signal: options?.signal,
          timeout: options?.timeout ?? this.client.configuredTimeout,
        });
        if (!response.ok) {
          throw new ShipmailError(
            `Upload of part ${partNumber} failed with status ${response.status}`,
            { status: response.status },
          );
        }
      }
      return await this.client.request<FileItem>({
        ...completeUploadRequest(upload.id, options),
        omitIdempotencyKey: true,
      });
    } catch (error) {
      await this.client
        .request<void>({
          method: "DELETE",
          path: `/files/uploads/${encodeURIComponent(upload.id)}`,
          methodOptions: { headers: options?.headers, timeout: options?.timeout },
          omitIdempotencyKey: true,
        })
        .catch(() => undefined);
      throw error;
    }
  }
}
