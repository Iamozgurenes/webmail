import type { IJMAPClient } from '@/lib/jmap/client-interface';
import { sanitizeSignatureHtml } from '@/lib/email-sanitization';
import { htmlToPlainText } from '@/lib/html-to-text';
import { useAuthStore } from '@/stores/auth-store';
import { saveIdentityChanges, useIdentityStore } from '@/stores/identity-store';

/** The address part every uploaded picture is served under (the Legacy Proxy). */
const PICTURE_PATH = '/signature-images/';

/** Whether a signature shows the uploaded picture called `name`. */
export function signatureHasPicture(html: string | null | undefined, name: string): boolean {
  return !!html && html.includes(`${PICTURE_PATH}${name}`);
}

/**
 * `html` without the uploaded picture called `name`. A link that held nothing
 * but that picture goes with it, so no empty link is left behind.
 */
export function signatureWithoutPicture(html: string, name: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  for (const img of Array.from(doc.body.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? '';
    if (!src.endsWith(`${PICTURE_PATH}${name}`)) continue;
    const link = img.parentElement?.tagName === 'A' ? img.parentElement : null;
    img.remove();
    if (link && !link.textContent?.trim() && !link.querySelector('img')) link.remove();
  }
  return doc.body.innerHTML;
}

/**
 * Takes the uploaded picture called `name` out of every address's signature
 * and saves them, so deleting the picture doesn't leave a broken one behind.
 * Throws when a save fails, before anything was deleted.
 */
export async function removePictureFromSignatures(client: IJMAPClient, name: string): Promise<void> {
  const affected = useIdentityStore.getState().identities.filter((identity) =>
    signatureHasPicture(identity.htmlSignature, name),
  );
  if (affected.length === 0) return;
  for (const identity of affected) {
    const clean = sanitizeSignatureHtml(signatureWithoutPicture(identity.htmlSignature!, name));
    const text = clean ? htmlToPlainText(clean).trim() : '';
    const keeps = !!text || /<img\b/i.test(clean);
    await saveIdentityChanges(client, identity, {
      htmlSignature: keeps ? clean : null,
      textSignature: keeps && text ? text : null,
    });
  }
  useAuthStore.getState().syncIdentities();
}
