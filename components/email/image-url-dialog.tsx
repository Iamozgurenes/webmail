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
export interface PictureLibrary {
  list: () => Promise<{ name: string; url: string; size: number }[]>;
  remove: (name: string) => Promise<void>;
}

export function ImageUrlDialog({ isOpen, onClose, onSubmit, upload, library }: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (picture: { src: string; alt: string }) => void;
  /** Sends a picture to the server and resolves with the https address it is served at. */
  upload?: (file: File) => Promise<string>;
  /** The pictures uploaded before: shown to pick from, and to delete. */
  library?: PictureLibrary;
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
  const [pictures, setPictures] = useState<{ name: string; url: string; size: number }[] | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const loadLibrary = async () => {
    if (!library) return;
    try {
      setPictures(await library.list());
      setLibraryError(null);
    } catch {
      setLibraryError(t("library_load_failed"));
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setAddress("");
    setAlt("");
    setTouched(false);
    setUploading(false);
    setUploadError(null);
    setPictures(null);
    setLibraryError(null);
    setConfirming(null);
    setRemoving(null);
    void loadLibrary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const removePicture = async (name: string) => {
    if (!library) return;
    setRemoving(name);
    try {
      await library.remove(name);
      const gone = pictures?.find((p) => p.name === name);
      if (gone && gone.url === address) setAddress("");
      setPictures((list) => list?.filter((p) => p.name !== name) ?? null);
      setLibraryError(null);
    } catch {
      setLibraryError(t("library_delete_failed"));
    } finally {
      setRemoving(null);
      setConfirming(null);
    }
  };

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
      void loadLibrary();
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
        {library && (pictures?.length || libraryError) ? (
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">{t("library")}</p>
            {libraryError && (
              <p role="alert" className="text-xs text-destructive">{libraryError}</p>
            )}
            {pictures && pictures.length > 0 && (
              <ul className="grid grid-cols-4 gap-2" data-testid="picture-library">
                {pictures.map((picture) => {
                  const selected = picture.url === address;
                  return (
                    <li key={picture.name} className="space-y-1">
                      <div
                        className={`relative flex h-16 items-center justify-center overflow-hidden rounded-md border bg-muted ${selected ? "border-primary ring-2 ring-primary" : "border-border"}`}
                      >
                        <button
                          type="button"
                          className="flex h-full w-full items-center justify-center"
                          aria-label={t("library_use")}
                          aria-pressed={selected}
                          onClick={() => { setAddress(picture.url); setTouched(true); }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={picture.url} alt="" className="max-h-full max-w-full object-contain" />
                        </button>
                        <button
                          type="button"
                          className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded bg-background/90 text-xs text-destructive hover:bg-background"
                          aria-label={t("library_delete")}
                          title={t("library_delete")}
                          disabled={removing === picture.name}
                          onClick={() => setConfirming(picture.name)}
                        >
                          ×
                        </button>
                      </div>
                      {confirming === picture.name && (
                        <div className="space-y-1" role="group" aria-label={t("library_delete_confirm")}>
                          <p className="text-[11px] leading-tight text-muted-foreground">{t("library_delete_warning")}</p>
                          <div className="flex gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              disabled={removing === picture.name}
                              onClick={() => void removePicture(picture.name)}
                            >
                              {t("library_delete_confirm")}
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(null)}>
                              {tCommon("cancel")}
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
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
