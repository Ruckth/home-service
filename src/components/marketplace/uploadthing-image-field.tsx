"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUploadThing } from "@/lib/uploadthing";

type UploadThingImageFieldProps =
  | {
      helpText?: string;
      label: string;
      mode?: "single";
      name: string;
      placeholder?: string;
      onValueChange?: (value: string) => void;
    }
  | {
      helpText?: string;
      label: string;
      mode: "multiple";
      name: string;
      placeholder?: string;
      onValueChange?: (value: string) => void;
    };

export function UploadThingImageField({
  helpText,
  label,
  mode = "single",
  name,
  placeholder = "https://...",
  onValueChange,
}: UploadThingImageFieldProps) {
  const [urls, setUrls] = useState<string[]>([]);
  const [manualValue, setManualValue] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inputId = useMemo(() => `${name}-upload`, [name]);
  const isMultiple = mode === "multiple";
  const fieldValue = isMultiple ? urls.join(", ") : urls[0] || manualValue;

  useEffect(() => {
    onValueChange?.(fieldValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldValue]);
  const { isUploading, startUpload } = useUploadThing("merchantImage", {
    onUploadError(error) {
      setErrorMessage(error.message || "Could not upload this image.");
    },
  });

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files || []);
    if (selectedFiles.length === 0) return;

    setErrorMessage(null);

    const files = isMultiple ? selectedFiles : [selectedFiles[0]];
    const uploadedFiles = await startUpload(files);

    if (!uploadedFiles || uploadedFiles.length === 0) {
      setErrorMessage("Could not upload this image.");
      return;
    }

    const uploadedUrls = uploadedFiles.map(
      (file) => file.serverData.url || file.ufsUrl || file.url
    );

    setUrls((currentUrls) =>
      isMultiple ? [...currentUrls, ...uploadedUrls] : [uploadedUrls[0]]
    );
    setManualValue("");
    event.target.value = "";
  }

  function removeUrl(url: string) {
    setUrls((currentUrls) => currentUrls.filter((currentUrl) => currentUrl !== url));
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>{label}</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={inputId}
          type="file"
          accept="image/avif,image/gif,image/jpeg,image/png,image/webp"
          multiple={isMultiple}
          onChange={onFileChange}
          disabled={isUploading}
          className="file:mr-2 file:rounded-md file:bg-muted file:px-2 file:text-foreground"
        />
        <Button
          type="button"
          variant="outline"
          disabled={isUploading}
          onClick={() => document.getElementById(inputId)?.click()}
          className="sm:w-32"
        >
          {isUploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
          {isUploading ? "Uploading" : "Upload"}
        </Button>
      </div>

      {isMultiple ? (
        <Textarea
          name={name}
          value={fieldValue || manualValue}
          onChange={(event) => {
            setManualValue(event.target.value);
            setUrls([]);
          }}
          rows={3}
          placeholder={placeholder}
        />
      ) : (
        <Input
          name={name}
          value={fieldValue}
          onChange={(event) => {
            setManualValue(event.target.value);
            setUrls([]);
          }}
          placeholder={placeholder}
        />
      )}

      {urls.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {urls.map((url) => (
            <span
              key={url}
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground"
            >
              <span className="max-w-56 truncate">{url}</span>
              <button
                type="button"
                onClick={() => removeUrl(url)}
                className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Remove uploaded image"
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
