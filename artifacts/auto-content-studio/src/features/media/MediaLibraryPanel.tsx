import { useRef, useState, type DragEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FileVideo2, ImagePlus, Upload } from "lucide-react";
import {
  getListMediaAssetsQueryKey,
  useCompleteMediaUpload,
  useListMediaAssets,
  useRequestMediaUploadUrl,
} from "@workspace/api-client-react";
import type { MediaAssetItem } from "@workspace/api-client-react";
import "./media-library.css";

const cookieRequest = { credentials: "include" as RequestCredentials };
const MAX_MEDIA_BYTES = 1024 * 1024 * 1024;
const allowedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
]);

function formatBytes(bytes: number | null) {
  if (bytes === null) return "Size unavailable";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function displayDate(value: string | null) {
  if (!value) return "Never used";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Never used";
  return new Intl.DateTimeFormat("en-UG", {
    timeZone: "Africa/Kampala",
    dateStyle: "medium",
  }).format(date);
}

export function MediaLibraryPanel({
  onSelect,
  businessOnly = false,
  maxItems,
  onUploaded,
}: {
  onSelect?: (asset: MediaAssetItem) => void;
  businessOnly?: boolean;
  maxItems?: number;
  onUploaded?: () => void;
}) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const library = useListMediaAssets({
    query: {
      queryKey: getListMediaAssetsQueryKey(),
      refetchOnMount: "always",
      retry: false,
    },
    request: cookieRequest,
  });
  const requestUpload = useRequestMediaUploadUrl({ request: cookieRequest });
  const completeUpload = useCompleteMediaUpload({ request: cookieRequest });
  const businessPhotos = useQuery({
    queryKey: ["owner-features"],
    enabled: businessOnly,
    queryFn: async () => {
      const response = await fetch("/api/owner-features", { credentials: "include" });
      if (!response.ok) throw new Error("Saved business photos could not be loaded.");
      return response.json() as Promise<{ businessPhotos: Array<{ id: string; mediaUrl: string; mediaType: string }> }>;
    },
    retry: false,
  });
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const uploadFiles = async (incoming: File[]) => {
    const existingImages = businessOnly
      ? (businessPhotos.data?.businessPhotos.length ?? 0)
      : (library.data ?? []).filter((asset) => asset.mediaType.startsWith("image/")).length;
    if (businessOnly && businessPhotos.isLoading) {
      setError("Wait for your saved business photos to load, then try again.");
      return;
    }
    const remaining = maxItems === undefined ? incoming.length : Math.max(0, maxItems - existingImages);
    const files = incoming
      .filter((file) => file.size > 0 && (!businessOnly || file.type.startsWith("image/")))
      .slice(0, remaining);
    if (maxItems !== undefined && remaining === 0) {
      setError(`You already have ${maxItems} business photos. Use or replace them from the Create page.`);
      return;
    }
    if (!files.length) return;
    setError("");
    setMessage("");
    setUploading(true);

    let uploadedCount = 0;
    const failures: string[] = [];
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      setProgress(`Uploading ${index + 1} of ${files.length}: ${file.name}`);
      if (!allowedTypes.has(file.type)) {
        failures.push(`${file.name}: unsupported file type`);
        continue;
      }
      if (file.size > MAX_MEDIA_BYTES) {
        failures.push(`${file.name}: larger than 1 GB`);
        continue;
      }

      try {
        const signed = await requestUpload.mutateAsync({
          data: { name: file.name, size: file.size, contentType: file.type },
        });
        const storageResponse = await fetch(signed.uploadURL, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!storageResponse.ok) throw new Error(`Storage rejected the upload (${storageResponse.status}).`);
        await completeUpload.mutateAsync({ data: { objectPath: signed.objectPath } });
        if (businessOnly) {
          const tagResponse = await fetch("/api/media-assets/business-photo", {
            method: "POST",
            credentials: "include",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ objectPath: signed.objectPath }),
          });
          const tagData = await tagResponse.json().catch(() => ({})) as { error?: string };
          if (!tagResponse.ok) throw new Error(tagData.error || "The photo could not be saved as a business photo.");
        }
        uploadedCount += 1;
      } catch (uploadError) {
        failures.push(`${file.name}: ${uploadError instanceof Error ? uploadError.message : "upload failed"}`);
      }
    }

    setUploading(false);
    setProgress("");
    if (uploadedCount > 0) {
      setMessage(`${uploadedCount} ${uploadedCount === 1 ? "file was" : "files were"} added to your private library.`);
      await queryClient.invalidateQueries({ queryKey: getListMediaAssetsQueryKey() });
      if (businessOnly) await queryClient.invalidateQueries({ queryKey: ["owner-features"] });
      onUploaded?.();
    }
    if (failures.length) {
      setError(failures.slice(0, 3).join(" · ") + (failures.length > 3 ? ` · and ${failures.length - 3} more` : ""));
    }
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragging(false);
    void uploadFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <section className="media-library-panel" aria-labelledby="media-library-heading">
      <div className="media-library-heading">
        <div>
          <span className="media-library-eyebrow">Private media library</span>
          <h3 id="media-library-heading">{businessOnly ? "Upload real shop and product photos" : "Reuse your photos and videos"}</h3>
          <p>{businessOnly ? `These first ${maxItems ?? 5} photos become your reusable business library.` : "Unused files appear first. Upload multiple files at once, up to 1 GB per file."}</p>
        </div>
        <span className="media-library-heading-icon"><ImagePlus size={17} /></span>
      </div>

      <input
        ref={fileInput}
        className="media-library-input"
        type="file"
        accept={businessOnly ? "image/jpeg,image/png,image/webp,image/gif" : "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"}
        multiple
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files || []);
          event.currentTarget.value = "";
          void uploadFiles(files);
        }}
        aria-label="Add images and videos to your media library"
      />
      <button
        className={`media-library-dropzone${dragging ? " dragging" : ""}`}
        type="button"
        disabled={uploading}
        onClick={() => fileInput.current?.click()}
        onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={handleDrop}
      >
        <span><Upload size={17} /></span>
        <strong>{uploading ? progress : "Drop files here or choose multiple files"}</strong>
        <small>{businessOnly ? "JPG, PNG, WebP, or GIF" : "JPG, PNG, WebP, GIF, MP4, or WebM"} · private to this account</small>
      </button>
      {message && <p className="media-library-feedback success" role="status"><Check size={13} />{message}</p>}
      {error && <p className="media-library-feedback error" role="alert">{error}</p>}

      {library.isLoading ? (
        <div className="media-library-state" role="status">Loading your saved media…</div>
      ) : library.isError ? (
        <div className="media-library-state error" role="alert">Your media library could not be loaded.</div>
      ) : library.data?.length ? (
        <div className="media-library-grid">
          {library.data.map((asset) => (
            <article className="media-library-item" key={asset.id}>
              <div className="media-library-preview">
                {asset.thumbnailUrl ? (
                  <img src={asset.thumbnailUrl} alt="" loading="lazy" />
                ) : asset.mediaType.startsWith("image/") ? (
                  <img src={asset.mediaUrl} alt="" loading="lazy" />
                ) : (
                  <span className="media-library-video-icon"><FileVideo2 size={21} /></span>
                )}
                {asset.mediaType.startsWith("video/") && <span className="media-library-video-label">Video</span>}
              </div>
              <div className="media-library-item-info">
                <strong>{asset.mediaType.startsWith("video/") ? "Video" : "Image"} · {formatBytes(asset.sizeBytes)}</strong>
                <small>{asset.usedCount === 0 ? "Not used yet" : `Used ${asset.usedCount} ${asset.usedCount === 1 ? "time" : "times"}`} · {displayDate(asset.lastUsedAt)}</small>
              </div>
              {onSelect && <button className="media-library-use" type="button" onClick={() => onSelect(asset)}>Use in this post</button>}
            </article>
          ))}
        </div>
      ) : (
        <div className="media-library-state">Your saved uploads will appear here.</div>
      )}
    </section>
  );
}
