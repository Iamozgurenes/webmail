import { describe, expect, it, vi } from 'vitest';
import { JMAPClient, SignatureImageRefusedError } from '../jmap/client';

// The Legacy Proxy takes a signature's picture beside its blob upload. A plain
// JMAP server doesn't, so the Picture dialog offers a file only for the proxy.

function clientWithUploadUrl(uploadUrl: string | undefined, answer?: Response) {
  const client = new JMAPClient('https://jmap.example.org', 'ann@example.org', 'secret');
  (client as unknown as { session: unknown }).session = { uploadUrl };
  const authenticatedFetch = vi.fn().mockResolvedValue(answer ?? new Response(null, { status: 500 }));
  (client as unknown as { authenticatedFetch: unknown }).authenticatedFetch = authenticatedFetch;
  return { client, authenticatedFetch };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const file = new File([new Uint8Array(4)], 'logo.png', { type: 'image/png' });

describe('signature pictures on the client', () => {
  it('are supported when the upload URL is the proxy\'s, with or without a trailing slash', () => {
    expect(clientWithUploadUrl('https://jmap.example.org/jmap/upload/{accountId}').client.supportsSignatureImages()).toBe(true);
    expect(clientWithUploadUrl('https://jmap.example.org/jmap/upload/{accountId}/').client.supportsSignatureImages()).toBe(true);
  });

  it('are not supported on another server\'s upload URL, or none', () => {
    expect(clientWithUploadUrl('https://mail.example.com/upload/{accountId}').client.supportsSignatureImages()).toBe(false);
    expect(clientWithUploadUrl('https://mail.example.com/jmap/upload/{accountId}/extra').client.supportsSignatureImages()).toBe(false);
    expect(clientWithUploadUrl(undefined).client.supportsSignatureImages()).toBe(false);
  });

  it('go to the proxy\'s signature-image address as the file\'s own type, and give back the https address', async () => {
    const address = 'https://jmap.example.org/signature-images/0123456789abcdef0123456789abcdef.png';
    const { client, authenticatedFetch } = clientWithUploadUrl(
      'https://jmap.example.org/jmap/upload/{accountId}',
      json(200, { name: 'x.png', url: address, type: 'image/png', size: 4 }),
    );
    await expect(client.uploadSignatureImage(file)).resolves.toBe(address);
    const [url, init] = authenticatedFetch.mock.calls[0];
    expect(url).toBe('https://jmap.example.org/jmap/signature-image');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'image/png' });
    expect(init.body).toBe(file);
  });

  it.each([
    [413, 'tooLarge'],
    [415, 'type'],
    [429, 'quota'],
  ])('carry the proxy\'s reason when it refuses (%i %s)', async (status, reason) => {
    const { client } = clientWithUploadUrl('https://jmap.example.org/jmap/upload/{accountId}', json(status, { error: reason }));
    const error = await client.uploadSignatureImage(file).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SignatureImageRefusedError);
    expect(error).toMatchObject({ status, reason });
  });

  it('refuse an answer whose address is not https', async () => {
    const { client } = clientWithUploadUrl(
      'https://jmap.example.org/jmap/upload/{accountId}',
      json(200, { url: 'http://jmap.example.org/signature-images/a.png' }),
    );
    await expect(client.uploadSignatureImage(file)).rejects.toBeInstanceOf(SignatureImageRefusedError);
  });

  it('list the account\'s uploaded pictures, dropping any entry that is not an https address', async () => {
    const good = 'https://jmap.example.org/signature-images/0123456789abcdef0123456789abcdef.png';
    const { client, authenticatedFetch } = clientWithUploadUrl(
      'https://jmap.example.org/jmap/upload/{accountId}',
      json(200, { images: [
        { name: 'a.png', url: good, size: 4 },
        { name: 'b.png', url: 'http://jmap.example.org/signature-images/b.png', size: 4 },
        { url: good },
      ] }),
    );
    await expect(client.listSignatureImages()).resolves.toEqual([{ name: 'a.png', url: good, size: 4 }]);
    expect(authenticatedFetch.mock.calls[0][0]).toBe('https://jmap.example.org/jmap/signature-images');
  });

  it('delete a picture by its name, and treat one already gone as deleted', async () => {
    const name = '0123456789abcdef0123456789abcdef.png';
    const gone = clientWithUploadUrl('https://jmap.example.org/jmap/upload/{accountId}', new Response(null, { status: 204 }));
    await expect(gone.client.deleteSignatureImage(name)).resolves.toBeUndefined();
    const [url, init] = gone.authenticatedFetch.mock.calls[0];
    expect(url).toBe(`https://jmap.example.org/jmap/signature-image/${name}`);
    expect(init.method).toBe('DELETE');
    const missing = clientWithUploadUrl('https://jmap.example.org/jmap/upload/{accountId}', json(404, { error: 'not found' }));
    await expect(missing.client.deleteSignatureImage(name)).resolves.toBeUndefined();
    const broken = clientWithUploadUrl('https://jmap.example.org/jmap/upload/{accountId}', new Response(null, { status: 500 }));
    await expect(broken.client.deleteSignatureImage(name)).rejects.toBeInstanceOf(SignatureImageRefusedError);
  });

  it('refuse to try on a server that has no such address', async () => {
    const { client, authenticatedFetch } = clientWithUploadUrl('https://mail.example.com/upload/{accountId}');
    await expect(client.uploadSignatureImage(file)).rejects.toThrow(/does not keep pictures/);
    expect(authenticatedFetch).not.toHaveBeenCalled();
  });
});
