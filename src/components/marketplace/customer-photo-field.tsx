"use client";

import { ChangeEvent, useState } from "react";
import { ImagePlus, Loader2, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUploadThing } from "@/lib/uploadthing";

// Lightweight, customer-safe photo capture for lead/booking intake. Manages an
// URL list in state and reports it via onChange so the parent can persist it
// into leads.answers.photos. Supports UploadThing upload and manual URL paste
// (useful for demo mode and customers pasting a hosted image link).
export function CustomerPhotoField({
  label = "Photos (optional)",
  helpText = "Add photos of the problem so the merchant can quote faster.",
  value,
  onChange,
}: {
  label?: string;
  helpText?: string;
  value: string[];
  onChange: (urls: string[]) => void;
}) {
  const [manualValue, setManualValue] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { isUploading, startUpload } = useUploadThing("merchantImage", {
    onUploadError(error) {
      setErrorMessage(error.message || "Could not upload this image.");
    },
  });

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files || []);
    if (selectedFiles.length === 0) return;
    setErrorMessage(null);

    const uploaded = await startUpload(selectedFiles);
    if (!uploaded || uploaded.length === 0) {
      setErrorMessage("Could not upload this image.");
      return;
    }
    const uploadedUrls = uploaded.map(
      (file) => file.serverData.url || file.ufsUrl || file.url
    );
    onChange([...value, ...uploadedUrls]);
    event.target.value = "";
  }

  function addManual() {
    const url = manualValue.trim();
    if (!url) return;
    onChange([...value, url]);
    setManualValue("");
  }

  function removeUrl(url: string) {
    onChange(value.filter((current) => current !== url));
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="customer-photo-upload">{label}</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="customer-photo-upload"
          type="file"
          accept="image/avif,image/gif,image/jpeg,image/png,image/webp"
          multiple
          onChange={onFileChange}
          disabled={isUploading}
          className="file:mr-2 file:rounded-md file:bg-muted file:px-2 file:text-foreground"
        />
        <Button
          type="button"
          variant="outline"
          disabled={isUploading}
          onClick={() => document.getElementById("customer-photo-upload")?.click()}
          className="sm:w-32"
        >
          {isUploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
          {isUploading ? "Uploading" : "Upload"}
        </Button>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={manualValue}
          onChange={(event) => setManualValue(event.target.value)}
          placeholder="Or paste an image URL"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              addManual();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={addManual}
          disabled={!manualValue.trim()}
          className="sm:w-32"
        >
          <Plus />
          Add URL
        </Button>
      </div>

      {value.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {value.map((url) => (
            <span
              key={url}
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground"
            >
              <span className="max-w-48 truncate">{url}</span>
              <button
                type="button"
                onClick={() => removeUrl(url)}
                className="rounded-sm p-0.5 hover:bg-muted hover:text-foreground"
                aria-label="Remove photo"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {helpText ? <p className="text-xs text-muted-foreground">{helpText}</p> : null}
      {errorMessage ? <p className="text-xs text-destructive">{errorMessage}</p> : null}
    </div>
  );
}
