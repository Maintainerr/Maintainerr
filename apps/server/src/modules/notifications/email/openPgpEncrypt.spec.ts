import { once } from 'events';
import nodemailer from 'nodemailer';
import * as openpgp from 'openpgp';
import type { Readable } from 'stream';
import { openpgpEncrypt } from './openPgpEncrypt';

describe('openpgpEncrypt', () => {
  const passphrase = 'test';
  let privateKey: string;

  beforeAll(async () => {
    ({ privateKey } = await openpgp.generateKey({
      userIDs: [{ email: 'user@example.com' }],
      passphrase,
    }));
  });

  // The plugin as the email agent applies it.
  const encryptWith = (key: string) =>
    openpgpEncrypt({
      signingKey: key,
      password: passphrase,
      encryptionKeys: [key],
    });
  const mail = {
    from: 'sender@example.com',
    to: 'user@example.com',
    subject: 'Test',
  };

  const send = async (content: { html: string; text?: string }) => {
    const transport = nodemailer.createTransport({
      streamTransport: true,
      buffer: true,
      newline: 'windows',
    });
    transport.use('stream', encryptWith(privateKey));
    const { message } = await transport.sendMail({ ...mail, ...content });

    const raw = message.toString();
    const end = '-----END PGP MESSAGE-----';
    const { data } = await openpgp.decrypt({
      message: await openpgp.readMessage({
        armoredMessage: raw.slice(
          raw.indexOf('-----BEGIN PGP MESSAGE-----'),
          raw.indexOf(end) + end.length,
        ),
      }),
      decryptionKeys: await openpgp.decryptKey({
        privateKey: await openpgp.readPrivateKey({ armoredKey: privateKey }),
        passphrase,
      }),
    });
    const blank = data.indexOf('\n\n');
    return {
      outerContentTypes: raw
        .split('\r\n\r\n', 1)[0]
        .split('\r\n')
        .filter((line) => line.toLowerCase().startsWith('content-type:')),
      head: data.slice(0, blank),
      body: data.slice(blank + 2),
    };
  };
  const encryptedContentType = [
    'Content-Type: multipart/encrypted; protocol="application/pgp-encrypted";',
  ];

  it('moves a multipart content type and its boundary inside the encrypted part', async () => {
    const { outerContentTypes, head, body } = await send({
      html: '<p>Hello</p>',
      text: 'Hello',
    });

    // The body opens with "--" and the boundary its parts are split on.
    const boundary = body.slice(2, body.indexOf('\n'));
    // Each part is its headers, a blank line, then its content.
    const contents = body
      .split(`--${boundary}`)
      .slice(1, -1)
      .map((part) => part.slice(part.indexOf('\n\n') + 2).trim());
    expect(outerContentTypes).toEqual(encryptedContentType);
    // A line that starts with a space continues the header before it.
    expect(head.replaceAll('\n ', ' ')).toContain(
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
    );
    expect(contents).toEqual(['Hello', '<p>Hello</p>']);
  });

  it('moves a single-part content type inside the encrypted part', async () => {
    const { outerContentTypes, head } = await send({ html: '<p>Hello</p>' });

    expect(outerContentTypes).toEqual(encryptedContentType);
    expect(head).toContain('Content-Type: text/html');
  });

  it('sends nothing when the key cannot be used', async () => {
    const transport = nodemailer.createTransport({ streamTransport: true });
    // The old one-line field saved a key without its line breaks.
    transport.use('stream', encryptWith(privateKey.replaceAll('\n', '')));
    const { message } = await transport.sendMail({
      ...mail,
      html: '<p>Hello</p>',
    });
    // Read the message as a mail server would: every byte it receives.
    const stream = message as Readable;
    const sent: Buffer[] = [];
    const end = once(stream, 'end');
    stream.on('data', (chunk: Buffer) => sent.push(chunk));

    await expect(end).rejects.toThrow(
      'Could not encrypt the email with the PGP key',
    );
    expect(sent).toEqual([]);
  });
});
