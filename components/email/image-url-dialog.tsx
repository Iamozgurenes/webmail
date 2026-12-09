"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

/** Only a picture on the web: https, a host, and nothing that could run. */
export function pictureAddress(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.hostname ? url.toString() : null;
  } catch {
    return null;
  }
}

const UPLOAD_ACCEPT = "image/png,image/jpeg,image/gif,image/webp";
const UPLOAD_MAX_BYTES = 2 * 1024 * 1024;

/**
 * A picture from a web address, for a signature (a logo). Signatures are capped at a
 * couple of kilobytes on the server, so the picture can't be uploaded into one: it stays
 * on the web and mail programs load it from there, as Gmail's signature editor does.
 *
 * With `upload` (a server that keeps pictures for signatures) a file can be chosen
 * too: it goes up and its web address fills the field, so what is stored in the
 * signature is still an address.
 */
export function ImageUrlDialog({ isOpen, onClose, onSubmit, upload }: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (picture: { src: string; alt: string }) => void;
  /** Sends a picture to the server and resolves with the https address it is served at. */
  upload?: (file: File) => Promise<string>;
}) {
  const t = useTranslations("ux_p3_settings.picture");
  const tCommon = useTranslations("common");
  const id = useId();
  const [address, setAddress] = useState("");
  const [alt, setAlt] = useState("");
  const [touched, setTouched] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setAddress("");
    setAlt("");
    setTouched(false);
    setUploading(false);
    setUploadError(null);
  }, [isOpen]);

  const chooseFile = async (file: File | undefined) => {
    if (!file || !upload) return;
    setUploadError(null);
    if (!/^image\/(?:png|jpeg|gif|webp)$/.test(file.type)) return setUploadError(t("upload_failed_type"));
    if (file.size > UPLOAD_MAX_BYTES) return setUploadError(t("upload_failed_large"));
    setUploading(true);
    try {
      const url = await upload(file);
      setAddress(url);
      setTouched(true);
    } catch (error) {
      const reason = (error as { reason?: string } | null)?.reason;
      setUploadError(
        reason === "type" ? t("upload_failed_type")
          : reason === "tooLarge" ? t("upload_failed_large")
          : reason === "quota" ? t("upload_failed_quota")
          : t("upload_failed"),
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const src = pictureAddress(address);
  const error = touched && address.trim() && !src ? t("invalid") : null;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    setTouched(true);
    if (!src) return;
    try {
      onSubmit({ src, alt: alt.trim() });
    } finally {
      onClose();
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t("title")}
      showClose={false}
      initialFocus={addressRef}
      onSubmit={submit}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {tCommon("cancel")}
          </Button>
          <Button type="submit" variant="default" disabled={!address.trim()}>
            {t("insert")}
          </Button>
        </>
      }
    >
      <div className="mt-4 space-y-3">
        {upload && (
          <div className="space-y-1.5">
            <input
              ref={fileRef}
              type="file"
              accept={UPLOAD_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="picture-file"
              onChange={(e) => void chooseFile(e.target.files?.[0])}
            />
            <Button type="button" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? t("uploading") : t("upload")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("upload_hint")}</p>
            {uploadError && (
              <p role="alert" className="text-xs text-destructive">{uploadError}</p>
            )}
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor={`${id}-src`} className="block text-sm font-medium text-foreground">{t("address")}</label>
          <Input
            id={`${id}-src`}
            ref={addressRef}
            type="text"
            inputMode="url"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={error ? true : undefined}
            aria-describedby={[error ? errorId : null, hintId].filter(Boolean).join(" ")}
            className={error ? "border-destructive focus-visible:border-destructive" : undefined}
          />
          <p id={hintId} className="text-xs text-muted-foreground">{t("address_hint")}</p>
          {error && (
            <p id={errorId} role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-alt`} className="block text-sm font-medium text-foreground">{t("description")}</label>
          <Input id={`${id}-alt`} type="text" value={alt} onChange={(e) => setAlt(e.target.value)} />
        </div>
      </div>
    </Dialog>
  );
}
