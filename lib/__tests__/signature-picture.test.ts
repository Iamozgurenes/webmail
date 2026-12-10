import { afterEach, describe, expect, it, vi } from 'vitest';
import { removePictureFromSignatures, signatureHasPicture, signatureWithoutPicture } from '../signature-picture';
import { useIdentityStore } from '@/stores/identity-store';
import type { Identity } from '@/lib/jmap/types';

// Deleting an uploaded picture takes it out of every signature that shows it,
// so no signature is left with a broken picture.

const NAME = '0123456789abcdef0123456789abcdef.png';
const OTHER = 'fedcba9876543210fedcba9876543210.png';
const url = (name: string) => `https://jmap.example.org/signature-images/${name}`;
const img = (name: string) => `<img src="${url(name)}" alt="Logo">`;

const identity = (id: string, htmlSignature: string | null): Identity =>
  ({ id, name: id, email: `${id}@example.org`, mayDelete: true, htmlSignature, textSignature: '' }) as Identity;

afterEach(() => useIdentityStore.setState({ identities: [] }));

describe('signatureWithoutPicture', () => {
  it('drops that picture and keeps the text and any other picture', () => {
    const html = `<p>Ann</p><p>${img(NAME)}</p><p>${img(OTHER)}</p>`;
    const out = signatureWithoutPicture(html, NAME);
    expect(out).toContain('Ann');
    expect(out).not.toContain(NAME);
    expect(out).toContain(OTHER);
  });

  it('drops a link that held nothing but the picture, and keeps one with text', () => {
    const out = signatureWithoutPicture(`<a href="https://x.example">${img(NAME)}</a><a href="https://y.example">Site ${img(NAME)}</a>`, NAME);
    expect(out).not.toContain('x.example');
    expect(out).toContain('y.example');
  });

  it('knows whether a signature shows the picture', () => {
    expect(signatureHasPicture(`<p>${img(NAME)}</p>`, NAME)).toBe(true);
    expect(signatureHasPicture(`<p>${img(OTHER)}</p>`, NAME)).toBe(false);
    expect(signatureHasPicture(null, NAME)).toBe(false);
  });
});

describe('removePictureFromSignatures', () => {
  it('saves only the addresses whose signature shows the picture, and empties one that was only a picture', async () => {
    useIdentityStore.setState({
      identities: [
        identity('a', `<p>Ann</p>${img(NAME)}`),
        identity('b', img(NAME)),
        identity('c', `<p>Cy</p>${img(OTHER)}`),
        identity('d', null),
      ],
    });
    const updateIdentity = vi.fn().mockResolvedValue(undefined);
    await removePictureFromSignatures({ updateIdentity } as never, NAME);

    expect(updateIdentity).toHaveBeenCalledTimes(2);
    const byId = Object.fromEntries(updateIdentity.mock.calls.map(([id, updates]) => [id, updates]));
    expect(byId.a.htmlSignature).toContain('Ann');
    expect(byId.a.htmlSignature).not.toContain(NAME);
    expect(byId.a.textSignature).toContain('Ann');
    expect(byId.b).toEqual({ htmlSignature: null, textSignature: null });
    expect(useIdentityStore.getState().identities.find((i) => i.id === 'a')?.htmlSignature).not.toContain(NAME);
    expect(useIdentityStore.getState().identities.find((i) => i.id === 'c')?.htmlSignature).toContain(OTHER);
  });

  it('does nothing when no signature shows the picture', async () => {
    useIdentityStore.setState({ identities: [identity('a', '<p>Ann</p>')] });
    const updateIdentity = vi.fn();
    await removePictureFromSignatures({ updateIdentity } as never, NAME);
    expect(updateIdentity).not.toHaveBeenCalled();
  });

  it('stops with the error when a save fails', async () => {
    useIdentityStore.setState({ identities: [identity('a', `<p>Ann</p>${img(NAME)}`)] });
    const updateIdentity = vi.fn().mockRejectedValue(new Error('refused'));
    await expect(removePictureFromSignatures({ updateIdentity } as never, NAME)).rejects.toThrow('refused');
  });
});
