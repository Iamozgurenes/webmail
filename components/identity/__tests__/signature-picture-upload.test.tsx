import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { SignatureEditor } from '../signature-editor';
import { useAuthStore } from '@/stores/auth-store';
import { SignatureImageRefusedError } from '@/lib/jmap/client';

// A server that keeps pictures for signatures (the Legacy Proxy) lets the Picture
// dialog take a file. What the signature stores is still a web address.

const PROXY_ADDRESS = 'https://jmap.example.org/signature-images/0123456789abcdef0123456789abcdef.png';

function withClient(client: Record<string, unknown> | null) {
  useAuthStore.setState({ client: client as never });
}

async function openPictureDialog(onChange = vi.fn()) {
  render(<SignatureEditor html="<p>Ann</p>" text="Ann" plainOnly={false} onChange={onChange} />);
  await waitFor(() => expect(screen.getByRole('toolbar', { name: 'formatting' })).toBeInTheDocument());
  fireEvent.click(screen.getByTitle('button'));
  await screen.findByLabelText('address');
  return onChange;
}

const png = (size = 10) => new File([new Uint8Array(size)], 'logo.png', { type: 'image/png' });

afterEach(() => useAuthStore.setState({ client: null }));

describe('the Picture dialog of a signature', () => {
  it('offers a file only on a server that keeps pictures for signatures', async () => {
    withClient({ supportsSignatureImages: () => false, uploadSignatureImage: vi.fn() });
    await openPictureDialog();
    expect(screen.queryByTestId('picture-file')).toBeNull();
  });

  it('offers no file on a client without that support at all', async () => {
    withClient({});
    await openPictureDialog();
    expect(screen.queryByTestId('picture-file')).toBeNull();
  });

  it('uploads the chosen file and puts the address it is served at into the signature', async () => {
    const uploadSignatureImage = vi.fn().mockResolvedValue(PROXY_ADDRESS);
    withClient({ supportsSignatureImages: () => true, uploadSignatureImage });
    const onChange = await openPictureDialog();

    const file = png();
    await act(async () => { fireEvent.change(screen.getByTestId('picture-file'), { target: { files: [file] } }); });
    await waitFor(() => expect(uploadSignatureImage).toHaveBeenCalledWith(file));
    await waitFor(() => expect((screen.getByLabelText('address') as HTMLInputElement).value).toBe(PROXY_ADDRESS));

    fireEvent.change(screen.getByLabelText('description'), { target: { value: 'Logo' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'insert' })); });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const html = onChange.mock.calls.at(-1)![0].htmlSignature as string;
    expect(html).toContain(`src="${PROXY_ADDRESS}"`);
    expect(html).toContain('alt="Logo"');
  });

  it('refuses a file that is not a PNG, JPEG, GIF or WebP before sending anything', async () => {
    const uploadSignatureImage = vi.fn();
    withClient({ supportsSignatureImages: () => true, uploadSignatureImage });
    await openPictureDialog();
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    await act(async () => { fireEvent.change(screen.getByTestId('picture-file'), { target: { files: [svg] } }); });
    expect(await screen.findByRole('alert')).toHaveTextContent('upload_failed_type');
    expect(uploadSignatureImage).not.toHaveBeenCalled();
  });

  it('refuses a file over 2 MB before sending anything', async () => {
    const uploadSignatureImage = vi.fn();
    withClient({ supportsSignatureImages: () => true, uploadSignatureImage });
    await openPictureDialog();
    await act(async () => {
      fireEvent.change(screen.getByTestId('picture-file'), { target: { files: [png(2 * 1024 * 1024 + 1)] } });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('upload_failed_large');
    expect(uploadSignatureImage).not.toHaveBeenCalled();
  });

  it.each([
    ['quota', 'upload_failed_quota'],
    ['tooLarge', 'upload_failed_large'],
    ['type', 'upload_failed_type'],
    [undefined, 'upload_failed'],
  ])('says why the server refused a picture (%s)', async (reason, message) => {
    const uploadSignatureImage = vi.fn().mockRejectedValue(new SignatureImageRefusedError(429, reason));
    withClient({ supportsSignatureImages: () => true, uploadSignatureImage });
    await openPictureDialog();
    await act(async () => { fireEvent.change(screen.getByTestId('picture-file'), { target: { files: [png()] } }); });
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect((screen.getByLabelText('address') as HTMLInputElement).value).toBe('');
  });

  describe('the pictures uploaded before', () => {
    const second = 'https://jmap.example.org/signature-images/fedcba9876543210fedcba9876543210.png';
    const entries = () => [
      { name: '0123456789abcdef0123456789abcdef.png', url: PROXY_ADDRESS, size: 10 },
      { name: 'fedcba9876543210fedcba9876543210.png', url: second, size: 20 },
    ];
    const library = (extra: Record<string, unknown> = {}) => ({
      supportsSignatureImages: () => true,
      uploadSignatureImage: vi.fn(),
      listSignatureImages: vi.fn().mockResolvedValue(entries()),
      deleteSignatureImage: vi.fn().mockResolvedValue(undefined),
      ...extra,
    });

    it('are shown, and picking one fills the address', async () => {
      withClient(library());
      await openPictureDialog();
      const list = await screen.findByTestId('picture-library');
      const buttons = Array.from(list.querySelectorAll('button[aria-pressed]'));
      expect(buttons).toHaveLength(2);
      fireEvent.click(buttons[1]);
      expect((screen.getByLabelText('address') as HTMLInputElement).value).toBe(second);
    });

    it('are not shown on a client that cannot list them', async () => {
      withClient({ supportsSignatureImages: () => true, uploadSignatureImage: vi.fn() });
      await openPictureDialog();
      expect(screen.queryByTestId('picture-library')).toBeNull();
    });

    it('can be deleted, after a confirmation that says old emails lose the picture', async () => {
      const client = library();
      withClient(client);
      await openPictureDialog();
      const list = await screen.findByTestId('picture-library');
      fireEvent.click(list.querySelectorAll('button[aria-label="library_delete"]')[0]);
      expect(screen.getByText('library_delete_warning')).toBeInTheDocument();
      expect(client.deleteSignatureImage).not.toHaveBeenCalled();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'library_delete_confirm' })); });
      await waitFor(() => expect(client.deleteSignatureImage).toHaveBeenCalledWith('0123456789abcdef0123456789abcdef.png'));
      await waitFor(() => expect(screen.getByTestId('picture-library').querySelectorAll('li')).toHaveLength(1));
    });

    it('keep the picture when the deletion is cancelled', async () => {
      const client = library();
      withClient(client);
      await openPictureDialog();
      const list = await screen.findByTestId('picture-library');
      fireEvent.click(list.querySelectorAll('button[aria-label="library_delete"]')[0]);
      const confirmation = screen.getByRole('group', { name: 'library_delete_confirm' });
      fireEvent.click(within(confirmation).getByRole('button', { name: 'cancel' }));
      expect(screen.queryByText('library_delete_warning')).toBeNull();
      expect(client.deleteSignatureImage).not.toHaveBeenCalled();
      expect(screen.getByTestId('picture-library').querySelectorAll('li')).toHaveLength(2);
    });

    it('say so when the list cannot be loaded', async () => {
      withClient(library({ listSignatureImages: vi.fn().mockRejectedValue(new Error('network')) }));
      await openPictureDialog();
      expect(await screen.findByRole('alert')).toHaveTextContent('library_load_failed');
    });
  });

  it('says so when the upload fails for another reason', async () => {
    withClient({ supportsSignatureImages: () => true, uploadSignatureImage: vi.fn().mockRejectedValue(new Error('network')) });
    await openPictureDialog();
    await act(async () => { fireEvent.change(screen.getByTestId('picture-file'), { target: { files: [png()] } }); });
    expect(await screen.findByRole('alert')).toHaveTextContent('upload_failed');
  });
});
