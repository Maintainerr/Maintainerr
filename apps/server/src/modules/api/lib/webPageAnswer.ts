import type { AxiosResponse } from 'axios';

/**
 * Fails a media server call that a web page answered. A reverse proxy that
 * starts asking for a login answers every request with 200 and its sign-in
 * page: a read then looks empty, and a write that never reached the server
 * looks done. Plex labels its own empty answers text/html, so only a page with
 * content counts.
 */
export const rejectWebPage = (response: AxiosResponse): AxiosResponse => {
  const contentType = String(response.headers['content-type']).toLowerCase();
  if (contentType.startsWith('text/html') && response.data?.length > 0) {
    throw new Error(
      'The media server address answered with a web page, such as the sign-in page of a proxy',
    );
  }
  return response;
};
